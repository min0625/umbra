"""Regenerates web/moon.jpg, the near side of the Moon as the page wraps it on a sphere.

    pip install pillow
    python tools/build-moon.py lroc_color_2k.jpg

The source is the 2048 x 1024 colour map of NASA's CGI Moon Kit, linked from
https://science.nasa.gov/svs/cgi-moon-kit/. Longitudes beyond 100 degrees never face the
Earth, so they are cut off.
"""
import sys
from pathlib import Path

from PIL import Image

LIMIT = 100  # degrees of longitude either side of the centre; web/moon.js knows it too

source = Image.open(sys.argv[1]).convert("RGB")
width, height = source.size
half = round(width * LIMIT / 360)
near = source.crop((width // 2 - half, 0, width // 2 + half, height))
out = Path(__file__).resolve().parent.parent / "web" / "moon.jpg"
near.save(out, quality=74, optimize=True, progressive=True)
print(f"{out.name}: {near.size[0]} x {near.size[1]}, {out.stat().st_size // 1024} KB")
