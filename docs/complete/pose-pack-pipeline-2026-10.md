---
status: complete
created: 2026-10-07
updated: 2026-10-08
impact: high
effort: med
risk: low
depends_on: []
related:
  - docs/todo/wedding-shot-companion-plan.md
---

# Pose pack pipeline (normalize + vision-model tagging)

Two local Python scripts turn Devon's `source_images/` into the gitignored `pack/` that the app bundles: `scripts/pack_build.py` (P3, `fb823e2`) normalizes images and writes the manifest, and `scripts/pack_tag.py` (P4, `7163145`) tags them through a local vision endpoint (`SHOTPOCKET_DGX_URL`). Contracts: the spec's "Pack manifest" and "Tags" sections.

## Why

- **Why it mattered:** the pose book is the primary job (aphantasia: real images, in situ, offline), and tagging every image by hand was the biggest hidden job before Saturday.
- **Settled — WebP into the binary, rsync'd not committed:** `pack/` is gitignored and reaches the Mac by rsync, because image bytes would bloat the repo and the pack is regenerable from `source_images/`.
- **Settled — id = SHA-256 of source bytes (first 12 hex):** stable across renames and reruns, because used marks and tag overrides key on it; rejected filename-based ids.
- **Settled — keep the ICC profile, flatten alpha onto white:** iPhone HEICs are Display P3 and dropping the profile desaturates them; transparent web refs are cut-outs drawn for white.
- **Settled — the 20 MB pack budget is a warning, not a failure:** a hard fail would block a build over a few MB.
- **Settled — `MODEL = "auto-vision"`, hard-coded (Devon Q1):** the local router picks the resident vision model under the `auto-vision` preset. The router resolved it to `qwen3.8-flash-next` for every image (not the spike's `swift-flash-next-vllm`), so `model` in `tags.json` is read from the response.
- **Settled — retune, Gemini as fallback (Devon D2):** retune the tag glosses once and fall back to Gemini if the local vision endpoint proves unreliable. Retuned the glosses once (details only when no person is the subject; anyone walking the aisle is ceremony); the local vision endpoint was judged good enough, so no Gemini fallback was built.
- **Settled — museum photo removed (Devon D3):** `IMG_2587.HEIC` (a man in a museum, a HEIC test image) was deleted once the HEIC check was over; its stale tag entry stays in `tags.json` and is ignored because the app iterates the manifest.
- **Settled — never overwrite `source: "manual"`:** hand fixes on the build host must survive reruns, `--retag` and `--only`.

## What exists

- `scripts/pack_build.py` (uv inline script, `pillow` + `pillow-heif`): walks `source_images/` (top level plus one subfolder level, dotfiles skipped), writes `pack/img/<id>.webp` (1000 px q75), `pack/thumb/<id>.webp` (300 px q70), `pack/manifest.json` and `pack/images.ts`. Unreadable or undecodable files are skipped and counted; zero images exits 1; duplicate bytes collapse; reruns are idempotent (no mtime changes, `builtAt` kept when the image list is unchanged); orphaned webps are removed; all writes are atomic (temp + `os.replace`). Flags: `--src`, `--out`, `--force` (re-encode).
- `scripts/pack_tag.py` (uv inline script, `httpx`): sends each full webp as a `data:image/webp;base64` part to any OpenAI-compatible `/v1/chat/completions` endpoint configured via `--url` or `SHOTPOCKET_DGX_URL` (exits 2 when neither is set) at temperature 0 with a JSON response format, validates against the file's vocab, and writes `tags.json` atomically after every success. Flags: `--retag` (AI entries only), `--only <id>`, `--init` (vocab-only file, no endpoint call), `--pack`.
- **Exit codes and retry budget (C2 D17–D19):** 0 = all tagged or skipped; 1 = some ids failed; 2 = usage error, missing URL or manifest, or unknown `--only` id; 3 = vision endpoint unavailable (503 budget exhausted or 3 consecutive transport failures), partial file intact. 503 backs off 5, 15, 45, then 60 s per outage until the next sleep would pass 600 s (exactly `[5, 15, 45] + [60]*8`); other failures retry once, then the id is recorded failed. An empty `cue` is accepted and omitted, `looks` is de-duplicated (max 3), a bool `people_count` is invalid, a code-fenced reply is accepted, and a non-object JSON reply (`null`, `[]`) is a failure, not a crash.
- Tests: `scripts/tests/test_pack_build.py`, `scripts/tests/test_pack_tag.py`, shared `scripts/tests/conftest.py` (generates every fixture image at test time, HEIC included; no binaries in git). `scripts/spikes/` is frozen evidence, excluded from ruff.
- Original wedding pack (2026-10-08): 33 images, 2.0 MB, all tagged, failed 0; moments getting ready 3 · details 13 · ceremony 2 · wedding party 3 · couple portraits 8 · reception 4; `cfb2221c9fec` (back-of-head hug) hand-fixed to couple portraits with `source: "manual"`. Details runs heavy (the over-tag the glosses guard against); fix outliers in-app or with a manual entry.

## How to run and verify

- `uv run scripts/pack_build.py` then `SHOTPOCKET_DGX_URL=<url> uv run scripts/pack_tag.py` (about 1 s per image; a rerun prints `tagged 0 · skipped N`). A fresh clone without photos runs `npm ci`, which invokes `scripts/select-content.ts` to write an empty `pack/` for the TS gates; with local photos, `uv run scripts/pack_build.py && uv run scripts/pack_tag.py --init` skips tagging.
- Check: `jq '.images|length' pack/manifest.json`; `jq -e '[.tags[].moment] - .vocab.moments == []' pack/tags.json`; read a few `pack/thumb/*.webp` against their tags.
- After any pack or tag change, rsync `pack/` to the Mac and rebuild; the app has no pack download.
- Gates: `uvx ruff check scripts/ --extend-exclude scripts/spikes`, `uvx --with pillow --with pillow-heif --with httpx --with pytest ty check scripts/`, `uv run --with pytest --with pillow --with pillow-heif --with httpx pytest scripts/tests`.

## Gotchas

- **Pillow decodes lazily:** a truncated JPEG opens fine and fails in `exif_transpose`/`convert`, so the per-image guard wraps open + `im.load()` + transforms; the source read has its own `OSError` guard.
- **pillow-heif applies HEIF orientation itself** (EXIF then reports 1), so `exif_transpose` does not double-rotate; verified upright on real portrait and landscape HEICs.
- **Root reads mode-000 files**, so the unreadable-file test patches `Path.read_bytes` to raise `PermissionError` instead of using `chmod 000`.
- **ty needs the deps injected** (`uvx --with … ty check`), or it reports `unresolved-import` for `PIL` and `httpx`; ruff enables `DTZ` (use `datetime.now(UTC)`), `BLE` (no blind `except`), and `EXE001` (both scripts are `chmod +x` because they carry a shebang).
- Both scripts run on the build host, where `source_images/` and the canonical `pack/` live, against any reachable OpenAI-compatible vision endpoint (`SHOTPOCKET_DGX_URL`).
