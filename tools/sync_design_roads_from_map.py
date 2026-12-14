#!/usr/bin/env python3
"""Apply owner road fits onto the dense design pack (keep B01 / terrain fidelity).

West proposal  -> splice into dense I01 (coastal).
North/South    -> rebuild H01 ends as new H↔I connections; drop old H↔I tips.
J01/J02        -> H01 start/end; I01 rotated to start at new J01.

  python sync_design_roads_from_map.py
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path

PROP = Path(r"Z:\Crime on Stream\world\proposals\roads")
DESIGN = Path(r"Z:\Crime on Stream\world\design\v1")
READER = Path(r"Z:\Crime on Stream\game\Assets\Editor\WorldImport\WorldDesignReader.cs")
STEP_M = 25.0


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def stations(pts):
    s = [0.0]
    for i in range(1, len(pts)):
        s.append(s[-1] + dist(pts[i - 1], pts[i]))
    return s


def load_prop(name):
    raw = (PROP / name).read_text(encoding="utf-8")
    obj, _ = json.JSONDecoder().raw_decode(raw.lstrip())
    return [list(map(float, p)) for p in obj["line"]]


def densify(pts, step=STEP_M):
    if len(pts) < 2:
        return [list(p) for p in pts]
    out = [list(pts[0])]
    for i in range(1, len(pts)):
        a, b = pts[i - 1], pts[i]
        seg = dist(a, b)
        if seg < 1e-6:
            continue
        n = max(1, int(math.floor(seg / step)))
        for k in range(1, n):
            t = (k * step) / seg
            out.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
        out.append(list(b))
    cleaned = [out[0]]
    for p in out[1:]:
        if dist(cleaned[-1], p) > 0.05:
            cleaned.append(p)
    return cleaned


def project(pts, st, pt):
    best_d, best_s = 1e18, 0.0
    closest = list(pts[0])
    for i in range(len(pts) - 1):
        ax, az = pts[i]
        bx, bz = pts[i + 1]
        dx, dz = bx - ax, bz - az
        denom = dx * dx + dz * dz
        t = 0.0 if denom < 1e-9 else max(
            0.0, min(1.0, ((pt[0] - ax) * dx + (pt[1] - az) * dz) / denom)
        )
        cx, cz = ax + t * dx, az + t * dz
        d = dist((cx, cz), pt)
        if d < best_d:
            best_d = d
            best_s = st[i] + t * (st[i + 1] - st[i])
            closest = [cx, cz]
    return best_d, best_s, closest


def nearest_idx(pts, pt):
    return min(range(len(pts)), key=lambda i: dist(pts[i], pt))


def orient(seg, a, b):
    if dist(seg[0], a) + dist(seg[-1], b) <= dist(seg[-1], a) + dist(seg[0], b):
        return [list(p) for p in seg]
    return [list(p) for p in reversed(seg)]


def rotate_closed(pts, start_idx):
    body = pts[:-1] if dist(pts[0], pts[-1]) < 0.05 else list(pts)
    start_idx %= len(body)
    body = body[start_idx:] + body[:start_idx]
    return [list(p) for p in body] + [list(body[0])]


def translate_ring(ring, dx, dz):
    return [[p[0] + dx, p[1] + dz] for p in ring]


def splice_span(core, lo, hi, seg):
    return core[:lo] + [list(p) for p in seg] + core[hi + 1 :]


def main():
    geom_path = DESIGN / "Live_City_Unity_XZ.json"
    geom = json.loads(geom_path.read_text(encoding="utf-8"))
    feats = {f["properties"]["id"]: f for f in geom["features"]}

    i01_old = [list(map(float, p)) for p in feats["I01"]["geometry"]["coordinates"]]
    h01_old = [list(map(float, p)) for p in feats["H01"]["geometry"]["coordinates"]]
    old_j01 = list(map(float, feats["J01"]["geometry"]["coordinates"]))
    old_j02 = list(map(float, feats["J02"]["geometry"]["coordinates"]))
    old_b01 = list(map(float, feats["B01"]["geometry"]["coordinates"]))

    west = load_prop("COS_road_I01_20261214T043152Z.json")
    south = load_prop("COS_road_I01_20261214T043214Z.json")
    north = load_prop("COS_road_I01_20261214T043233Z.json")

    closed = dist(i01_old[0], i01_old[-1]) < 0.05
    icore = [list(p) for p in (i01_old[:-1] if closed else i01_old)]

    i0 = nearest_idx(icore, west[0])
    i1 = nearest_idx(icore, west[-1])
    if i0 > i1:
        i0, i1 = i1, i0
        west = list(reversed(west))
    west = orient(west, icore[i0], icore[i1])
    west_d = densify(west, STEP_M)
    print(f"I01 west splice {i0}..{i1} -> {len(west_d)} verts")
    icore = splice_span(icore, i0, i1, west_d)

    hn = nearest_idx(h01_old, north[0])
    hs = nearest_idx(h01_old, south[0])
    if hn > hs:
        raise SystemExit(f"bad H cuts hn={hn} hs={hs}")
    print(f"H01 spine keep [{hn}..{hs}] / {len(h01_old)}")
    spine = [list(p) for p in h01_old[hn : hs + 1]]

    # I-side of north prop is the western end near I01 north; south I-side near old J02 approach
    north_i_guess = north[-1] if dist(north[-1], [14332, 21713]) < dist(north[0], [14332, 21713]) else north[0]
    south_i_guess = south[-1] if dist(south[-1], [18526, 7245]) < dist(south[0], [18526, 7245]) else south[0]

    j01 = list(icore[nearest_idx(icore, north_i_guess)])
    j02 = list(icore[nearest_idx(icore, south_i_guess)])

    north_seg = densify(orient(north, j01, spine[0]), STEP_M)
    south_seg = densify(orient(south, spine[-1], j02), STEP_M)
    north_seg[0], north_seg[-1] = list(j01), list(spine[0])
    south_seg[0], south_seg[-1] = list(spine[-1]), list(j02)
    spine_d = densify(spine, STEP_M)

    h01 = list(north_seg)
    h01 += spine_d[1:] if dist(h01[-1], spine_d[0]) < 0.5 else spine_d
    h01 += south_seg[1:] if dist(h01[-1], south_seg[0]) < 0.5 else south_seg
    h01[0], h01[-1] = list(j01), list(j02)

    i01 = rotate_closed(icore + [list(icore[0])], nearest_idx(icore, j01))
    i01[0], i01[-1] = list(j01), list(j01)

    i_st, h_st = stations(i01), stations(h01)
    bd, bs, b_on = project(i01, i_st, old_b01)
    print(f"B01 on I01 d={bd:.3f}m station={bs:.1f}")
    b01 = list(old_b01)
    if bd >= 1.0:
        print(f"snap B01 onto I01 by {bd:.3f}m")
        b01 = b_on
        bd, bs, _ = project(i01, i_st, b01)

    feats["I01"]["geometry"]["coordinates"] = [[round(p[0], 6), round(p[1], 6)] for p in i01]
    feats["I01"]["properties"]["length_m"] = round(i_st[-1], 3)
    feats["I01"]["properties"]["closed"] = True
    feats["H01"]["geometry"]["coordinates"] = [[round(p[0], 6), round(p[1], 6)] for p in h01]
    feats["H01"]["properties"]["length_m"] = round(h_st[-1], 3)
    feats["H01"]["properties"]["closed"] = False
    feats["J01"]["geometry"]["coordinates"] = [round(j01[0], 6), round(j01[1], 6)]
    feats["J02"]["geometry"]["coordinates"] = [round(j02[0], 6), round(j02[1], 6)]
    feats["B01"]["geometry"]["coordinates"] = [round(b01[0], 6), round(b01[1], 6)]

    feats["J01-RESERVE"]["geometry"]["coordinates"] = [
        translate_ring(r, j01[0] - old_j01[0], j01[1] - old_j01[1])
        for r in feats["J01-RESERVE"]["geometry"]["coordinates"]
    ]
    feats["J02-RESERVE"]["geometry"]["coordinates"] = [
        translate_ring(r, j02[0] - old_j02[0], j02[1] - old_j02[1])
        for r in feats["J02-RESERVE"]["geometry"]["coordinates"]
    ]
    if dist(b01, old_b01) > 0.01 and "B01-RESERVE" in feats:
        feats["B01-RESERVE"]["geometry"]["coordinates"] = [
            translate_ring(r, b01[0] - old_b01[0], b01[1] - old_b01[1])
            for r in feats["B01-RESERVE"]["geometry"]["coordinates"]
        ]

    geom_path.write_text(json.dumps(geom, indent=2), encoding="utf-8")
    print("I01", len(i01), round(i_st[-1], 3), "H01", len(h01), round(h_st[-1], 3))
    print("J01", j01, "J02", j02)

    cl = ["route_id,vertex,station_m,unity_x_m,unity_z_m,latitude_deg,longitude_deg"]
    for rid, pts, st in (("I01", i01, i_st), ("H01", h01, h_st)):
        for i, p in enumerate(pts):
            cl.append(f"{rid},{i},{st[i]:.3f},{p[0]:.3f},{p[1]:.3f},,")
    (DESIGN / "Road_Centerlines_25m.csv").write_text("\n".join(cl) + "\n", encoding="utf-8")

    def controls(rid, pts, st, n0, n1):
        rows = [(pts[0], n0)]
        target = 1200.0
        for i in range(1, len(pts) - 1):
            if st[i] >= target:
                rows.append((pts[i], ""))
                target += 1200.0
        rows.append((pts[-1], n1))
        return [f"{rid},{n:03d},{p[0]:.3f},{p[1]:.3f},,,{note}" for n, (p, note) in enumerate(rows, 1)]

    cp = ["route_id,control_point,unity_x_m,unity_z_m,latitude_deg,longitude_deg,note"]
    cp += controls("I01", i01, i_st, "J01", "J01")
    cp += controls("H01", h01, h_st, "J01", "J02")
    (DESIGN / "Road_Control_Points.csv").write_text("\n".join(cp) + "\n", encoding="utf-8")

    key_path = DESIGN / "Key_Locations.csv"
    rows = key_path.read_text(encoding="utf-8").splitlines()
    out = [rows[0]]
    for row in rows[1:]:
        if not row.strip():
            continue
        pid = row.split(",")[0]
        if pid == "J01":
            out.append(f"J01,{j01[0]:.3f},{j01[1]:.3f},,,north H-I connection (owner v1)")
        elif pid == "J02":
            out.append(f"J02,{j02[0]:.3f},{j02[1]:.3f},,,south H-I connection (owner v1)")
        else:
            out.append(row)
    key_path.write_text("\n".join(out) + "\n", encoding="utf-8")

    text = READER.read_text(encoding="utf-8")
    text2 = re.sub(
        r"public const double LengthI01M = [0-9.]+;",
        f"public const double LengthI01M = {i_st[-1]:.3f};",
        text,
    )
    text2 = re.sub(
        r"public const double LengthH01M = [0-9.]+;",
        f"public const double LengthH01M = {h_st[-1]:.3f};",
        text2,
    )
    READER.write_text(text2, encoding="utf-8")

    meta = {
        "i01_length_m": round(i_st[-1], 3),
        "h01_length_m": round(h_st[-1], 3),
        "i01_vertices": len(i01),
        "h01_vertices": len(h01),
        "j01": j01,
        "j02": j02,
        "b01": b01,
        "b01_dist_m": round(bd, 3),
    }
    (DESIGN / "owner_v1_road_sync.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print("done", meta)


if __name__ == "__main__":
    main()
