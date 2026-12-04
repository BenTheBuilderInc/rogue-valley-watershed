"""Calibrate how speed grows with flow, using the storm-peak timing and the USGS speed measurements in data/validation.json.
The page sets  v = v_EROM(month) x r^b,  r = gauge flow now / EROM flow at the gauge (held 0.03 to 30), v held 0.1 to 9 ft/s.
b was 0.34 (a textbook hydraulic-geometry exponent). Here b is fitted so that, over the 368 storms, the median of
  model travel time / observed peak lag = C,
where C is how much faster a flood wave moves than the water (kinematic wave celerity / mean velocity). C is 1.3 to 1.7
in natural channels; 1.5 is used, and 1.3 and 1.7 are reported as the range. Speeds at normal flow (r = 1) do not change.
The fitted b is then checked against the 3,377 speed measurements, which were not used in the fit.
python calibrate.py"""
import json, math, statistics, datetime as dt
from common import ROOT, DATA, save_json

D = json.loads((ROOT / "build" / "data_rogue.json").read_text(encoding="utf-8")); S = D["segs"]
V = json.loads((DATA / "validation.json").read_text(encoding="utf-8"))
gi = {G["id"]: k for k, G in enumerate(D["gauges"])}

def v_of(seg, gauge, q, month, b):
    base = D["gauges"][gauge]["q"][month]; r = min(max(q / base, 0.03), 30) if base > 0 and q > 0 else 1
    v0 = D["v"][seg][month] or D["v"][seg][0] or 0.5
    return min(max(v0 * r ** (0.34 if r <= 1 else b), 0.1), 9)      # 0.34 kept at and below normal flow; b fitted above it

def reach_h(up, dn, q, month, b):
    i, s_dn, t, guard = D["gauges"][gi[up]]["seg"], D["gauges"][gi[dn]]["seg"], 0.0, 0
    while i >= 0 and i != s_dn and guard < 5000:
        guard += 1
        if S["lake"][i] < 0: t += S["len"][i] * 1000 / (v_of(i, S["g"][i], q, month, b) * 0.3048)
        i = S["dn"][i]
    return t / 3600

EV = [e for e in V["travel"]["events"] if e["lag_h"] >= 2]          # lags under 2 h are mostly tributary peaks, not the same wave
def med_ratio(b):
    return statistics.median(reach_h(e["up"], e["dn"], e["q_dn"], int(e["peak"][5:7]), b) / e["lag_h"] for e in EV)

def fit(C):
    lo, hi = 0.2, 2.5                       # ratio falls as b rises: bisection
    for _ in range(40):
        mid = (lo + hi) / 2
        if med_ratio(mid) > C: lo = mid
        else: hi = mid
    return round((lo + hi) / 2, 3)

def speed_stats(b):
    xs = []
    for r in V["speed_rows"]:
        k = gi.get(r["id"]);
        if k is None or D["gauges"][k]["seg"] < 0: continue
        m = int(r["date"][5:7]); xs.append(v_of(D["gauges"][k]["seg"], k, r["q"], m, b) / r["meas"])
    lr = sorted(math.log(x) for x in xs)
    hi = [v_of(D["gauges"][gi[r["id"]]]["seg"], gi[r["id"]], r["q"], int(r["date"][5:7]), b) / r["meas"] for r in V["speed_rows"]
          if r["id"] in gi and D["gauges"][gi[r["id"]]]["seg"] >= 0 and r["q"] > 3 * statistics.median(x["q"] for x in V["speed_rows"] if x["id"] == r["id"])]
    return {"n": len(xs), "median": round(math.exp(lr[len(lr) // 2]), 2), "within_2": round(100 * sum(1 for x in xs if 0.5 <= x <= 2) / len(xs)),
            "within_1_5": round(100 * sum(1 for x in xs if 1 / 1.5 <= x <= 1.5) / len(xs)), "high_flow_median": round(statistics.median(hi), 2)}

if __name__ == "__main__":
    print("storms used:", len(EV))
    print("b = 0.34 (old): storm ratio", round(med_ratio(0.34), 2), "| speeds", speed_stats(0.34))
    res = {"made": dt.date.today().isoformat(), "old_b": 0.34, "C": {}}
    for C in (1.3, 1.5, 1.7):
        b = fit(C); res["C"][str(C)] = {"b": b, "storm_ratio": round(med_ratio(b), 2), "speeds": speed_stats(b)}
        print(f"C = {C}: b = {b}, storm ratio {res['C'][str(C)]['storm_ratio']}, speeds {res['C'][str(C)]['speeds']}")
    # per reach with the chosen b
    b = res["C"]["1.5"]["b"]; per = {}
    for e in EV: per.setdefault(f"{e['up']}->{e['dn']}", []).append(reach_h(e["up"], e["dn"], e["q_dn"], int(e["peak"][5:7]), b) / e["lag_h"])
    res["per_reach_b"] = {k: {"n": len(v), "median_ratio": round(statistics.median(v), 2)} for k, v in per.items()}
    print("per reach with b =", b, res["per_reach_b"])
    res["chosen"] = {"b_low": 0.34, "b_high": b, "C": 1.5}
    # travel-time ranges: true time / model time = model speed / measured speed, so the 10th and 90th percentiles of that
    # ratio at each gauge give an 80% range for times on the streams scaled by that gauge (gauges with under 30 measurements use all gauges)
    allr, rg = [], {}
    for gid, k in gi.items():
        seg = D["gauges"][k]["seg"]
        if seg < 0: continue
        xs = sorted(v_of(seg, k, r["q"], int(r["date"][5:7]), b) / r["meas"] for r in V["speed_rows"] if r["id"] == gid)
        allr += xs
        if len(xs) >= 30: rg[gid] = [round(xs[len(xs) // 10], 2), round(xs[len(xs) * 9 // 10], 2), len(xs)]
    allr.sort(); res["ranges"] = {"all": [round(allr[len(allr) // 10], 2), round(allr[len(allr) * 9 // 10], 2), len(allr)], "gauges": rg}
    print("80% ranges, all gauges:", res["ranges"]["all"], "| e.g.", list(rg.items())[:4])
    save_json("calibration.json", res)
