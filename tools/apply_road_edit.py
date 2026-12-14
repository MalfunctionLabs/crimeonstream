#!/usr/bin/env python3
"""Apply an owner road fit to the public world-map pack and count down the lock.

  python apply_road_edit.py --proposal COS_road_I01_....json --owner
  python apply_road_edit.py --proposal path.json --owner --lock   # force lock now
  python apply_road_edit.py --status

Owner edits: each --owner apply on I01/H01 decrements owner_edits_left.
When it hits 0, that highway locks (players can still propose local roads).
"""
from __future__ import annotations

import argparse
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
MAP = HERE.parent / "map" / "world-map.json"
META = HERE.parent / "map" / "world-map.meta.json"
DENVER = timezone(timedelta(hours=-7), name="America/Denver")

DEFAULT_POLICY = {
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


def load_pack():
    pack = json.loads(MAP.read_text(encoding="utf-8"))
    pack.setdefault("roads_policy", json.loads(json.dumps(DEFAULT_POLICY)))
    for k, v in DEFAULT_POLICY.items():
        pack["roads_policy"].setdefault(k, json.loads(json.dumps(v)))
    pack.setdefault("road_proposals", [])
    pack.setdefault("layers", {}).setdefault("roads", {})
    return pack


def save_pack(pack, rev=None):
    now = datetime.now(DENVER)
    pack["updated"] = now.isoformat(timespec="seconds")
    if rev:
        pack["rev"] = rev
    else:
        pack["rev"] = now.strftime("roads-%Y%m%d-%H%M")
    MAP.write_text(json.dumps(pack, separators=(",", ":")), encoding="utf-8")
    META.write_text(
        json.dumps(
            {
                "schema": 1,
                "rev": pack["rev"],
                "updated": pack["updated"],
                "url": "/map/world-map.json",
            }
        ),
        encoding="utf-8",
    )
    print("wrote", MAP.name, "rev", pack["rev"])


def status(pack):
    pol = pack.get("roads_policy", {})
    for key in ("I01", "H01", "local"):
        p = pol.get(key, {})
        print(
            f"{key}: locked={p.get('locked')} edits_left={p.get('owner_edits_left')} label={p.get('label')}"
        )


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--proposal", type=Path, help="COS_road_*.json from the map")
    ap.add_argument("--owner", action="store_true", help="Count as an owner fit pass")
    ap.add_argument("--lock", action="store_true", help="Force-lock this target after apply")
    ap.add_argument("--as-proposal", action="store_true", help="Only queue under road_proposals (no geometry replace)")
    ap.add_argument("--status", action="store_true")
    ap.add_argument("--init-policy", action="store_true", help="Write default roads_policy if missing")
    ap.add_argument("--rev", default=None)
    args = ap.parse_args()

    pack = load_pack()
    if args.init_policy:
        pack["roads_policy"] = json.loads(json.dumps(DEFAULT_POLICY))
        save_pack(pack, args.rev)
        status(pack)
        return
    if args.status or not args.proposal:
        status(pack)
        if not args.proposal:
            return

    raw = args.proposal.read_text(encoding="utf-8")
    prop, _ = json.JSONDecoder().raw_decode(raw.lstrip())
    target = prop.get("target")
    line = prop.get("line")
    if target not in ("I01", "H01", "local"):
        raise SystemExit("proposal target must be I01, H01, or local")
    if not isinstance(line, list) or len(line) < 2:
        raise SystemExit("proposal needs a line with at least 2 points")

    pol = pack["roads_policy"].setdefault(target, json.loads(json.dumps(DEFAULT_POLICY.get(target, {}))))
    if target != "local" and pol.get("locked") and args.owner:
        raise SystemExit(f"{target} is already locked — refuse owner overwrite")

    if args.as_proposal or target == "local":
        pack["road_proposals"].append(
            {
                "id": prop.get("id") or f"{target}-{datetime.now(DENVER).strftime('%Y%m%d%H%M%S')}",
                "target": target,
                "line": line,
                "length_m": prop.get("length_m"),
                "source": args.proposal.name,
            }
        )
        print("queued proposal", target, "points", len(line))
    else:
        pack["layers"]["roads"][target] = {
            "id": target,
            "line": [[float(p[0]), float(p[1])] for p in line],
            "source": args.proposal.name,
            "applied": datetime.now(DENVER).isoformat(timespec="seconds"),
        }
        print("applied geometry", target, "points", len(line))

    if args.owner and target in ("I01", "H01"):
        left = int(pol.get("owner_edits_left", 0))
        left = max(0, left - 1)
        pol["owner_edits_left"] = left
        if args.lock or (pol.get("lock_when_exhausted", True) and left <= 0):
            pol["locked"] = True
            print(f"{target} LOCKED (edits_left={left})")
        else:
            print(f"{target} owner_edits_left -> {left}")

    if args.lock and target in ("I01", "H01"):
        pol["locked"] = True
        pol["owner_edits_left"] = 0

    save_pack(pack, args.rev)
    status(pack)


if __name__ == "__main__":
    main()
