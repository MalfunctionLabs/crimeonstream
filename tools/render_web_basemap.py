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
# Concept palette (Lead 2026-12-14): deep navy sea, green land, grey-brown rock.
SEA = (12, 22, 40)          # deep navy
LAND = (46, 92, 52)         # green land
LAND_EDGE = (34, 70, 40)
ROCK = (110, 96, 78)        # grey-brown rock / ridge
ROCK_EDGE = (86, 74, 60)
LAKE = (28, 72, 108)        # inland water, still dark
RIVER = (36, 88, 120)
ROAD_H = (210, 200, 180)
ROAD_I = (240, 178, 40)     # amber interstate
LABEL = (243, 239, 228)     # cream
PIN = (61, 214, 224)
GRID = (28, 40, 58)

OUT_REPO = Path(r"M:\Malfunction Labs\HEAD QUARTERS\LABS\Websites\CRIME.(x)-COS\repo\media\world-map.png")
OUT_MIRROR = Path(r"M:\Malfunction Labs\HEAD QUARTERS\LABS\Websites\CRIME.(x)-COS\website\media\world-map.png")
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


def label(draw, text, p, fill=LABEL):
    # Pillow default font; keep small and cream for glance readability
    draw.text((p[0] + 7, p[1] - 6), text, fill=fill)


def main():
    d = json.loads(DESIGN.read_text(encoding="utf-8"))
    feats = {f["properties"]["id"]: f for f in d["features"]}
    img = Image.new("RGB", (SIZE, SIZE), SEA)
    draw = ImageDraw.Draw(img)

    coast = feats["COAST"]["geometry"]["coordinates"][0]
    poly(draw, coast, fill=LAND, outline=LAND_EDGE, width=2)
    for i in range(1, 7):
        key = f"ISLET0{i}"
        if key in feats:
            poly(draw, feats[key]["geometry"]["coordinates"][0], fill=LAND, outline=LAND_EDGE)
    if "LAKE" in feats:
        poly(draw, feats["LAKE"]["geometry"]["coordinates"][0], fill=LAKE, outline=(22, 56, 88), width=1)
    for rid, color, w in (("R01", RIVER, 2), ("R01-D1", RIVER, 2), ("R01-D2", RIVER, 2)):
        if rid in feats and feats[rid]["geometry"]["type"] == "LineString":
            line(draw, feats[rid]["geometry"]["coordinates"], color, w)

    # Eastern ridge / rock — grey-brown stroke from guide + plateau markers
    if "RIDGE-GUIDE" in feats and feats["RIDGE-GUIDE"]["geometry"]["type"] == "LineString":
        line(draw, feats["RIDGE-GUIDE"]["geometry"]["coordinates"], ROCK, 10)
        line(draw, feats["RIDGE-GUIDE"]["geometry"]["coordinates"], ROCK_EDGE, 3)
    for pid in ("PLATEAU01", "PLATEAU02", "PLATEAU03", "PLATEAU04", "PLATEAU05", "PLATEAU06"):
        if pid in feats and feats[pid]["geometry"]["type"] == "Point":
            p = xy(feats[pid]["geometry"]["coordinates"])
            r = 14
            draw.ellipse((p[0] - r, p[1] - r, p[0] + r, p[1] + r), fill=ROCK, outline=ROCK_EDGE)

    if "RW01" in feats and feats["RW01"]["geometry"]["type"] == "Polygon":
        poly(draw, feats["RW01"]["geometry"]["coordinates"][0], fill=(70, 72, 68), outline=(120, 120, 110), width=1)

    line(draw, feats["H01"]["geometry"]["coordinates"], ROAD_H, 3)
    line(draw, feats["I01"]["geometry"]["coordinates"], ROAD_I, 4)

    for jid, col, name in (("J01", PIN, "J01"), ("J02", PIN, "J02"), ("B01", LABEL, "B01")):
        if jid in feats:
            p = xy(feats[jid]["geometry"]["coordinates"])
            r = 5
            draw.ellipse((p[0] - r, p[1] - r, p[0] + r, p[1] + r), fill=col)
            label(draw, name, p)

    for i in range(0, 14):
        u = i * 2000 / FRAME * (SIZE - 1)
        draw.line([(u, 0), (u, SIZE)], fill=GRID, width=1)
        draw.line([(0, u), (SIZE, u)], fill=GRID, width=1)

    for out in (OUT_REPO, OUT_MIRROR):
        out.parent.mkdir(parents=True, exist_ok=True)
        img.save(out, "PNG", optimize=True)
        print("wrote", out, out.stat().st_size)


if __name__ == "__main__":
    main()
