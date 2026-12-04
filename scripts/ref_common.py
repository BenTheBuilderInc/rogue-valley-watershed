"""Shared helpers for the ref_*.py reference datasets (new files only; uses common.py read-only)."""
import json, datetime
from common import DATA, get, load_json

TODAY = datetime.date.today()
PULLED = f"{TODAY.month} {TODAY.day} {TODAY.year % 100}"   # M D YY


def rogue_flowlines():
    """NHDPlus V2 flowlines that drain to the Rogue River mouth (same terminal path).
    All 8 page watersheds lie inside this set."""
    fl = load_json("flowlines_171003.geojson")["features"]
    props = [f["properties"] for f in fl]
    outs = [p for p in props if p.get("terminalfl") == 1 and p.get("gnis_name") == "Rogue River"]
    tp = outs[0]["terminalpa"]
    return [p for p in props if p.get("terminalpa") == tp]


def rogue_comids():
    return sorted({int(p["comid"]) for p in rogue_flowlines()})


def save_ref(name, obj):
    p = DATA / name
    p.write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"  wrote {p.name} {p.stat().st_size/1024:.1f} KB", flush=True)
    return p


def chunks(seq, n):
    for i in range(0, len(seq), n):
        yield seq[i:i + n]
