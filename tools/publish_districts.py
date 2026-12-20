"""Copy the map feed's run-time districts (streets + buildings) to media/livemap/districts.json for the site.

    python -I tools/publish_districts.py [--feed live.json] [--push]
--push commits and pushes only when the districts changed.
"""
import argparse, json, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "media" / "livemap" / "districts.json"


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--feed", default=r"Z:\Crime on Stream\world\map-feed\live.json")
    a.add_argument("--push", action="store_true")
    o = a.parse_args()
    feed = json.loads(Path(o.feed).read_text(encoding="utf-8-sig"))
    districts = [{
        "id": d["id"], "name": d.get("name", ""),
        "streets": [{"name": s.get("name", ""), "width": s.get("width", 12), "points": s["points"]}
                    for s in d.get("streets", [])],
        "buildings": [{k: b[k] for k in ("id", "kind", "floors", "x", "z", "yaw", "w", "d")}
                      for b in d.get("buildings", [])],
    } for d in feed["layers"].get("districts", [])]
    if not districts:
        raise SystemExit("feed has no districts; nothing written")
    text = json.dumps({"districts": districts}, separators=(",", ":"), ensure_ascii=False)
    changed = not OUT.exists() or OUT.read_text(encoding="utf-8") != text
    OUT.write_text(text, encoding="utf-8")
    print(("written" if changed else "unchanged"),
          ", ".join(f"{d['name']}: {len(d['streets'])} streets, {len(d['buildings'])} buildings" for d in districts))
    if changed and o.push:
        git = ["git", "-C", str(ROOT), "-c", "user.name=Team 1 Branding Lead Dev", "-c", "user.email=branding-lead@team1.local"]
        rel = "media/livemap/districts.json"
        subprocess.run(git + ["add", rel], check=True)
        subprocess.run(git + ["commit", "-m", "map: districts update", "--", rel], check=True)
        subprocess.run(git + ["pull", "--rebase", "--autostash"], check=True)
        subprocess.run(git + ["push"], check=True)


if __name__ == "__main__":
    main()
