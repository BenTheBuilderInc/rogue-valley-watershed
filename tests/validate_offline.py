"""Re-runs the model part of validate_travel.py without the live USGS pulls, from the measurements it cached in
data/validation.json (speed_rows and travel events), and compares with the numbers it stored.
    python -I validate_offline.py <scratch root>     (root has scripts/, build/ and data/)"""
import sys, json, pathlib, datetime as dt
root = pathlib.Path(sys.argv[1]); sys.path.insert(0, str(root / "scripts"))
import validate_travel as vt
V = json.loads((vt.DATA / "validation.json").read_text(encoding="utf-8"))
gi = {G["id"]: k for k, G in enumerate(vt.D["gauges"])}
rows = V["speed_rows"]; dmax = 0; rec = []
for r in rows:
    k = gi[r["id"]]; m = int(r["date"][5:7]); model = round(vt.model_v(vt.D["gauges"][k]["seg"], k, r["q"], m), 3)
    dmax = max(dmax, abs(model - r["model"])); rec.append(model / r["meas"])
sp = vt.stats(rec); cal = json.loads((vt.DATA / "calibration.json").read_text())
print("speed rows", len(rows), "recomputed with the calibrated rule:", sp, "| calibration.json says", cal["C"][str(cal["chosen"]["C"])]["speeds"], "| stored rows (pre-calibration, exponent 0.34):", V["speed"]["all"], "| max |recomputed - stored| =", dmax)
ev = V["travel"]["events"]; emax = 0; n = 0
for e in ev:
    Gu, Gd = vt.D["gauges"][gi[e["up"]]], vt.D["gauges"][gi[e["dn"]]]
    mt = vt.reach_time(Gu["seg"], Gd["seg"], e["q_dn"], dt.datetime.fromisoformat(e["peak"]).month, gi[e["dn"]])
    if mt is None: continue
    n += 1; emax = max(emax, abs(round(mt, 1) - e["model_h"]))
tr = vt.stats([e["model_h"] / e["lag_h"] for e in ev])
print("travel events", len(ev), "recomputed", n, "stats", tr, "stored", V["travel"]["all"], "| max |recomputed - stored| h =", emax)
json.dump({"speed": sp, "speed_stored": V["speed"]["all"], "speed_max_diff": dmax, "travel": tr, "travel_stored": V["travel"]["all"], "travel_max_diff_h": emax, "n_rows": len(rows), "n_events": len(ev)},
          open(root / "validate_offline.json", "w"), indent=1)
