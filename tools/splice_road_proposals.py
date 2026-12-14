#!/usr/bin/env python3
"""Splice partial road proposals into the official centerline (from original base).

Each proposal replaces the nearest stretch of the base line. All proposals are
matched against the same original line, then applied high-index-first.

  python splice_road_proposals.py --map world-map.json --target I01 --proposal a.json b.json --out merged.json
"""
from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path


def load_proposal(path: Path) -> dict:
    raw = path.read_text(encoding="utf-8")
    obj, _ = json.JSONDecoder().raw_decode(raw.lstrip())
    m = re.search(r"\}\s*(.+)\s*$", raw, re.S)
    if m:
        tail = m.group(1).strip()
        if tail and not tail.startswith("{"):
            obj["owner_note"] = tail
    return obj


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def project_to_polyline(line, pt):
    """Return (segment_index, t, closest_point, distance). segment_index is start vertex."""
    best = (0, 0.0, line[0], dist(line[0], pt))
    for i in range(len(line) - 1):
        ax, az = line[i]
        bx, bz = line[i + 1]
        dx, dz = bx - ax, bz - az
        denom = dx * dx + dz * dz
        if denom <= 1e-9:
            t = 0.0
            cx, cz = ax, az
        else:
            t = max(0.0, min(1.0, ((pt[0] - ax) * dx + (pt[1] - az) * dz) / denom))
            cx, cz = ax + t * dx, az + t * dz
        d = dist((cx, cz), pt)
        if d < best[3]:
            best = (i, t, (cx, cz), d)
    return best


def arc_len(line, i0, i1):
    if i0 > i1:
        i0, i1 = i1, i0
    n = 0.0
    for i in range(i0, i1):
        n += dist(line[i], line[i + 1])
    return n


def choose_span(line, i_a, i_b):
    """Pick direct or wrap span on an open polyline (prefer shorter arc)."""
    if i_a == i_b:
        return i_a, i_b, "point"
    lo, hi = (i_a, i_b) if i_a < i_b else (i_b, i_a)
    direct = arc_len(line, lo, hi)
    # wrap only meaningful if nearly closed
    if dist(line[0], line[-1]) < 500:
        wrap = arc_len(line, 0, lo) + arc_len(line, hi, len(line) - 1)
        if wrap + 1 < direct:
            return lo, hi, "wrap"
    return lo, hi, "direct"


def splice_one(base, segment):
    if len(segment) < 2:
        raise ValueError("segment needs >= 2 points")
    i0, t0, _, d0 = project_to_polyline(base, segment[0])
    i1, t1, _, d1 = project_to_polyline(base, segment[-1])
    # Vertex indices to cut: include projected segments
    v0 = i0 if t0 < 0.5 else min(i0 + 1, len(base) - 1)
    v1 = i1 if t1 < 0.5 else min(i1 + 1, len(base) - 1)
    # Orient segment to match increasing index when possible
    lo, hi, mode = choose_span(base, v0, v1)
    seg = [list(map(float, p)) for p in segment]
    if mode == "direct":
        # Ensure seg runs lo -> hi geographically vs base direction
        if dist(seg[0], base[lo]) > dist(seg[-1], base[lo]):
            seg = list(reversed(seg))
        if lo == hi:
            # Insert as local detour replacing a single vertex neighborhood
            new_line = base[:lo] + seg + base[hi + 1 :]
        else:
            new_line = base[:lo] + seg + base[hi + 1 :]
    else:
        # wrap: keep middle [lo..hi], replace outside with segment
        if dist(seg[0], base[hi]) > dist(seg[-1], base[hi]):
            seg = list(reversed(seg))
        new_line = base[lo : hi + 1] + seg
        # rotate so it starts near original start if possible
        # keep as-is; apply_road_edit stores full line
    info = {
        "v0": lo,
        "v1": hi,
        "mode": mode,
        "d0": round(d0, 1),
        "d1": round(d1, 1),
        "inserted": len(seg),
        "base_pts": len(base),
        "out_pts": len(new_line),
    }
    return new_line, info


def path_len(line):
    return sum(dist(line[i], line[i + 1]) for i in range(len(line) - 1))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--map", type=Path, required=True)
    ap.add_argument("--target", required=True, choices=("I01", "H01"))
    ap.add_argument("--proposal", type=Path, nargs="+", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--max-endpoint-m", type=float, default=5000.0)
    args = ap.parse_args()

    pack = json.loads(args.map.read_text(encoding="utf-8"))
    base = [list(p) for p in pack["layers"]["roads"][args.target]["line"]]
    # Match all against original; apply from highest cut index downward.
    planned = []
    notes = []
    for path in args.proposal:
        prop = load_proposal(path)
        if prop.get("target") != args.target:
            raise SystemExit(f"{path.name}: target {prop.get('target')} != {args.target}")
        # Dry-run match on original for ordering
        _, info = splice_one(base, prop["line"])
        if info["d0"] > args.max_endpoint_m or info["d1"] > args.max_endpoint_m:
            print("WARN far endpoints", path.name, info)
        planned.append((info["v0"], info["v1"], path, prop))
        if prop.get("owner_note"):
            notes.append(prop["owner_note"])
        print("match", path.name, info)

    planned.sort(key=lambda t: t[0], reverse=True)
    line = [list(p) for p in base]
    reports = []
    for v0, v1, path, prop in planned:
        line, info = splice_one(line, prop["line"])
        info["file"] = path.name
        info["owner_note"] = prop.get("owner_note")
        reports.append(info)
        print("apply", path.name, info)

    out = {
        "schema": 1,
        "kind": "road_proposal",
        "game": "COS",
        "target": args.target,
        "action": "adjust",
        "map_rev": pack.get("rev"),
        "units": "m",
        "coordinate_order": ["X_east", "Z_north"],
        "line": [[round(p[0], 1), round(p[1], 1)] for p in line],
        "length_m": round(path_len(line), 1),
        "point_count": len(line),
        "spliced_from": [p.name for _, _, p, _ in planned],
        "splice_report": reports,
        "note": "Owner v1 interstate fit — spliced partial draws into official "
        + args.target
        + ". "
        + " | ".join(notes),
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print("wrote", args.out, "pts", out["point_count"], "len_m", out["length_m"], "was", len(base), round(path_len(base), 1))


if __name__ == "__main__":
    main()
