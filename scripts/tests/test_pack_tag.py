"""pack_tag.py tests: httpx.MockTransport stands in for a local vision endpoint; manifest and webp files live in tmp_path."""

import json
from collections.abc import Callable
from pathlib import Path

import httpx
import pack_tag
import pytest

MakeImage = Callable[..., Path]
Handler = Callable[[httpx.Request], httpx.Response]

TEST_URL = "http://vision.test/v1/chat/completions"
VALID = {"moment": "details", "look": ["classic"], "people_count": 0, "cue": "hand low, ring toward lens"}


def reply(payload: object = VALID, model: str = "resolved-model") -> httpx.Response:
    content = payload if isinstance(payload, str) else json.dumps(payload)
    return httpx.Response(200, json={"model": model, "choices": [{"message": {"content": content}}]})


class Dgx:
    """Records requests and sleeps; `handler` decides each response."""

    def __init__(self, handler: Handler) -> None:
        self.requests: list[httpx.Request] = []
        self.sleeps: list[float] = []

        def recording(request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            return handler(request)

        self.client = httpx.Client(transport=httpx.MockTransport(recording))

    def run(self, *args: str) -> int:
        argv = [*args]
        if "--url" not in argv:
            argv = ["--url", TEST_URL, *argv]
        return pack_tag.main(argv, client=self.client, sleep=self.sleeps.append)


@pytest.fixture
def pack(tmp_path: Path, make_image: MakeImage) -> Callable[..., Path]:
    def _pack(ids: tuple[str, ...] = ("aaa", "bbb")) -> Path:
        root = tmp_path / "pack"
        entries = []
        for i, image_id in enumerate(ids):
            make_image(root / "img" / f"{image_id}.webp", (64, 48), seed=i)
            entries.append({"id": image_id, "full": f"img/{image_id}.webp"})
        (root / "manifest.json").write_text(json.dumps({"schemaVersion": 1, "images": entries}))
        return root

    return _pack


def read_tags(root: Path) -> dict:
    return json.loads((root / "tags.json").read_text())


def seed_tags(root: Path, tags: dict, vocab: dict | None = None) -> None:
    doc = {"schemaVersion": 1, "vocab": vocab or pack_tag.default_vocab(), "tags": tags}
    (root / "tags.json").write_text(json.dumps(doc))


def ai_entry(**overrides: object) -> dict:
    return {
        "moment": "reception",
        "looks": [],
        "peopleCount": 3,
        "source": "ai",
        "model": "old-model",
        "taggedAt": "2026-01-01T00:00:00Z",
        **overrides,
    }


def test_200_valid_writes_ai_entry(pack: Callable[..., Path], capsys: pytest.CaptureFixture[str]) -> None:
    root = pack()
    dgx = Dgx(lambda _r: reply())
    assert dgx.run("--pack", str(root)) == 0
    entry = read_tags(root)["tags"]["aaa"]
    assert entry["source"] == "ai"
    assert entry["model"] == "resolved-model"  # from the response, not the requested auto-vision
    assert entry["taggedAt"].endswith("Z")
    assert entry["moment"] == "details"
    assert entry["looks"] == ["classic"]
    assert entry["peopleCount"] == 0
    assert entry["cue"] == "hand low, ring toward lens"
    assert "tagged 2 · skipped 0 · failed 0" in capsys.readouterr().out


def test_request_body(pack: Callable[..., Path]) -> None:
    root = pack(("aaa",))
    dgx = Dgx(lambda _r: reply())
    dgx.run("--pack", str(root), "--url", "http://dgx.test/v1/chat/completions")
    request = dgx.requests[0]
    assert str(request.url) == "http://dgx.test/v1/chat/completions"
    body = json.loads(request.content)
    assert body["model"] == "auto-vision"
    assert body["temperature"] == 0
    assert body["max_tokens"] == 300
    assert body["response_format"] == {"type": "json_object"}
    text_part, image_part = body["messages"][0]["content"]
    assert image_part["image_url"]["url"].startswith("data:image/webp;base64,")
    assert "a hand holding or wearing an object still counts as details" in text_part["text"]
    assert "a parent walking the bride" in text_part["text"]
    assert "visible faces/people in the frame; 0 if none" in text_part["text"]


def test_200_invalid_vocab_retries_once_then_fails(pack: Callable[..., Path]) -> None:
    root = pack(("aaa",))
    dgx = Dgx(lambda _r: reply({**VALID, "moment": "beach party"}))
    assert dgx.run("--pack", str(root)) == 1
    assert len(dgx.requests) == 2
    assert read_tags(root)["tags"] == {}


def test_503_then_200(pack: Callable[..., Path], capsys: pytest.CaptureFixture[str]) -> None:
    root = pack(("aaa",))
    answers = iter([httpx.Response(503), reply()])
    dgx = Dgx(lambda _r: next(answers))
    assert dgx.run("--pack", str(root)) == 0
    assert dgx.sleeps == [5]
    assert "503: no vision model resident, waiting 5s" in capsys.readouterr().out
    assert "aaa" in read_tags(root)["tags"]


def test_503_forever_exhausts_budget_and_keeps_partial_file(pack: Callable[..., Path]) -> None:
    root = pack(("aaa", "bbb"))

    def handler(request: httpx.Request) -> httpx.Response:
        # First image succeeds; then the outage starts.
        return reply() if len(dgx.requests) == 1 else httpx.Response(503)

    dgx = Dgx(handler)
    assert dgx.run("--pack", str(root)) == 3
    assert dgx.sleeps == [5, 15, 45] + [60] * 8  # sum 545; the next 60 s would pass the 600 s budget
    assert len(dgx.requests) == 1 + 12  # no request after the budget check refuses the next wait
    tags = read_tags(root)["tags"]
    assert list(tags) == ["aaa"]


def test_budget_resets_after_a_200(pack: Callable[..., Path]) -> None:
    root = pack(("aaa", "bbb"))
    answers = iter([httpx.Response(503), reply(), httpx.Response(503), reply()])
    dgx = Dgx(lambda _r: next(answers))
    assert dgx.run("--pack", str(root)) == 0
    assert dgx.sleeps == [5, 5]


@pytest.mark.parametrize("flags", [[], ["--retag"], ["--only", "aaa"]])
def test_manual_entry_never_overwritten(
    pack: Callable[..., Path], flags: list[str], capsys: pytest.CaptureFixture[str]
) -> None:
    root = pack(("aaa",))
    manual = {"moment": "ceremony", "looks": ["classic"], "peopleCount": 2, "source": "manual"}
    seed_tags(root, {"aaa": manual})
    dgx = Dgx(lambda _r: reply())
    assert dgx.run("--pack", str(root), *flags) == 0
    assert dgx.requests == []
    assert read_tags(root)["tags"]["aaa"] == manual
    assert "skip manual aaa" in capsys.readouterr().out


def test_atomic_write_survives_a_failing_second_write(
    pack: Callable[..., Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    root = pack(("aaa", "bbb"))
    seed_tags(root, {})  # pre-created, so the init write does not count as a write
    real = pack_tag.serialize_tags
    calls: list[int] = []

    def flaky(data: dict) -> str:
        calls.append(1)
        if len(calls) == 2:
            msg = "disk full"
            raise RuntimeError(msg)
        return real(data)

    monkeypatch.setattr(pack_tag, "serialize_tags", flaky)
    dgx = Dgx(lambda _r: reply())
    with pytest.raises(RuntimeError, match="disk full"):
        dgx.run("--pack", str(root))
    assert list(read_tags(root)["tags"]) == ["aaa"]  # still parses, holds the first image


def test_rerun_skips_everything_with_zero_requests(
    pack: Callable[..., Path], capsys: pytest.CaptureFixture[str]
) -> None:
    root = pack()
    assert Dgx(lambda _r: reply()).run("--pack", str(root)) == 0
    capsys.readouterr()
    second = Dgx(lambda _r: reply())
    assert second.run("--pack", str(root)) == 0
    assert second.requests == []
    assert "tagged 0 · skipped 2 · failed 0" in capsys.readouterr().out


def test_retag_replaces_ai_entries_only(pack: Callable[..., Path]) -> None:
    root = pack(("aaa", "bbb"))
    manual = {"moment": "ceremony", "looks": [], "peopleCount": 1, "source": "manual"}
    seed_tags(root, {"aaa": ai_entry(), "bbb": manual})
    dgx = Dgx(lambda _r: reply())
    assert dgx.run("--pack", str(root), "--retag") == 0
    assert len(dgx.requests) == 1
    tags = read_tags(root)["tags"]
    assert tags["aaa"]["model"] == "resolved-model"
    assert tags["bbb"] == manual


def test_only_tags_just_that_id(pack: Callable[..., Path]) -> None:
    root = pack(("aaa", "bbb"))
    seed_tags(root, {"aaa": ai_entry()})
    dgx = Dgx(lambda _r: reply())
    assert dgx.run("--pack", str(root), "--only", "aaa") == 0
    assert len(dgx.requests) == 1
    tags = read_tags(root)["tags"]
    assert tags["aaa"]["model"] == "resolved-model"  # --only implies retag for an AI entry
    assert "bbb" not in tags


def test_only_unknown_id_is_usage_error(pack: Callable[..., Path]) -> None:
    root = pack()
    dgx = Dgx(lambda _r: reply())
    assert dgx.run("--pack", str(root), "--only", "nope") == 2
    assert dgx.requests == []


def test_init_writes_vocab_without_requests(
    pack: Callable[..., Path], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("SHOTPOCKET_DGX_URL", raising=False)
    root = pack()
    dgx = Dgx(lambda _r: reply())
    assert pack_tag.main(["--pack", str(root), "--init"], client=dgx.client, sleep=dgx.sleeps.append) == 0
    assert dgx.requests == []
    assert read_tags(root) == {"schemaVersion": 1, "vocab": pack_tag.default_vocab(), "tags": {}}


def test_existing_custom_vocab_is_preserved(pack: Callable[..., Path]) -> None:
    root = pack(("aaa",))
    vocab = {"moments": ["details", "mystery"], "looks": ["classic"]}
    seed_tags(root, {}, vocab)
    dgx = Dgx(lambda _r: reply())
    assert dgx.run("--pack", str(root)) == 0
    assert read_tags(root)["vocab"] == vocab
    prompt = json.loads(dgx.requests[0].content)["messages"][0]["content"][0]["text"]
    assert "- mystery\n" in prompt or prompt.count("- mystery") == 1  # no gloss: listed bare
    assert "ceremony" not in prompt


def test_code_fenced_reply_accepted(pack: Callable[..., Path]) -> None:
    root = pack(("aaa",))
    dgx = Dgx(lambda _r: reply("```json\n" + json.dumps(VALID) + "\n```"))
    assert dgx.run("--pack", str(root)) == 0
    assert read_tags(root)["tags"]["aaa"]["moment"] == "details"


@pytest.mark.parametrize("text", ["null", "[]"])
def test_non_object_reply_fails_that_id_only(pack: Callable[..., Path], text: str) -> None:
    root = pack(("aaa", "bbb"))
    dgx = Dgx(lambda r: reply(text) if len(dgx.requests) <= 2 else reply())
    assert dgx.run("--pack", str(root)) == 1
    assert len(dgx.requests) == 3  # 2 for aaa (retry once), then 1 for bbb
    assert list(read_tags(root)["tags"]) == ["bbb"]


def test_bool_people_count_rejected() -> None:
    entry, reason = pack_tag.parse_reply(
        json.dumps({**VALID, "people_count": True}), pack_tag.default_vocab()
    )
    assert entry is None
    assert "people_count" in reason


def test_four_looks_rejected() -> None:
    four = ["romantic", "candid/movement", "playful", "editorial"]
    entry, _ = pack_tag.parse_reply(json.dumps({**VALID, "look": four}), pack_tag.default_vocab())
    assert entry is None


def test_duplicate_looks_collapse() -> None:
    entry, _ = pack_tag.parse_reply(
        json.dumps({**VALID, "look": ["classic", "classic"]}), pack_tag.default_vocab()
    )
    assert entry is not None
    assert entry["looks"] == ["classic"]


@pytest.mark.parametrize("cue", [None, "", "   "])
def test_missing_or_empty_cue_omitted(cue: str | None) -> None:
    payload = {k: v for k, v in VALID.items() if k != "cue"}
    if cue is not None:
        payload["cue"] = cue
    entry, reason = pack_tag.parse_reply(json.dumps(payload), pack_tag.default_vocab())
    assert reason == "ok"
    assert entry is not None
    assert "cue" not in entry


def test_transport_error_retried_once_then_failed(pack: Callable[..., Path]) -> None:
    root = pack(("aaa", "bbb"))

    def handler(request: httpx.Request) -> httpx.Response:
        if len(dgx.requests) <= 2:
            msg = "connection reset"
            raise httpx.ConnectError(msg, request=request)
        return reply()

    dgx = Dgx(handler)
    assert dgx.run("--pack", str(root)) == 1
    assert len(dgx.requests) == 3
    assert list(read_tags(root)["tags"]) == ["bbb"]


def test_three_consecutive_transport_failures_exit_3(pack: Callable[..., Path]) -> None:
    root = pack(("aaa", "bbb", "ccc", "ddd"))

    def handler(request: httpx.Request) -> httpx.Response:
        msg = "unreachable"
        raise httpx.ConnectError(msg, request=request)

    dgx = Dgx(handler)
    assert dgx.run("--pack", str(root)) == 3
    assert len(dgx.requests) == 6  # 3 images x (try + retry); the fourth is never attempted


def test_missing_webp_is_a_failure_without_a_request(pack: Callable[..., Path]) -> None:
    root = pack(("aaa", "bbb"))
    (root / "img" / "aaa.webp").unlink()
    dgx = Dgx(lambda _r: reply())
    assert dgx.run("--pack", str(root)) == 1
    assert len(dgx.requests) == 1
    assert list(read_tags(root)["tags"]) == ["bbb"]


def test_missing_url_exits_2(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.delenv("SHOTPOCKET_DGX_URL", raising=False)
    dgx = Dgx(lambda _r: reply())
    assert (
        pack_tag.main(["--pack", str(tmp_path / "nowhere")], client=dgx.client, sleep=dgx.sleeps.append)
        == 2
    )
    assert (
        "error: set SHOTPOCKET_DGX_URL or pass --url (an OpenAI-compatible /v1/chat/completions endpoint)"
        in capsys.readouterr().err
    )
    assert dgx.requests == []


def test_url_from_env(pack: Callable[..., Path], monkeypatch: pytest.MonkeyPatch) -> None:
    root = pack(("aaa",))
    monkeypatch.setenv("SHOTPOCKET_DGX_URL", "http://env.test/v1/chat/completions")
    dgx = Dgx(lambda _r: reply())
    assert pack_tag.main(["--pack", str(root)], client=dgx.client, sleep=dgx.sleeps.append) == 0
    assert str(dgx.requests[0].url) == "http://env.test/v1/chat/completions"


def test_missing_manifest_exits_2(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    dgx = Dgx(lambda _r: reply())
    assert dgx.run("--pack", str(tmp_path / "nowhere")) == 2
    assert "run scripts/pack_build.py first" in capsys.readouterr().err
    assert dgx.requests == []


def test_histogram_counts_untagged_and_ignores_non_manifest_ids() -> None:
    doc = {
        "vocab": pack_tag.default_vocab(),
        "tags": {
            "aaa": ai_entry(moment="details", looks=["classic", "playful"]),
            "stale": ai_entry(moment="reception"),
        },
    }
    text = pack_tag.histogram(doc, ["aaa", "bbb"])
    assert "details 1" in text
    assert "reception 0" in text  # the stale id is not in the manifest
    assert "untagged 1" in text
    assert "classic 1" in text
    assert "playful 1" in text
