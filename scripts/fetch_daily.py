"""Daily mean flow (USGS dv, 00060) for every gauge in gauges.json, water years 1991-2025.
Used by the flow check (flow_test.py, water years 2011-2025) and the recent monthly normals (normals.py, water years 1991-2020).
python fetch_daily.py   ->  data/daily_flow.json  {gauge id: {"YYYY-MM-DD": cfs}}"""
import json
from common import DATA, load_json, ogc, usgs_id

ids = [g["id"] for g in load_json("gauges.json")]
out = {}
for sid in ids:                                    # one site per request: 35 years of all sites at once times out
    for p in ogc("daily", monitoring_location_id=f"USGS-{sid}", parameter_code="00060", statistic_id="00003", time="1990-10-01/2025-09-30"):
        try: x = float(p["value"])
        except (TypeError, ValueError): continue
        if x >= 0: out.setdefault(usgs_id(p), {})[p["time"][:10]] = x
    print(sid, len(out.get(sid, {})), "days", flush=True)
(DATA / "daily_flow.json").write_text(json.dumps(out))
