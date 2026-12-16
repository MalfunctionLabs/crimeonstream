#!/usr/bin/env python3
"""Export slim public world-map.json (+ basemap copy) for crimeonstream.live/map/.

Run after any world design / parcel change so the website map stays current:

  python export_world_map.py
  python export_world_map.py --rev w1-2026-12-14 --parcels parcels.json

Preferred: leave tools/watch_export_world_map.ps1 running — it re-exports, mirrors
website/, and pushes when Live_City_Unity_XZ.json or Live_City_Team3_Map.png change.
The public /map/ page already polls world-map.meta.json every ~45s.
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEB = HERE.parent
DEFAULT_SRC = Path(r"Z:\Crime on Stream\world\design\v1\Live_City_Unity_XZ.json")
DEFAULT_PNG = Path(r"Z:\Crime on Stream\world\design\v1\Live_City_Team3_Map.png")
DEFAULT_KEYS = Path(r"Z:\Crime on Stream\world\design\v1\Key_Locations.csv")
DEFAULT_FACILITIES = Path(r"Z:\Crime on Stream\world\design\v1\DayZero_Facilities.json")
# Team 3 / mapFeed drop — each write republishes via watch_export_world_map.ps1
DEFAULT_FEED = Path(r"Z:\Crime on Stream\world\map-feed\live.json")
# The game's own exported map (livemap_sync copies it here): where things really are in the built world.
# Its positions win over the design CSV / facilities file for any id both have (G01 moved to Chatfield, 2026-12-15).
DEFAULT_LIVE = WEB / "media" / "livemap" / "map_data.json"
OUT = WEB / "map"
MEDIA = WEB / "media"
# America/Denver standard offset for stamp labels (export machine is local Denver).
DENVER = timezone(timedelta(hours=-7), name="America/Denver")
# Survey / frame markers stay off the public locations layer (design CSV keeps them).
GRID_CORNER_IDS = frozenset({"ORIGIN", "NW", "NE", "SE", "CENTER"})


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def simplify(coords, tol=80.0):
    if len(coords) < 3:
        return coords

    def perp(p, a, b):
        ax, az = a
        bx, bz = b
        px, pz = p
        dx, dz = bx - ax, bz - az
        if dx == 0 and dz == 0:
            return dist(p, a)
        t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)))
        return math.hypot(px - (ax + t * dx), pz - (az + t * dz))

    def rec(pts):
        if len(pts) < 3:
            return pts
        a, b = pts[0], pts[-1]
        i_max, d_max = 0, -1.0
        for i in range(1, len(pts) - 1):
            dd = perp(pts[i], a, b)
            if dd > d_max:
                i_max, d_max = i, dd
        if d_max > tol:
            left = rec(pts[: i_max + 1])
            right = rec(pts[i_max:])
            return left[:-1] + right
        return [a, b]

    return rec(coords)


def ring(coords, tol):
    closed = (
        coords[0] == coords[-1]
        or (
            abs(coords[0][0] - coords[-1][0]) < 1e-6
            and abs(coords[0][1] - coords[-1][1]) < 1e-6
        )
    )
    body = coords[:-1] if closed else coords
    s = simplify(body, tol)
    if closed and s and s[0] != s[-1]:
        s = s + [s[0]]
    return [[round(x, 1), round(z, 1)] for x, z in s]


def line(coords, tol):
    return [[round(x, 1), round(z, 1)] for x, z in simplify(coords, tol)]


def centroid_poly(coords0):
    xs = [c[0] for c in coords0]
    zs = [c[1] for c in coords0]
    return round(sum(xs) / len(xs), 1), round(sum(zs) / len(zs), 1)


def build_layers(features):
    layers = {
        "coast": None,
        "lake": None,
        "islets": [],
        "river": [],
        "roads": {},
        "runway": None,
        "junctions": [],
        "bridge": None,
        "plateaus": [],
        "nodes": [],
    }
    for f in features:
        props = f["properties"]
        kind = props.get("kind", "")
        fid = props.get("id") or f.get("id")
        geom = f["geometry"]
        gtype = geom["type"]
        coords = geom["coordinates"]
        if kind == "mainland_coastal_outline" and gtype == "Polygon":
            layers["coast"] = {"id": fid, "ring": ring(coords[0], 120)}
        elif kind == "freshwater_lake_footprint" and gtype == "Polygon":
            layers["lake"] = {"id": fid, "ring": ring(coords[0], 60)}
        elif kind == "offshore_islet" and gtype == "Polygon":
            layers["islets"].append({"id": fid, "ring": ring(coords[0], 40)})
        elif kind in ("river_centerline", "delta_branch_centerline") and gtype == "LineString":
            layers["river"].append({"id": fid, "kind": kind, "line": line(coords, 50)})
        elif kind == "four_lane_interstate_reference_centerline" and gtype == "LineString":
            layers["roads"]["I01"] = {"id": fid, "line": line(coords, 80)}
        elif kind == "two_lane_mountain_highway_centerline" and gtype == "LineString":
            layers["roads"]["H01"] = {"id": fid, "line": line(coords, 80)}
        elif kind == "runway_surface" and gtype == "Polygon":
            layers["runway"] = {"id": fid, "ring": ring(coords[0], 20)}
        elif kind == "interstate_river_crossing":
            if gtype == "Point":
                layers["bridge"] = {"id": fid, "x": round(coords[0], 1), "z": round(coords[1], 1)}
            elif gtype == "Polygon":
                x, z = centroid_poly(coords[0])
                layers["bridge"] = {"id": fid, "x": x, "z": z}
            elif gtype == "LineString":
                mid = coords[len(coords) // 2]
                layers["bridge"] = {"id": fid, "x": round(mid[0], 1), "z": round(mid[1], 1)}
        elif kind == "bridge_design_envelope" and layers["bridge"] is None and gtype == "Polygon":
            x, z = centroid_poly(coords[0])
            layers["bridge"] = {"id": fid, "x": x, "z": z}
        elif kind == "junction_design_envelope":
            if gtype == "Polygon":
                x, z = centroid_poly(coords[0])
                layers["junctions"].append({"id": fid, "x": x, "z": z})
            elif gtype == "Point":
                layers["junctions"].append(
                    {"id": fid, "x": round(coords[0], 1), "z": round(coords[1], 1)}
                )
        elif kind == "buildable_terrain_target_not_road":
            if gtype == "Point":
                layers["plateaus"].append(
                    {"id": fid, "x": round(coords[0], 1), "z": round(coords[1], 1)}
                )
            elif gtype == "Polygon":
                x, z = centroid_poly(coords[0])
                layers["plateaus"].append({"id": fid, "x": x, "z": z})
        elif "node" in kind and gtype == "Point":
            layers["nodes"].append(
                {"id": fid, "x": round(coords[0], 1), "z": round(coords[1], 1)}
            )
    return layers


def load_key_locations(path: Path):
    if not path.exists():
        return []
    import csv

    out = []
    with path.open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            kid = (row.get("id") or "").strip()
            if not kid or kid in GRID_CORNER_IDS:
                continue
            try:
                x = float(row["unity_x_m"])
                z = float(row["unity_z_m"])
            except (KeyError, TypeError, ValueError):
                continue
            note = (row.get("note") or "").strip()
            out.append(
                {
                    "id": kid,
                    "name": note or kid,
                    "x": round(x, 1),
                    "z": round(z, 1),
                }
            )
    return out


def load_facilities(path: Path):
    if not path.exists():
        return []
    raw = json.loads(path.read_text(encoding="utf-8"))
    items = raw.get("facilities") if isinstance(raw, dict) else raw
    out = []
    for f in items or []:
        try:
            x = float(f.get("unity_x_m", f.get("x")))
            z = float(f.get("unity_z_m", f.get("z")))
        except (TypeError, ValueError):
            continue
        fid = f.get("id")
        if not fid:
            continue
        out.append(
            {
                "id": fid,
                "kind": f.get("kind") or "facility",
                "name": f.get("label") or f.get("name") or fid,
                "x": round(x, 1),
                "z": round(z, 1),
            }
        )
    return out


def load_feed(path: Path):
    """Team 3 mapFeed drop: {schema,rev,updated,layers:{locations,facilities,changes}}."""
    empty = {"locations": [], "facilities": [], "changes": [], "rev": None}
    if not path.exists():
        return empty
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return empty
    layers = raw.get("layers") if isinstance(raw, dict) else None
    if not isinstance(layers, dict):
        layers = {}

    def norm_points(rows, default_kind=None):
        out = []
        for r in rows or []:
            if not isinstance(r, dict):
                continue
            try:
                x = float(r["x"])
                z = float(r["z"])
            except (KeyError, TypeError, ValueError):
                continue
            item = {
                "id": r.get("id") or f"pt-{len(out)}",
                "x": round(x, 1),
                "z": round(z, 1),
            }
            if r.get("name"):
                item["name"] = r["name"]
            if r.get("label"):
                item["label"] = r["label"]
            kind = r.get("kind") or default_kind
            if kind:
                item["kind"] = kind
            out.append(item)
        return out

    return {
        "locations": norm_points(layers.get("locations")),
        "facilities": norm_points(layers.get("facilities"), "facility"),
        "changes": norm_points(layers.get("changes"), "change"),
        "rev": raw.get("rev") if isinstance(raw, dict) else None,
    }


def load_live_positions(path: Path):
    """id -> (x, z) from the game's map_data.json features; {} when missing or unreadable."""
    if not path or not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    out = {}
    for f in raw.get("features") or [] if isinstance(raw, dict) else []:
        try:
            out[f["id"]] = (round(float(f["x"]), 1), round(float(f["z"]), 1))
        except (KeyError, TypeError, ValueError):
            continue
    return out


def apply_live_positions(items, live):
    """Move every item whose id the live game map knows to the game's position. Returns the ids moved."""
    moved = []
    for item in items:
        pos = live.get(item.get("id"))
        if pos and (item.get("x"), item.get("z")) != pos:
            item["x"], item["z"] = pos
            moved.append(item["id"])
    return moved


def merge_by_id(base, overlay):
    """Overlay wins on matching id; base fills gaps."""
    by = {item["id"]: dict(item) for item in base if item.get("id")}
    for item in overlay:
        iid = item.get("id")
        if not iid:
            continue
        by[iid] = {**by.get(iid, {}), **item}
    return list(by.values())


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--src", type=Path, default=DEFAULT_SRC)
    ap.add_argument("--png", type=Path, default=DEFAULT_PNG)
    ap.add_argument("--keys", type=Path, default=DEFAULT_KEYS)
    ap.add_argument("--facilities", type=Path, default=DEFAULT_FACILITIES)
    ap.add_argument("--feed", type=Path, default=DEFAULT_FEED)
    ap.add_argument("--live", type=Path, default=DEFAULT_LIVE, help="Game map_data.json; its positions win")
    ap.add_argument("--rev", default=None, help="Map pack revision id (default: timestamped)")
    ap.add_argument("--parcels", type=Path, default=None, help="Optional parcels JSON array")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()

    data = json.loads(args.src.read_text(encoding="utf-8"))
    now = datetime.now(DENVER)
    rev = args.rev or now.strftime("w-%Y%m%d-%H%M")
    parcels = []
    if args.parcels and args.parcels.exists():
        parcels = json.loads(args.parcels.read_text(encoding="utf-8"))
        if isinstance(parcels, dict):
            parcels = parcels.get("parcels", [])

    # Preserve owner lock counters if an existing pack is present.
    prev_policy = None
    prev_proposals = []
    existing = args.out / "world-map.json"
    if existing.exists():
        try:
            old = json.loads(existing.read_text(encoding="utf-8"))
            prev_policy = old.get("roads_policy")
            prev_proposals = old.get("road_proposals") or []
        except (OSError, ValueError):
            pass

    roads_policy = prev_policy or {
        "I01": {
            "label": "Interstate loop I01",
            "locked": False,
            "owner_edits_left": 3,
            "lock_when_exhausted": True,
        },
        "H01": {
            "label": "Mountain highway H01",
            "locked": False,
            "owner_edits_left": 3,
            "lock_when_exhausted": True,
        },
        "local": {"label": "New road", "locked": False, "open": True},
    }

    feed = load_feed(args.feed)
    locations = merge_by_id(load_key_locations(args.keys), feed["locations"])
    facilities = merge_by_id(load_facilities(args.facilities), feed["facilities"])
    changes = feed["changes"]
    live = load_live_positions(args.live)
    moved = apply_live_positions(locations, live) + apply_live_positions(facilities, live)
    if moved:
        print("moved to live game positions:", ", ".join(sorted(set(moved))))

    layers = build_layers(data["features"])
    layers["locations"] = locations
    layers["facilities"] = facilities
    layers["changes"] = changes

    pack = {
        "schema": 1,
        "game": "COS",
        "title": "Live City",
        "rev": rev,
        "updated": now.isoformat(timespec="seconds"),
        "units": "m",
        "coordinate_order": ["X_east", "Z_north"],
        "frame_m": data["frame_m"],
        "origin": "SW corner of frame; X east, Z north",
        "cell_m": 2000,
        "cells": {
            "cols": 13,
            "rows": 13,
            "id_format": "C<col00-12><row00-12> from SW",
        },
        "basemap": {
            "image": "/media/world-map.png",
            "note": "Design plate aligned to frame; road vectors for draw mode",
        },
        "center": {"x": 13000, "z": 13000, "cell": "C0606"},
        "layers": layers,
        "roads_policy": roads_policy,
        "road_proposals": prev_proposals,
        "parcels": parcels,
        "notes": (
            "Rebuild with tools/export_world_map.py (or watch_export_world_map.ps1). "
            "Live overlays: Z:/Crime on Stream/world/map-feed/live.json from Team 3 mapFeed."
        ),
    }

    args.out.mkdir(parents=True, exist_ok=True)
    MEDIA.mkdir(parents=True, exist_ok=True)
    out_json = args.out / "world-map.json"
    out_json.write_text(json.dumps(pack, separators=(",", ":")), encoding="utf-8")
    meta = {
        "schema": 1,
        "rev": rev,
        "updated": pack["updated"],
        "url": "/map/world-map.json",
    }
    (args.out / "world-map.meta.json").write_text(json.dumps(meta), encoding="utf-8")
    if args.png.exists():
        shutil.copy2(args.png, MEDIA / "world-map.png")

    print("rev", rev)
    print("wrote", out_json, out_json.stat().st_size, "bytes")
    print(
        "coast",
        len(layers["coast"]["ring"]) if layers["coast"] else 0,
        "I01",
        len(layers["roads"].get("I01", {}).get("line", [])),
        "H01",
        len(layers["roads"].get("H01", {}).get("line", [])),
        "locations",
        len(locations),
        "facilities",
        len(facilities),
        "changes",
        len(changes),
        "parcels",
        len(parcels),
    )


if __name__ == "__main__":
    main()
