#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["httpx"]
# ///
"""Tag the bundled pose pack through an OpenAI-compatible vision endpoint: pack/manifest.json -> pack/tags.json.

Contract: docs/todo/wedding-shot-companion-plan.md, "Tags"; decisions in docs/complete/pose-pack-pipeline-2026-10.md (C2 D17-D19).
    uv run scripts/pack_tag.py [--pack DIR] [--url URL] [--retag] [--only ID] [--init]

Exit codes: 0 all requested ids tagged or skipped; 1 some ids failed; 2 usage error, missing URL or manifest, or
unknown --only id; 3 vision endpoint unavailable (503 budget spent, or 3 consecutive transport failures).
"""

import argparse
import base64
import json
import os
import sys
import time
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

import httpx

REPO = Path(__file__).resolve().parent.parent
# Default model preset for an OpenAI-compatible router that selects the resident vision model;
# the resolved model id is read back from the response.
MODEL = "auto-vision"
REQUEST_TIMEOUT_S = 120
MAX_LOOKS = 3
ATTEMPTS_PER_IMAGE = 2  # one retry for a non-200, an invalid reply or a transport error
MAX_CONSECUTIVE_TRANSPORT_FAILURES = 3
# 503 means no vision model is resident (a local vision endpoint may swap models on demand). Waits are summed from the
# sleeps actually taken, not wall clock, so tests are deterministic; 10 minutes covers a model swap.
BACKOFF_SLEEPS_S = (5, 15, 45)
BACKOFF_STEADY_S = 60
BACKOFF_BUDGET_S = 600

# Wording from the spec's Tags contract, re-tuned 2026-10-07 (Devon, D2) after the first real run tagged 41% as
# details: details now requires that no person is the subject (a hand holding an object still counts), because a
# couple's embrace that shows a ring is a couple pose; and walking the aisle is ceremony, not getting ready.
MOMENT_GLOSS = {
    "getting ready": (
        "hair, makeup, dressing, suiting up, people preparing before the ceremony (not walking down the aisle)"
    ),
    "details": (
        "close-ups where an object is the subject and no person is: rings, dress, shoes, veil, jewelry, "
        "invitation, boutonniere, cufflinks, cake, table decor; a hand holding or wearing an object still "
        "counts as details, but if a person or couple is the subject (an embrace, a pose, a face or body "
        "framing the shot) it is NOT details even when a ring shows"
    ),
    "first look": "the couple's first private reveal before the ceremony",
    "ceremony": (
        "the vows, officiant, and anyone walking down the aisle: processional (including a parent "
        "walking the bride), recessional"
    ),
    "family formals": "posed groups of family with or without the couple",
    "wedding party": "bridesmaids and groomsmen posed or playful",
    "couple portraits": "the two of them alone, posed or guided",
    "reception": "dancing, toasts, entrances, cake cutting, guests, send-off",
}


class DgxUnavailableError(Exception):
    """The 503 budget ran out, or the endpoint kept failing at the transport level."""


@dataclass
class Backoff:
    """503 wait budget for one outage; reset after any 200."""

    spent_s: int = 0
    step: int = 0

    def next_sleep(self) -> int | None:
        """Seconds to wait before the next try, or None when that wait would exceed the budget."""
        delay = (
            BACKOFF_SLEEPS_S[self.step]
            if self.step < len(BACKOFF_SLEEPS_S)
            else BACKOFF_STEADY_S
        )
        if self.spent_s + delay > BACKOFF_BUDGET_S:
            return None
        return delay

    def record(self, delay: int) -> None:
        self.spent_s += delay
        self.step += 1

    def reset(self) -> None:
        self.spent_s = 0
        self.step = 0


@dataclass
class RunResult:
    tagged: int = 0
    skipped: int = 0
    failed: list[str] = field(default_factory=list)
    exit_code: int = 0


def default_vocab() -> dict:
    return {
        "moments": list(MOMENT_GLOSS),
        "looks": ["romantic", "candid/movement", "playful", "editorial", "classic"],
    }


def build_prompt(vocab: dict) -> str:
    glosses = "\n".join(
        f"- {m}: {MOMENT_GLOSS[m]}" if m in MOMENT_GLOSS else f"- {m}"
        for m in vocab["moments"]
    )
    return f"""You tag wedding photos used as posing references for a photographer.
Moment definitions (pick by what the photo's subject is):
{glosses}
Return ONLY a JSON object, no prose:
{{"moment": <exactly one of {json.dumps(vocab["moments"])}>,
 "look": <array of 0 to {MAX_LOOKS} items from {json.dumps(vocab["looks"])}>,
 "people_count": <integer count of visible faces/people in the frame; 0 if none>,
 "cue": "<one specific physical posing direction a photographer could say aloud (hands, gaze, distance, body angle), under 15 words, not a mood word>"}}"""


def parse_reply(text: str, vocab: dict) -> tuple[dict | None, str]:
    """Validate a model reply. Returns (entry fields, "ok") or (None, reason)."""
    stripped = text.strip()
    if stripped.startswith("```"):
        stripped = stripped.strip("`").strip().removeprefix("json").strip()
    try:
        data = json.loads(stripped)
    except json.JSONDecodeError as exc:
        return None, f"reply is not JSON: {exc}"
    if not isinstance(data, dict):
        return None, "reply is not a JSON object"
    moment = data.get("moment")
    if not isinstance(moment, str) or moment not in vocab["moments"]:
        return None, f"moment not in vocab: {moment!r}"
    look = data.get("look")
    if not isinstance(look, list) or not all(
        isinstance(x, str) and x in vocab["looks"] for x in look
    ):
        return None, f"look not a list of vocab values: {look!r}"
    looks = list(dict.fromkeys(look))
    if len(looks) > MAX_LOOKS:
        return None, f"more than {MAX_LOOKS} looks: {look!r}"
    count = data.get("people_count")
    if isinstance(count, bool) or not isinstance(count, int):
        return None, f"people_count not an integer: {count!r}"
    cue = data.get("cue")
    if cue is not None and not isinstance(cue, str):
        return None, f"cue not a string: {cue!r}"
    entry: dict = {"moment": moment, "looks": looks, "peopleCount": count}
    if cue and cue.strip():  # a missing or empty cue is accepted and omitted: losing moment/looks over it is worse
        entry["cue"] = cue.strip()
    return entry, "ok"


def load_tags(path: Path) -> dict:
    """Read tags.json, keeping its vocab and tags; fill whichever is absent."""
    doc = json.loads(path.read_text(encoding="utf-8"))
    doc.setdefault("schemaVersion", 1)
    doc.setdefault("vocab", default_vocab())
    doc.setdefault("tags", {})
    return doc


def serialize_tags(data: dict) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


def write_tags_atomic(path: Path, data: dict) -> None:
    """Temp file in the same directory, then os.replace, so a crash never leaves a half-written tags.json."""
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(serialize_tags(data), encoding="utf-8")
    os.replace(tmp, path)


def histogram(tags: dict, manifest_ids: list[str]) -> str:
    """Moments and looks counts over the tags file, restricted to manifest ids, so skew is visible."""
    entries = [tags["tags"][i] for i in manifest_ids if i in tags["tags"]]
    moments = Counter(e["moment"] for e in entries)
    looks = Counter(look for e in entries for look in e.get("looks", []))
    moment_names = [*tags["vocab"]["moments"], *sorted(set(moments) - set(tags["vocab"]["moments"]))]
    look_names = [*tags["vocab"]["looks"], *sorted(set(looks) - set(tags["vocab"]["looks"]))]
    untagged = len(manifest_ids) - len(entries)
    moment_line = " · ".join(f"{n} {moments[n]}" for n in moment_names)
    look_line = " · ".join(f"{n} {looks[n]}" for n in look_names)
    return f"moments: {moment_line} · untagged {untagged}\nlooks: {look_line}"


def request_body(prompt: str, webp: bytes) -> dict:
    b64 = base64.b64encode(webp).decode("ascii")
    return {
        "model": MODEL,
        "temperature": 0,
        "max_tokens": 300,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:image/webp;base64,{b64}"},
                    },
                ],
            }
        ],
    }


def post_with_backoff(
    client: httpx.Client,
    url: str,
    body: dict,
    backoff: Backoff,
    sleep: Callable[[float], None],
) -> httpx.Response:
    """POST, waiting out 503s per the budget. Raises DgxUnavailableError when the budget is spent."""
    while True:
        response = client.post(url, json=body)
        if response.status_code != httpx.codes.SERVICE_UNAVAILABLE:
            return response
        delay = backoff.next_sleep()
        if delay is None:
            msg = f"503 for {backoff.spent_s}s, no vision model became resident"
            raise DgxUnavailableError(msg)
        print(f"503: no vision model resident, waiting {delay}s")
        sleep(delay)
        backoff.record(delay)


def reply_text(response: httpx.Response) -> tuple[str | None, str, str]:
    """Pull (content, model, reason) out of a 200 response; content is None when the shape is wrong."""
    try:
        payload = response.json()
        content = payload["choices"][0]["message"]["content"]
        model = payload.get("model")
    except (ValueError, KeyError, IndexError, TypeError, AttributeError):
        return None, MODEL, "unexpected response shape"
    if not isinstance(content, str):
        return None, MODEL, "reply content is not text"
    return content, model if isinstance(model, str) and model else MODEL, ""


def tag_one(
    client: httpx.Client,
    url: str,
    body: dict,
    vocab: dict,
    backoff: Backoff,
    sleep: Callable[[float], None],
) -> tuple[dict | None, str, bool]:
    """Tag one image with one retry. Returns (entry, failure reason, last failure was a transport error)."""
    reason = ""
    transport = False
    for _ in range(ATTEMPTS_PER_IMAGE):
        try:
            response = post_with_backoff(client, url, body, backoff, sleep)
        except httpx.TransportError as exc:
            reason, transport = f"transport error: {exc}", True
            continue
        transport = False
        if response.status_code != httpx.codes.OK:
            reason = f"HTTP {response.status_code}: {response.text[:200]}"
            continue
        backoff.reset()
        content, model, reason = reply_text(response)
        if content is None:
            continue
        fields, reason = parse_reply(content, vocab)
        if fields is None:
            continue
        stamp = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        entry = {**fields, "source": "ai", "model": model, "taggedAt": stamp}
        return entry, "", False
    return None, reason, transport


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--pack", type=Path, default=REPO / "pack")
    parser.add_argument(
        "--url",
        default=os.environ.get("SHOTPOCKET_DGX_URL"),
        help="OpenAI-compatible /v1/chat/completions endpoint (or set SHOTPOCKET_DGX_URL)",
    )
    parser.add_argument("--retag", action="store_true", help="re-tag AI entries")
    parser.add_argument("--only", metavar="ID", help="tag just this image id (re-tags an AI entry)")
    parser.add_argument(
        "--init", action="store_true", help="write a vocab-only tags.json if absent, then stop"
    )
    return parser.parse_args(argv)


def run_images(
    images: list[dict],
    args: argparse.Namespace,
    tags_path: Path,
    doc: dict,
    client: httpx.Client,
    sleep: Callable[[float], None],
) -> RunResult:
    """Tag each manifest image in order, writing tags.json after every success."""
    result = RunResult()
    retag = args.retag or args.only is not None
    prompt = build_prompt(doc["vocab"])
    backoff = Backoff()
    transport_streak = 0
    for image in images:
        image_id = image["id"]
        existing = doc["tags"].get(image_id)
        if existing and existing.get("source") == "manual":
            print(f"skip manual {image_id}")
            result.skipped += 1
            continue
        if existing and not retag:
            result.skipped += 1
            continue
        webp_path = args.pack / image["full"]
        if not webp_path.is_file():
            print(f"fail {image_id}: missing {webp_path}", file=sys.stderr)
            result.failed.append(image_id)
            continue
        body = request_body(prompt, webp_path.read_bytes())
        try:
            entry, reason, transport = tag_one(
                client, args.url, body, doc["vocab"], backoff, sleep
            )
        except DgxUnavailableError as exc:
            print(
                f"vision endpoint unavailable: {exc}; tagged {result.tagged} so far",
                file=sys.stderr,
            )
            result.exit_code = 3
            return result
        if entry is None:
            print(f"fail {image_id}: {reason}", file=sys.stderr)
            result.failed.append(image_id)
            transport_streak = transport_streak + 1 if transport else 0
            if transport_streak >= MAX_CONSECUTIVE_TRANSPORT_FAILURES:
                print(
                    f"vision endpoint unreachable: {transport_streak} images failed in a row",
                    file=sys.stderr,
                )
                result.exit_code = 3
                return result
            continue
        transport_streak = 0
        doc["tags"][image_id] = entry
        write_tags_atomic(tags_path, doc)
        result.tagged += 1
        print(f"tagged {image_id}: {entry['moment']} {entry['looks']}")
    result.exit_code = 1 if result.failed else 0
    return result


def main(
    argv: list[str] | None = None,
    *,
    client: httpx.Client | None = None,
    sleep: Callable[[float], None] = time.sleep,
) -> int:
    args = parse_args(argv)
    if not args.init and not (args.url and args.url.strip()):
        print(
            "error: set SHOTPOCKET_DGX_URL or pass --url (an OpenAI-compatible /v1/chat/completions endpoint)",
            file=sys.stderr,
        )
        return 2
    manifest_path = args.pack / "manifest.json"
    if not manifest_path.is_file():
        print(f"missing {manifest_path}: run scripts/pack_build.py first", file=sys.stderr)
        return 2
    images = json.loads(manifest_path.read_text(encoding="utf-8"))["images"]
    manifest_ids = [i["id"] for i in images]

    tags_path = args.pack / "tags.json"
    doc: dict
    if tags_path.is_file():
        doc = load_tags(tags_path)
    else:
        # tsc, Jest and Metro import tags.json statically, so it must exist even before any tagging (C2 S6).
        doc = {"schemaVersion": 1, "vocab": default_vocab(), "tags": {}}
        write_tags_atomic(tags_path, doc)
    if args.init:
        print(f"{tags_path} ready, {len(doc['tags'])} tags")
        return 0

    if args.only is not None:
        images = [i for i in images if i["id"] == args.only]
        if not images:
            print(f"unknown --only id {args.only}: not in {manifest_path}", file=sys.stderr)
            return 2

    owned = client is None
    http = client or httpx.Client(timeout=REQUEST_TIMEOUT_S)
    try:
        result = run_images(images, args, tags_path, doc, http, sleep)
    finally:
        if owned:
            http.close()

    failed = f" ({', '.join(result.failed)})" if result.failed else ""
    print(f"tagged {result.tagged} · skipped {result.skipped} · failed {len(result.failed)}{failed}")
    print(histogram(doc, manifest_ids))
    return result.exit_code


if __name__ == "__main__":
    sys.exit(main())
