"""Shared test setup: scripts/ on sys.path (P4 reuses it) and a generated-image factory.

Fixtures are generated at test time because pillow-heif encodes HEIC in-process, so no binary files
enter git.
"""

import random
import sys
from collections.abc import Callable
from pathlib import Path

import pytest
from PIL import Image
from pillow_heif import register_heif_opener

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
register_heif_opener()

ORIENTATION_TAG = 0x0112


@pytest.fixture
def make_image() -> Callable[..., Path]:
    """Return make_image(path, size, *, mode, orientation, seed, noisy) -> path; format from suffix."""

    def _make(
        path: Path,
        size: tuple[int, int] = (64, 48),
        *,
        mode: str = "RGB",
        orientation: int | None = None,
        seed: int = 0,
        noisy: bool = False,
    ) -> Path:
        rng = random.Random(seed)
        base = tuple(rng.randrange(256) for _ in range(3))
        fill = (*base, 255) if mode == "RGBA" else base
        im = Image.new(mode, size, fill)
        if noisy:  # incompressible scan data, so a truncated file really loses pixels
            pixels = [
                tuple(rng.randrange(256) for _ in range(3))
                for _ in range(size[0] * size[1])
            ]
            im.putdata(pixels)
        save_args: dict = {}
        if orientation is not None:
            exif = Image.Exif()
            exif[ORIENTATION_TAG] = orientation
            save_args["exif"] = exif
        path.parent.mkdir(parents=True, exist_ok=True)
        im.save(path, **save_args)
        return path

    return _make
