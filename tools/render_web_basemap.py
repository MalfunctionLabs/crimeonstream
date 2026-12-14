#!/usr/bin/env python3
"""Render a clean 26 km frame basemap PNG from Live_City_Unity_XZ.json (no chrome)."""
from __future__ import annotations

import json
from pathlib import Path

try:
    from PIL import Image, ImageDraw
except ImportError:
    import subprocess, sys
    subprocess.check_call([sys.executable, "-m", "pip", "install", "pillow", "-q"])
    from PIL import Image, ImageDraw

DESIGN = Path(r"Z:\Crime on Stream\world\design\v1\Live_City_Unity_XZ.json")
OUT = Path(r"M:\Malfunction Labs\HEAD QUARTERS\LABS\Websites\CRIME.(x)-COS\website\media\world-map.png")
SIZE = 2048
FRAME = 26000.0


def xy(p):
    # X east -> image x; Z north -> image y flipped
    x = p[0] / FRAME * (SIZE - 1)
    y = (1.0 - p[1] / FRAME) * (SIZE - 1)
    return (x, y)


def poly(draw, ring, fill, outline=None, width=1):
    pts = [xy(p) for p in ring]
    draw.polygon(pts, fill=fill, outline=outline)
    if outline and width > 1:
        draw.line(pts + [pts[0]], fill=outline, width=width)


def line(draw, pts, fill, width=2):
    draw.line([xy(p) for p in pts], fill=fill, width=width, joint="curve")


def main():
    d = json.loads(DESIGN.read_text(encoding="utf-8"))
    feats = {f["properties"]["id"]: f for f in d["features"]}
    img = Image.new("RGB", (SIZE, SIZE), (18, 32, 48))
    draw = ImageDraw.Draw(img)

    # ocean already bg; coast land
    coast = feats["COAST"]["geometry"]["coordinates"][0]
    poly(draw, coast, fill=(52, 78, 48), outline=(40, 60, 38), width=2)
    for i in range(1, 7):
        key = f"ISLET0{i}"
        if key in feats:
            poly(draw, feats[key]["geometry"]["coordinates"][0], fill=(46, 70, 44))
    if "LAKE" in feats:
        poly(draw, feats["LAKE"]["geometry"]["coordinates"][0], fill=(40, 110, 140))
    for rid, color, w in (("R01", (50, 130, 160), 2), ("R01-D1", (50, 130, 160), 2), ("R01-D2", (50, 130, 160), 2)):
        if rid in feats and feats[rid]["geometry"]["type"] == "LineString":
            line(draw, feats[rid]["geometry"]["coordinates"], color, w)

    # Roads — H01 under I01
    line(draw, feats["H01"]["geometry"]["coordinates"], (230, 230, 220), 3)
    line(draw, feats["I01"]["geometry"]["coordinates"], (240, 178, 40), 4)

    # Junctions
    for jid, col in (("J01", (61, 214, 224)), ("J02", (61, 214, 224)), ("B01", (243, 239, 228))):
        if jid in feats:
            p = xy(feats[jid]["geometry"]["coordinates"])
            r = 5
            draw.ellipse((p[0] - r, p[1] - r, p[0] + r, p[1] + r), fill=col)

    # light grid every 2 km
    for i in range(0, 14):
        u = i * 2000 / FRAME * (SIZE - 1)
        draw.line([(u, 0), (u, SIZE)], fill=(55, 70, 85), width=1)
        draw.line([(0, u), (SIZE, u)], fill=(55, 70, 85), width=1)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT, "PNG", optimize=True)
    print("wrote", OUT, OUT.stat().st_size)


if __name__ == "__main__":
    main()
