#!/usr/bin/env python3
"""Apply owner road fits — keep the drawn N/S/W shapes.

North & south connectors follow the owner's control points (Catmull-Rom),
with only light smoothing and short end-blends onto I01 / H01 spine.
No Bezier replacement of the intended path.

  python apply_owner_roads_faithful.py
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path

PROP = Path(r"Z:\Crime on Stream\world\proposals\roads")
DESIGN = Path(r"Z:\Crime on Stream\world\design\v1")
ORIG = DESIGN / "_orig_xz.json"
READER = Path(r"Z:\Crime on Stream\game\Assets\Editor\WorldImport\WorldDesignReader.cs")
WEB_MAP = Path(
    r"M:\Malfunction Labs\HEAD QUARTERS\LABS\Websites\CRIME.(x)-COS\website\map\world-map.json"
)
STEP = 25.0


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
    return [[float(p[0]), float(p[1])] for p in obj["line"]]


def nearest_idx(pts, pt):
    return min(range(len(pts)), key=lambda i: dist(pts[i], pt))


def project(pts, st, pt):
    best = (1e18, 0.0, list(pts[0]), 0)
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
        if d < best[0]:
            best = (d, st[i] + t * (st[i + 1] - st[i]), [cx, cz], i)
    return best


def orient(seg, a, b):
    if dist(seg[0], a) + dist(seg[-1], b) <= dist(seg[-1], a) + dist(seg[0], b):
        return [list(p) for p in seg]
    return [list(p) for p in reversed(seg)]


def catmull_rom(pts, samples_per_seg=24):
    if len(pts) < 2:
        return [list(p) for p in pts]
    if len(pts) == 2:
        return resample(pts, STEP)
    p0 = [pts[0][0] - (pts[1][0] - pts[0][0]), pts[0][1] - (pts[1][1] - pts[0][1])]
    pn = [
        pts[-1][0] + (pts[-1][0] - pts[-2][0]),
        pts[-1][1] + (pts[-1][1] - pts[-2][1]),
    ]
    P = [p0] + [list(p) for p in pts] + [pn]
    out = []

    def tj(ti, pi, pj, alpha=0.5):
        d = dist(pi, pj)
        return ti + (d ** alpha if d > 1e-9 else 1e-6)

    def lerp(pa, pb, ta, tb, tt):
        if abs(tb - ta) < 1e-12:
            return list(pa)
        u = (tt - ta) / (tb - ta)
        return [pa[0] + (pb[0] - pa[0]) * u, pa[1] + (pb[1] - pa[1]) * u]

    for i in range(1, len(P) - 2):
        p1, p2, p3, p4 = P[i - 1], P[i], P[i + 1], P[i + 2]
        t0 = 0.0
        t1 = tj(t0, p1, p2)
        t2 = tj(t1, p2, p3)
        t3 = tj(t2, p3, p4)
        for s in range(samples_per_seg):
            t = t1 + (t2 - t1) * (s / samples_per_seg)
            a1 = lerp(p1, p2, t0, t1, t)
            a2 = lerp(p2, p3, t1, t2, t)
            a3 = lerp(p3, p4, t2, t3, t)
            b1 = lerp(a1, a2, t0, t2, t)
            b2 = lerp(a2, a3, t1, t3, t)
            c = lerp(b1, b2, t1, t2, t)
            if not out or dist(out[-1], c) > 0.35:
                out.append(c)
    out[0] = list(pts[0])
    out.append(list(pts[-1]))
    return out


def resample(pts, step=STEP):
    if len(pts) < 2:
        return [list(p) for p in pts]
    st = stations(pts)
    total = st[-1]
    if total < step:
        return [list(pts[0]), list(pts[-1])]
    out = [list(pts[0])]
    target = step
    i = 0
    while target < total - 1e-6:
        while i < len(st) - 1 and st[i + 1] < target:
            i += 1
        t = (target - st[i]) / max(1e-9, st[i + 1] - st[i])
        a, b = pts[i], pts[i + 1]
        out.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
        target += step
    if dist(out[-1], pts[-1]) > 0.35:
        out.append(list(pts[-1]))
    else:
        out[-1] = list(pts[-1])
    return out


def light_smooth(pts, passes=12, keep=0.72):
    """Very light Laplacian — preserves drawn shape, rounds only micro-kinks."""
    pts = [list(p) for p in pts]
    n = len(pts)
    if n < 3:
        return pts
    for _ in range(passes):
        nxt = [list(p) for p in pts]
        for i in range(1, n - 1):
            ax = (pts[i - 1][0] + pts[i][0] + pts[i + 1][0]) / 3.0
            az = (pts[i - 1][1] + pts[i][1] + pts[i + 1][1]) / 3.0
            nxt[i][0] = pts[i][0] * keep + ax * (1 - keep)
            nxt[i][1] = pts[i][1] * keep + az * (1 - keep)
        pts = nxt
    return pts


def blend_ends_to_anchors(pts, a0, a1, blend_m=180.0):
    """Ease first/last stretch onto exact anchors without rewriting the middle."""
    pts = [list(p) for p in pts]
    pts[0] = list(a0)
    pts[-1] = list(a1)
    st = stations(pts)
    total = st[-1]
    for i, p in enumerate(pts):
        # start blend
        if st[i] <= blend_m:
            t = st[i] / max(blend_m, 1e-6)
            s = t * t * (3 - 2 * t)
            # at t=0 fully a0; leave toward original
            # actually pts[i] already near path; pull toward chord from a0 along path
            pass
        # simpler: only overwrite ends and lerp first N / last N samples
    n = max(4, int(blend_m / STEP))
    n = min(n, len(pts) // 4)
    for k in range(n):
        t = (k + 1) / (n + 1)
        s = t * t * (3 - 2 * t)
        # start: mix anchor→path (point k already on path; pull toward a0 when s small)
        # Want: index 0 = a0, then gradually original
        o = pts[k]
        pts[k] = [a0[0] * (1 - s) + o[0] * s, a0[1] * (1 - s) + o[1] * s]
        j = len(pts) - 1 - k
        o2 = pts[j]
        pts[j] = [a1[0] * (1 - s) + o2[0] * s, a1[1] * (1 - s) + o2[1] * s]
    pts[0] = list(a0)
    pts[-1] = list(a1)
    return pts


def faithful_connector(ctrl, anchor0, anchor1):
    """Owner polyline → Catmull-Rom densify → light smooth → snap ends."""
    seg = orient(ctrl, anchor0, anchor1)
    # Keep owner points as the curve skeleton (don't replace with Bezier)
    dens = catmull_rom(seg, samples_per_seg=28)
    dens = resample(dens, STEP)
    dens = light_smooth(dens, passes=10, keep=0.78)
    dens = resample(dens, STEP)
    dens = blend_ends_to_anchors(dens, anchor0, anchor1, blend_m=200.0)
    dens = resample(dens, STEP)
    dens[0] = list(anchor0)
    dens[-1] = list(anchor1)
    return dens


def smooth_west_i01(ctrl, r_hint_passes=40):
    """West coastal: still follow owner points; slightly more smooth (interstate)."""
    dens = catmull_rom(ctrl, 28)
    dens = resample(dens, STEP)
    dens = light_smooth(dens, passes=r_hint_passes, keep=0.55)
    return resample(dens, STEP)


def blend_replace(core, lo, hi, new_mid, blend_n=10):
    mid = [list(p) for p in new_mid]
    if blend_n > 0 and len(mid) > blend_n * 2 + 2:
        for k in range(blend_n):
            t = (k + 1) / (blend_n + 1)
            s = t * t * (3 - 2 * t)
            o = core[min(lo + k, hi)]
            mid[k] = [o[0] * (1 - s) + mid[k][0] * s, o[1] * (1 - s) + mid[k][1] * s]
            j = len(mid) - 1 - k
            o2 = core[max(hi - k, lo)]
            mid[j] = [o2[0] * (1 - s) + mid[j][0] * s, o2[1] * (1 - s) + mid[j][1] * s]
    return core[:lo] + mid + core[hi + 1 :]


def rotate_closed(pts, start_idx):
    body = pts[:-1] if dist(pts[0], pts[-1]) < 0.05 else list(pts)
    start_idx %= len(body)
    body = body[start_idx:] + body[:start_idx]
    return [list(p) for p in body] + [list(body[0])]


def translate_ring(ring, dx, dz):
    return [[p[0] + dx, p[1] + dz] for p in ring]


def worst_turns(pts, closed=False, top=5):
    body = pts[:-1] if closed and dist(pts[0], pts[-1]) < 0.05 else pts
    st = stations(body)
    rows = []
    for i in range(1, len(body) - 1):
        ax, az = body[i][0] - body[i - 1][0], body[i][1] - body[i - 1][1]
        bx, bz = body[i + 1][0] - body[i][0], body[i + 1][1] - body[i][1]
        la, lb = math.hypot(ax, az), math.hypot(bx, bz)
        if la < 1e-6 or lb < 1e-6:
            continue
        cos = max(-1.0, min(1.0, (ax * bx + az * bz) / (la * lb)))
        ang = math.degrees(math.acos(cos))
        rows.append((ang, i, st[i], body[i]))
    rows.sort(reverse=True)
    return rows[:top]


def simplify_for_web(pts, closed=False, max_pts=70):
    body = pts[:-1] if closed and dist(pts[0], pts[-1]) < 0.05 else pts
    if len(body) <= max_pts:
        out = [[round(p[0], 1), round(p[1], 1)] for p in body]
        return out + [out[0]] if closed else out
    stride = max(1, len(body) // max_pts)
    out = [body[0]]
    for i in range(stride, len(body) - 1, stride):
        out.append(body[i])
    out.append(body[-1])
    out = [[round(p[0], 1), round(p[1], 1)] for p in out]
    return out + [out[0]] if closed else out


def path_follows_controls(path, ctrl, max_dev=450.0):
    """Every owner control should lie near the built path."""
    st = stations(path)
    bad = []
    for i, c in enumerate(ctrl):
        d, _, _, _ = project(path, st, c)
        if d > max_dev:
            bad.append((i, d, c))
    return bad


def write_pack(i01, h01, j01, j02, b01, old_j01, old_j02, old_b01, i_st, h_st, geom):
    feats = {f["properties"]["id"]: f for f in geom["features"]}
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
    (DESIGN / "Live_City_Unity_XZ.json").write_text(json.dumps(geom, indent=2), encoding="utf-8")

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
        return [
            f"{rid},{n:03d},{p[0]:.3f},{p[1]:.3f},,,{note}"
            for n, (p, note) in enumerate(rows, 1)
        ]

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
            out.append(f"J01,{j01[0]:.3f},{j01[1]:.3f},,,north H-I owner path")
        elif pid == "J02":
            out.append(f"J02,{j02[0]:.3f},{j02[1]:.3f},,,south H-I owner path")
        elif pid == "B01":
            out.append(f"B01,{b01[0]:.3f},{b01[1]:.3f},,,I01 river crossing")
        else:
            out.append(row)
    key_path.write_text("\n".join(out) + "\n", encoding="utf-8")

    text = READER.read_text(encoding="utf-8")
    text = re.sub(
        r"public const double LengthI01M = [0-9.]+;",
        f"public const double LengthI01M = {i_st[-1]:.3f};",
        text,
    )
    text = re.sub(
        r"public const double LengthH01M = [0-9.]+;",
        f"public const double LengthH01M = {h_st[-1]:.3f};",
        text,
    )
    READER.write_text(text, encoding="utf-8")


def main():
    geom = json.loads(ORIG.read_text(encoding="utf-8"))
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

    # --- I01 west (owner path, moderate smooth) ---
    west_s = smooth_west_i01(west)
    i0 = nearest_idx(icore, west_s[0])
    i1 = nearest_idx(icore, west_s[-1])
    if i0 > i1:
        i0, i1 = i1, i0
        west_s = list(reversed(west_s))
    west_s = orient(west_s, icore[i0], icore[i1])
    west_s[0], west_s[-1] = list(icore[i0]), list(icore[i1])
    west_s = blend_ends_to_anchors(west_s, icore[i0], icore[i1], 220)
    west_s = resample(west_s, STEP)
    west_s[0], west_s[-1] = list(icore[i0]), list(icore[i1])
    print(f"I01 west {i0}..{i1} ({len(west_s)} verts)")
    icore = blend_replace(icore, i0, i1, west_s, blend_n=10)

    # --- H01: owner N/S paths + original mountain spine ---
    # H-side anchors = proposal ends near old H corridor
    hn = nearest_idx(h01_old, north[0])
    hs = nearest_idx(h01_old, south[0])
    if hn > hs:
        raise SystemExit(f"bad cuts hn={hn} hs={hs}")
    spine = [list(p) for p in h01_old[hn : hs + 1]]
    print(f"H01 spine [{hn}..{hs}] keep {len(spine)} original verts")

    # I-side: project owner I-ends onto I01
    north_i = north[-1]
    south_i = south[-1]
    j01 = list(icore[nearest_idx(icore, north_i)])
    j02 = list(icore[nearest_idx(icore, south_i)])

    north_seg = faithful_connector(north, j01, spine[0])
    south_seg = faithful_connector(south, spine[-1], j02)

    bad_n = path_follows_controls(north_seg, orient(north, j01, spine[0]), max_dev=500)
    bad_s = path_follows_controls(south_seg, orient(south, spine[-1], j02), max_dev=500)
    print(f"north fidelity misses: {len(bad_n)}  south misses: {len(bad_s)}")
    for i, d, c in bad_n[:5]:
        print(f"  N ctrl[{i}] {d:.0f}m off @ {c[0]:.0f},{c[1]:.0f}")
    for i, d, c in bad_s[:5]:
        print(f"  S ctrl[{i}] {d:.0f}m off @ {c[0]:.0f},{c[1]:.0f}")

    h01 = north_seg[:-1] + spine + south_seg[1:]
    h01[0], h01[-1] = list(j01), list(j02)
    # tiny join soften only at spine contact (does not rewrite owner mid)
    def soften_at(pts, idx, half=8):
        lo = max(1, idx - half)
        hi = min(len(pts) - 2, idx + half)
        chunk = light_smooth(pts[lo : hi + 1], passes=20, keep=0.6)
        return pts[:lo] + chunk + pts[hi + 1 :]

    h01 = soften_at(h01, len(north_seg) - 1, 10)
    h01 = soften_at(h01, len(h01) - len(south_seg), 10)
    h01 = resample(h01, STEP)
    h01[0], h01[-1] = list(j01), list(j02)

    i01 = rotate_closed(icore + [list(icore[0])], nearest_idx(icore, j01))
    i01[0], i01[-1] = list(j01), list(j01)
    # pin J02 onto I01 vertex
    j2i = nearest_idx(i01[:-1], j02)
    i01[j2i] = list(j02)
    j02 = list(i01[j2i])
    h01[-1] = list(j02)

    i_st, h_st = stations(i01), stations(h01)
    bd, bs, b_on, _ = project(i01, i_st, old_b01)
    b01 = b_on if bd >= 0.9 else list(old_b01)
    if bd >= 0.9:
        print(f"B01 snapped {bd:.2f}m")
    bd, bs, _, _ = project(i01, i_st, b01)

    print("sample north_seg (owner path):")
    for p in north_seg[:: max(1, len(north_seg) // 8)]:
        print(f"  {p[0]:.0f},{p[1]:.0f}")
    print("sample south_seg:")
    for p in south_seg[:: max(1, len(south_seg) // 6)]:
        print(f"  {p[0]:.0f},{p[1]:.0f}")

    print("I01 worst", [round(t[0], 1) for t in worst_turns(i01, True)])
    print("H01 worst", [round(t[0], 1) for t in worst_turns(h01, False)])
    print("J01", j01, "J02", j02, "B01 d", round(bd, 3))
    print("len I01", round(i_st[-1], 3), "H01", round(h_st[-1], 3))

    write_pack(i01, h01, j01, j02, b01, old_j01, old_j02, old_b01, i_st, h_st, geom)

    pack = json.loads(WEB_MAP.read_text(encoding="utf-8"))
    pack["layers"]["roads"]["I01"] = {
        "id": "I01",
        "line": simplify_for_web(i01, True, 80),
        "source": "owner_v1_faithful",
    }
    pack["layers"]["roads"]["H01"] = {
        "id": "H01",
        "line": simplify_for_web(h01, False, 80),
        "source": "owner_v1_faithful",
    }
    pack["rev"] = "w1-HI-owner-v1-faithful-2026-12-13"
    WEB_MAP.write_text(json.dumps(pack, separators=(",", ":")), encoding="utf-8")
    (DESIGN / "owner_v1_road_faithful.json").write_text(
        json.dumps(
            {
                "note": "N/S follow owner control points (Catmull-Rom), not Bezier rewrite",
                "i01_length_m": round(i_st[-1], 3),
                "h01_length_m": round(h_st[-1], 3),
                "j01": j01,
                "j02": j02,
                "north_fidelity_misses": bad_n,
                "south_fidelity_misses": bad_s,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print("done")


if __name__ == "__main__":
    main()
