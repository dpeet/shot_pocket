"""pack_build.py: normalize pipeline, manifest contract, idempotence, and skip behavior."""

import hashlib
import json
import re
from collections.abc import Callable
from pathlib import Path

import pack_build
import pytest
from PIL import Image

MakeImage = Callable[..., Path]

# Shaped like Devon's Google Photos export: spaces, ?, =, -, _, and a 100+ char stem.
HOSTILE_NAME = (
    "AP1GczNn3FSTo1ZPflGYwiHvSgu8Is7EFbedFsdyxbWObFR6hi0vUYNMg46bX8ditFkZT_-pMIq0J27hb6NXxCh8"
    "nxgjy09stFw7ruOMARFP8e5v-livve3vU7s9k0oi5KYLc5woCPvaZ-HKLcmkmMk7Fz-iKA=w1342-h895-s-no-gm"
    "?authuser=0 copy.jpg"
)


@pytest.fixture
def src(tmp_path: Path) -> Path:
    path = tmp_path / "src"
    path.mkdir()
    return path


@pytest.fixture
def out(tmp_path: Path) -> Path:
    return tmp_path / "pack"


def run(src: Path, out: Path, *extra: str) -> int:
    return pack_build.main(["--src", str(src), "--out", str(out), *extra])


def manifest_of(out: Path) -> dict:
    return json.loads((out / "manifest.json").read_text(encoding="utf-8"))


def mtimes(out: Path) -> dict[str, int]:
    return {str(p): p.stat().st_mtime_ns for p in sorted(out.rglob("*")) if p.is_file()}


def test_orientation_6_jpeg_comes_out_portrait(
    src: Path, out: Path, make_image: MakeImage
):
    make_image(src / "a.jpg", (200, 100), orientation=6)
    assert run(src, out) == 0
    entry = manifest_of(out)["images"][0]
    assert entry["height"] > entry["width"]
    assert entry["thumbHeight"] > entry["thumbWidth"]
    with (
        Image.open(out / entry["full"]) as full,
        Image.open(out / entry["thumb"]) as thumb,
    ):
        assert full.height > full.width
        assert thumb.height > thumb.width


def test_rgba_png_flattens_onto_white(src: Path, out: Path):
    Image.new("RGBA", (40, 40), (255, 0, 0, 0)).save(src / "cutout.png")
    assert run(src, out) == 0
    entry = manifest_of(out)["images"][0]
    with Image.open(out / entry["full"]) as full:
        assert full.mode == "RGB"
        pixel = full.getpixel((20, 20))
        assert isinstance(pixel, tuple)
        assert min(pixel) >= 250  # WebP is lossy, so near-white rather than exact


def test_duplicate_bytes_collapse_to_first_name(
    src: Path, out: Path, make_image: MakeImage, capsys: pytest.CaptureFixture[str]
):
    first = make_image(src / "a.jpg", seed=1)
    (src / "b.jpg").write_bytes(first.read_bytes())
    assert run(src, out) == 0
    images = manifest_of(out)["images"]
    assert [e["sourceName"] for e in images] == ["a.jpg"]
    captured = capsys.readouterr()
    assert "duplicate: b.jpg == a.jpg" in captured.err
    assert "duplicates 1" in captured.out


def test_empty_src_exits_1(src: Path, out: Path):
    assert run(src, out) == 1


def test_missing_src_exits_2(tmp_path: Path, out: Path):
    assert run(tmp_path / "nope", out) == 2


def test_junk_txt_skipped_and_counted_dotfile_ignored(
    src: Path, out: Path, make_image: MakeImage, capsys: pytest.CaptureFixture[str]
):
    make_image(src / "a.jpg")
    (src / "notes.txt").write_text("not an image")
    (src / ".DS_Store").write_bytes(b"\x00junk")
    assert run(src, out) == 0
    captured = capsys.readouterr()
    assert "skip: notes.txt:" in captured.err
    assert "DS_Store" not in captured.err
    assert "skipped 1" in captured.out
    assert [e["sourceName"] for e in manifest_of(out)["images"]] == ["a.jpg"]


def test_unreadable_source_skipped_and_counted(
    src: Path,
    out: Path,
    make_image: MakeImage,
    capsys: pytest.CaptureFixture[str],
    monkeypatch: pytest.MonkeyPatch,
):
    # Patch read_bytes rather than chmod 000, because root (and some sandboxes) can still read a mode-000 file.
    make_image(src / "a.jpg", seed=1)
    locked = make_image(src / "locked.jpg", seed=2)
    real_read_bytes = Path.read_bytes

    def read_bytes(self: Path) -> bytes:
        if self == locked:
            raise PermissionError(13, "Permission denied", str(self))
        return real_read_bytes(self)

    monkeypatch.setattr(Path, "read_bytes", read_bytes)
    assert run(src, out) == 0
    captured = capsys.readouterr()
    assert "skip: locked.jpg:" in captured.err
    assert "skipped 1" in captured.out
    assert [e["sourceName"] for e in manifest_of(out)["images"]] == ["a.jpg"]


def test_heic_decodes_and_is_in_manifest(src: Path, out: Path, make_image: MakeImage):
    make_image(src / "IMG_1.HEIC", (64, 32))
    assert run(src, out) == 0
    entry = manifest_of(out)["images"][0]
    assert entry["sourceName"] == "IMG_1.HEIC"
    assert (entry["width"], entry["height"]) == (64, 32)


def test_rerun_changes_no_mtime(src: Path, out: Path, make_image: MakeImage):
    make_image(src / "a.jpg", seed=1)
    make_image(src / "b.jpg", seed=2)
    assert run(src, out) == 0
    before = mtimes(out)
    assert {Path(p).name for p in before} >= {"manifest.json", "images.ts"}
    assert run(src, out) == 0
    assert mtimes(out) == before


def test_rerun_reports_reused_and_force_reencodes(
    src: Path, out: Path, make_image: MakeImage, capsys: pytest.CaptureFixture[str]
):
    make_image(src / "a.jpg")
    run(src, out)
    capsys.readouterr()
    run(src, out)
    assert "encoded 0, reused 1" in capsys.readouterr().out
    run(src, out, "--force")
    assert "encoded 1, reused 0" in capsys.readouterr().out


def test_orphans_removed_and_tags_json_survives(
    src: Path, out: Path, make_image: MakeImage
):
    make_image(src / "a.jpg", seed=1)
    make_image(src / "b.jpg", seed=2)
    run(src, out)
    gone = next(e for e in manifest_of(out)["images"] if e["sourceName"] == "b.jpg")
    (out / "tags.json").write_text("{}")
    (src / "b.jpg").unlink()
    assert run(src, out) == 0
    assert not (out / gone["full"]).exists()
    assert not (out / gone["thumb"]).exists()
    assert (out / "tags.json").read_text() == "{}"
    assert [e["sourceName"] for e in manifest_of(out)["images"]] == ["a.jpg"]


def test_manifest_sorted_ids_hex_and_subfolder_names(
    src: Path, out: Path, make_image: MakeImage
):
    make_image(src / "z.jpg", seed=1)
    make_image(src / "sub" / "x.jpg", seed=2)
    make_image(src / "m.jpg", seed=3)
    assert run(src, out) == 0
    images = manifest_of(out)["images"]
    names = [e["sourceName"] for e in images]
    assert names == sorted(names) == ["m.jpg", "sub/x.jpg", "z.jpg"]
    assert all(re.fullmatch(r"[0-9a-f]{12}", e["id"]) for e in images)


def test_images_ts_has_one_line_per_id(src: Path, out: Path, make_image: MakeImage):
    make_image(src / "a.jpg", seed=1)
    make_image(src / "b.jpg", seed=2)
    run(src, out)
    lines = (out / "images.ts").read_text(encoding="utf-8").splitlines()
    assert lines[0] == "// Generated by scripts/pack_build.py — do not edit"
    assert lines[-1] == "};"
    body = lines[2:-1]
    images = manifest_of(out)["images"]
    assert len(body) == len(images)
    for line, e in zip(body, images, strict=True):
        assert line == (
            f'  "{e["id"]}": {{ full: require("./img/{e["id"]}.webp"), '
            f'thumb: require("./thumb/{e["id"]}.webp") }},'
        )


def test_output_has_no_exif(src: Path, out: Path, make_image: MakeImage):
    make_image(src / "a.jpg", (200, 100), orientation=6)
    run(src, out)
    entry = manifest_of(out)["images"][0]
    for rel in (entry["full"], entry["thumb"]):
        with Image.open(out / rel) as im:
            assert len(im.getexif()) == 0


def test_long_edges_and_no_upscale(src: Path, out: Path, make_image: MakeImage):
    make_image(src / "big.jpg", (2000, 1000), seed=1)
    make_image(src / "small.jpg", (500, 250), seed=2)
    run(src, out)
    by_name = {e["sourceName"]: e for e in manifest_of(out)["images"]}
    big, small = by_name["big.jpg"], by_name["small.jpg"]
    assert (big["width"], big["height"]) == (1000, 500)
    assert (big["thumbWidth"], big["thumbHeight"]) == (300, 150)
    assert (small["width"], small["height"]) == (500, 250)
    assert (small["thumbWidth"], small["thumbHeight"]) == (300, 150)


def test_truncated_jpeg_skipped_run_succeeds(
    src: Path, out: Path, make_image: MakeImage, capsys: pytest.CaptureFixture[str]
):
    make_image(src / "good.jpg", seed=1)
    cut = make_image(src / "cut.jpg", (300, 300), seed=2, noisy=True)
    data = cut.read_bytes()
    cut.write_bytes(
        data[: len(data) * 6 // 10]
    )  # header intact, scan data cut mid-stream
    assert run(src, out) == 0
    captured = capsys.readouterr()
    assert "skip: cut.jpg:" in captured.err
    assert "skipped 1" in captured.out
    assert [e["sourceName"] for e in manifest_of(out)["images"]] == ["good.jpg"]
    assert not list(out.rglob("*.tmp"))


def test_manifest_contract(src: Path, out: Path, make_image: MakeImage):
    make_image(src / "a.jpg", (2000, 1000), seed=1)
    make_image(src / "sub" / "b.heic", (64, 32), seed=2)
    make_image(src / "c.png", (120, 90), seed=3)
    assert run(src, out) == 0
    manifest = manifest_of(out)
    assert manifest["schemaVersion"] == 1
    assert manifest["packId"] == "poses"
    assert manifest["builtAt"].endswith("Z")
    assert len(manifest["images"]) == 3
    for e in manifest["images"]:
        source_bytes = (src / e["sourceName"]).read_bytes()
        assert e["id"] == hashlib.sha256(source_bytes).hexdigest()[:12]
        assert e["full"] == f"img/{e['id']}.webp"
        assert e["thumb"] == f"thumb/{e['id']}.webp"
        with Image.open(out / e["full"]) as full:
            assert (e["width"], e["height"]) == full.size
        with Image.open(out / e["thumb"]) as thumb:
            assert (e["thumbWidth"], e["thumbHeight"]) == thumb.size


def test_hostile_google_photos_filename(src: Path, out: Path, make_image: MakeImage):
    make_image(src / HOSTILE_NAME, seed=1)
    assert len(HOSTILE_NAME) > 100
    assert run(src, out) == 0
    manifest = manifest_of(out)
    entry = manifest["images"][0]
    assert entry["sourceName"] == HOSTILE_NAME
    ts = (out / "images.ts").read_text(encoding="utf-8")
    assert entry["id"] in ts
    assert "authuser" not in ts
    assert "?" not in ts
    assert "copy" not in ts and "AP1G" not in ts
