#!/usr/bin/env python3
"""Apply owner H/I fits with highway-grade smoothing (no sharp splice kinks).

Restores from world/design/v1/_orig_xz.json (git HEAD snapshot), then:
  west  -> smoothed I01 coastal splice (R≈400)
  N/S   -> Bezier H↔I connectors into original H01 spine (R≈150)
Rewrites design CSVs, Length constants, website road lines.

  python apply_owner_roads_smooth.py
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
I01_RMIN = 400.0
H01_RMIN = 150.0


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


def tangent_at(pts, i, forward=True):
    n = len(pts)
    if forward:
        a, b = pts[max(0, i)], pts[min(n - 1, i + max(1, min(3, n - 1 - i)))]
    else:
        a, b = pts[max(0, i - max(1, min(3, i)))], pts[min(n - 1, i)]
    dx, dz = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dz) or 1.0
    return [dx / L, dz / L]


def catmull_rom(pts, samples_per_seg=16):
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
            if not out or dist(out[-1], c) > 0.4:
                out.append(c)
    out.append(list(pts[-1]))
    out[0] = list(pts[0])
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
    if dist(out[-1], pts[-1]) > 0.4:
        out.append(list(pts[-1]))
    else:
        out[-1] = list(pts[-1])
    return out


def laplacian_smooth(pts, passes=40, pin_ends=True, keep=0.4):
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
        if not pin_ends:
            nxt[0] = [
                (pts[0][0] + pts[1][0]) * 0.5,
                (pts[0][1] + pts[1][1]) * 0.5,
            ]
            nxt[-1] = [
                (pts[-1][0] + pts[-2][0]) * 0.5,
                (pts[-1][1] + pts[-2][1]) * 0.5,
            ]
        pts = nxt
    return pts


def limit_curvature(pts, r_min, step=STEP, passes=12):
    max_turn = math.degrees(step / max(r_min, 1.0)) * 1.1
    pts = [list(p) for p in pts]
    for _ in range(passes):
        changed = False
        for i in range(1, len(pts) - 1):
            a, b, c = pts[i - 1], pts[i], pts[i + 1]
            ax, az = b[0] - a[0], b[1] - a[1]
            bx, bz = c[0] - b[0], c[1] - b[1]
            la, lb = math.hypot(ax, az), math.hypot(bx, bz)
            if la < 1e-6 or lb < 1e-6:
                continue
            cos = max(-1.0, min(1.0, (ax * bx + az * bz) / (la * lb)))
            ang = math.degrees(math.acos(cos))
            if ang <= max_turn:
                continue
            mid = [(a[0] + c[0]) * 0.5, (a[1] + c[1]) * 0.5]
            t = min(0.65, (ang - max_turn) / max(ang, 1.0))
            pts[i][0] = b[0] + (mid[0] - b[0]) * t
            pts[i][1] = b[1] + (mid[1] - b[1]) * t
            changed = True
        pts = resample(pts, step)
        if not changed:
            break
    return pts


def smooth_proposal(ctrl, r_min, passes=80):
    cr = catmull_rom(ctrl, 20)
    dense = resample(cr, STEP * 0.5)
    sm = laplacian_smooth(dense, passes=passes, pin_ends=True, keep=0.35)
    sm = limit_curvature(sm, r_min, STEP * 0.5, passes=20)
    return resample(sm, STEP)


def orient(seg, a, b):
    if dist(seg[0], a) + dist(seg[-1], b) <= dist(seg[-1], a) + dist(seg[0], b):
        return [list(p) for p in seg]
    return [list(p) for p in reversed(seg)]


def bezier_connector(p0, t0, p3, t3, handle_scale=0.5, step=STEP):
    chord = dist(p0, p3)
    L = max(chord * handle_scale, r_handle(chord))
    p1 = [p0[0] + t0[0] * L, p0[1] + t0[1] * L]
    p2 = [p3[0] - t3[0] * L, p3[1] - t3[1] * L]
    n = max(12, int(chord / step) + 4)
    out = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        x = (
            u**3 * p0[0]
            + 3 * u * u * t * p1[0]
            + 3 * u * t * t * p2[0]
            + t**3 * p3[0]
        )
        z = (
            u**3 * p0[1]
            + 3 * u * u * t * p1[1]
            + 3 * u * t * t * p2[1]
            + t**3 * p3[1]
        )
        out.append([x, z])
    return resample(out, step)


def r_handle(chord):
    return max(120.0, min(900.0, chord * 0.35))


def blend_replace(core, lo, hi, new_mid, blend_n=12):
    mid = [list(p) for p in new_mid]
    if blend_n > 0 and len(mid) > blend_n * 2 + 2:
        for k in range(blend_n):
            t = (k + 1) / (blend_n + 1)
            s = t * t * (3 - 2 * t)
            o = core[min(lo + k, hi)]
            mid[k][0] = o[0] * (1 - s) + mid[k][0] * s
            mid[k][1] = o[1] * (1 - s) + mid[k][1] * s
            j = len(mid) - 1 - k
            o2 = core[max(hi - k, lo)]
            mid[j][0] = o2[0] * (1 - s) + mid[j][0] * s
            mid[j][1] = o2[1] * (1 - s) + mid[j][1] * s
    return core[:lo] + mid + core[hi + 1 :]


def rotate_closed(pts, start_idx):
    body = pts[:-1] if dist(pts[0], pts[-1]) < 0.05 else list(pts)
    start_idx %= len(body)
    body = body[start_idx:] + body[:start_idx]
    return [list(p) for p in body] + [list(body[0])]


def translate_ring(ring, dx, dz):
    return [[p[0] + dx, p[1] + dz] for p in ring]


def worst_turns(pts, closed=False, top=8):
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


def mix_paths(a, b, wa=0.75):
    n = max(len(a), len(b), 24)
    aa = resample(a, stations(a)[-1] / (n - 1))
    bb = resample(b, stations(b)[-1] / (n - 1))
    m = min(len(aa), len(bb))
    out = [
        [aa[i][0] * wa + bb[i][0] * (1 - wa), aa[i][1] * wa + bb[i][1] * (1 - wa)]
        for i in range(m)
    ]
    out[0] = list(a[0])
    out[-1] = list(a[-1])
    return resample(out, STEP)


def smooth_join_window(pts, idx, half=40, r_min=H01_RMIN):
    lo = max(1, idx - half)
    hi = min(len(pts) - 2, idx + half)
    head, chunk, tail = pts[:lo], pts[lo : hi + 1], pts[hi + 1 :]
    if len(chunk) < 4:
        return pts
    chunk = laplacian_smooth(chunk, passes=50, pin_ends=True, keep=0.3)
    chunk = limit_curvature(chunk, r_min, STEP, passes=15)
    chunk = resample(chunk, STEP)
    # keep continuity: pin chunk ends to neighbors
    chunk[0] = list(head[-1]) if head else chunk[0]
    if tail:
        chunk[-1] = list(tail[0])
    return head[:-1] + chunk + tail if head else chunk + tail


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
            out.append(f"J01,{j01[0]:.3f},{j01[1]:.3f},,,north H-I smoothed owner v1")
        elif pid == "J02":
            out.append(f"J02,{j02[0]:.3f},{j02[1]:.3f},,,south H-I smoothed owner v1")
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
    if not ORIG.exists():
        raise SystemExit("missing _orig_xz.json — restore from git first")
    geom = json.loads(ORIG.read_text(encoding="utf-8"))
    # work on a deep copy written as live file base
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

    # --- I01 west coastal ---
    west_s = smooth_proposal(west, I01_RMIN, passes=100)
    i0 = nearest_idx(icore, west_s[0])
    i1 = nearest_idx(icore, west_s[-1])
    if i0 > i1:
        i0, i1 = i1, i0
        west_s = list(reversed(west_s))
    west_s = orient(west_s, icore[i0], icore[i1])
    west_s[0], west_s[-1] = list(icore[i0]), list(icore[i1])
    west_s = laplacian_smooth(west_s, 40, True, 0.4)
    west_s = limit_curvature(west_s, I01_RMIN, STEP, 20)
    west_s = resample(west_s, STEP)
    west_s[0], west_s[-1] = list(icore[i0]), list(icore[i1])
    print(f"I01 west splice {i0}..{i1} -> {len(west_s)}")
    icore = blend_replace(icore, i0, i1, west_s, blend_n=14)
    # Ensure B01 still sits on I01 (west shouldn't touch it; belt-and-suspenders)
    i_tmp = icore + [icore[0]]
    bd0, _, _, _ = project(i_tmp, stations(i_tmp), old_b01)
    print(f"B01 after west splice d={bd0:.3f}m")

    # --- H01 spine + connectors ---
    hn = nearest_idx(h01_old, north[0])
    hs = nearest_idx(h01_old, south[0])
    if hn > hs:
        raise SystemExit(f"bad H cuts {hn}>{hs}")
    # inset a few verts so connector meets a clean tangent
    hn = min(hn + 2, hs - 10)
    hs = max(hs - 2, hn + 10)
    spine = [list(p) for p in h01_old[hn : hs + 1]]
    print(f"H01 spine [{hn}..{hs}] ({len(spine)} pts)")

    north_i = north[-1]
    south_i = south[-1]
    j01 = list(icore[nearest_idx(icore, north_i)])
    j02 = list(icore[nearest_idx(icore, south_i)])

    j01_i = nearest_idx(icore, j01)
    j02_i = nearest_idx(icore, j02)
    ti_fwd = tangent_at(icore, j01_i, True)
    ti_back = [-ti_fwd[0], -ti_fwd[1]]
    n_aim = north[len(north) // 2]
    ti_n = (
        ti_fwd
        if (n_aim[0] - j01[0]) * ti_fwd[0] + (n_aim[1] - j01[1]) * ti_fwd[1]
        >= (n_aim[0] - j01[0]) * ti_back[0] + (n_aim[1] - j01[1]) * ti_back[1]
        else ti_back
    )
    s_aim = south[len(south) // 2]
    tj2_fwd = tangent_at(icore, j02_i, True)
    tj2_back = [-tj2_fwd[0], -tj2_fwd[1]]
    ti_s = (
        tj2_fwd
        if (s_aim[0] - j02[0]) * tj2_fwd[0] + (s_aim[1] - j02[1]) * tj2_fwd[1]
        >= (s_aim[0] - j02[0]) * tj2_back[0] + (s_aim[1] - j02[1]) * tj2_back[1]
        else tj2_back
    )

    th_n = tangent_at(spine, 0, True)
    th_s = tangent_at(spine, len(spine) - 1, True)

    north_bez = bezier_connector(j01, ti_n, spine[0], th_n, handle_scale=0.55)
    south_bez = bezier_connector(spine[-1], th_s, j02, ti_s, handle_scale=0.55)
    north_hint = smooth_proposal(orient(north, j01, spine[0]), H01_RMIN, 60)
    south_hint = smooth_proposal(orient(south, spine[-1], j02), H01_RMIN, 60)
    north_seg = mix_paths(north_bez, north_hint, 0.78)
    south_seg = mix_paths(south_bez, south_hint, 0.78)
    north_seg = limit_curvature(
        laplacian_smooth(north_seg, 50, True, 0.35), H01_RMIN, STEP, 20
    )
    south_seg = limit_curvature(
        laplacian_smooth(south_seg, 50, True, 0.35), H01_RMIN, STEP, 20
    )
    north_seg[0], north_seg[-1] = list(j01), list(spine[0])
    south_seg[0], south_seg[-1] = list(spine[-1]), list(j02)

    h01 = north_seg[:-1] + spine + south_seg[1:]
    h01[0], h01[-1] = list(j01), list(j02)
    # Soften join windows into original spine
    h01 = smooth_join_window(h01, len(north_seg) - 1, half=50, r_min=H01_RMIN)
    h01 = smooth_join_window(h01, len(h01) - len(south_seg), half=50, r_min=H01_RMIN)
    h01 = resample(h01, STEP)
    h01[0], h01[-1] = list(j01), list(j02)
    # Final full-route curvature pass (original spine already gentle; fixes residual)
    h01 = limit_curvature(h01, H01_RMIN, STEP, passes=8)
    h01[0], h01[-1] = list(j01), list(j02)

    i01 = rotate_closed(icore + [list(icore[0])], nearest_idx(icore, j01))
    i01[0], i01[-1] = list(j01), list(j01)
    # Light I01 pass on whole loop (original was already ≤3°; west region benefits)
    i01 = limit_curvature(i01, I01_RMIN, STEP, passes=6)
    i01 = rotate_closed(i01, nearest_idx(i01[:-1], j01))
    i01[0], i01[-1] = list(j01), list(j01)

    i_st, h_st = stations(i01), stations(h01)
    bd, bs, b_on, _ = project(i01, i_st, old_b01)
    print(f"B01 d={bd:.3f}m station={bs:.1f}")
    b01 = list(old_b01)
    if bd >= 0.9:
        print("snap B01 onto I01")
        b01 = b_on
        bd, bs, _, _ = project(i01, i_st, b01)

    print("I01 worst turns:")
    for ang, i, st, p in worst_turns(i01, True):
        print(f"  {ang:6.1f}° i={i} s={st:.0f}")
    print("H01 worst turns:")
    for ang, i, st, p in worst_turns(h01, False):
        print(f"  {ang:6.1f}° i={i} s={st:.0f} ({p[0]:.0f},{p[1]:.0f})")

    write_pack(i01, h01, j01, j02, b01, old_j01, old_j02, old_b01, i_st, h_st, geom)
    print("I01", len(i01), round(i_st[-1], 3), "H01", len(h01), round(h_st[-1], 3))

    pack = json.loads(WEB_MAP.read_text(encoding="utf-8"))
    pack["layers"]["roads"]["I01"] = {
        "id": "I01",
        "line": simplify_for_web(i01, True, 70),
        "source": "owner_v1_smoothed",
    }
    pack["layers"]["roads"]["H01"] = {
        "id": "H01",
        "line": simplify_for_web(h01, False, 60),
        "source": "owner_v1_smoothed",
    }
    pack["rev"] = "w1-HI-owner-v1-smooth-2026-12-13"
    WEB_MAP.write_text(json.dumps(pack, separators=(",", ":")), encoding="utf-8")
    (DESIGN / "owner_v1_road_smooth.json").write_text(
        json.dumps(
            {
                "i01_length_m": round(i_st[-1], 3),
                "h01_length_m": round(h_st[-1], 3),
                "j01": j01,
                "j02": j02,
                "b01": b01,
                "b01_dist_m": round(bd, 3),
                "i01_max_turn_deg": round(worst_turns(i01, True)[0][0], 2),
                "h01_max_turn_deg": round(worst_turns(h01, False)[0][0], 2),
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print("done")


if __name__ == "__main__":
    main()
