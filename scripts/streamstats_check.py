"""Check USGS StreamStats regression estimates against measured statistics at the unregulated gauges (v2.3).
For each gauge that ref_gauge_stats.json marks unregulated: delineate at the gauge (ss-delineate), compute basin
characteristics (ss-hydro), find the regression regions (nssservices bylocation) and estimate (nssservices). Compares
7Q10, 7Q2, median and 10% duration flows with the values worked out here from approved daily flows (calc), and the
100-year and 10-year floods with this project's station fit (floods.json). Writes data/streamstats_check.json.
python streamstats_check.py"""
import json, time, math, statistics
import requests
from common import DATA, load_json, save_json

H = {"User-Agent": "watershed-sim-build/1.0"}
SS = "https://streamstats.usgs.gov"

def estimate(lat, lon):
    d = requests.get(f"{SS}/ss-delineate/v1/delineate/sshydro/OR?lat={lat}&lon={lon}", headers=H, timeout=180).json()
    bc = requests.post(f"{SS}/ss-hydro/v1/basin-characteristics/calculate", json=d, headers=H, timeout=300).json()
    P = {x["code"]: x["value"] for x in bc}
    fc = d["bcrequest"]["wsresp"]["featurecollection"][0]
    geom = [x for x in fc if x["name"] == "globalwatershed"][0]["feature"]["features"][0]["geometry"]
    rr = [r for r in requests.post(f"{SS}/nssservices/regions/OR/regressionregions/bylocation", json=geom, headers=H, timeout=120).json() if r.get("percentWeight", 0) > 0]
    codes = ",".join(r["code"] for r in rr)
    sc = requests.get(f"{SS}/nssservices/regions/OR/scenarios?regressionregions={codes}&statisticgroups=2,4,5", headers=H, timeout=120).json()
    for s in sc:
        for reg in s["regressionRegions"]:
            rp = next((r for r in rr if r["code"] == reg["code"]), None); reg["percentWeight"] = rp["percentWeight"] if rp else 0
            for p in reg["parameters"]: p["value"] = P.get(p["code"])
    est = requests.post(f"{SS}/nssservices/regions/OR/scenarios/estimate?regressionregions={codes}", json=sc, headers=H, timeout=180).json()
    out = {"DRNAREA": P.get("DRNAREA")}
    for s in est:
        regs = [r for r in s["regressionRegions"] if r.get("results")]
        reg = next((r for r in regs if r["name"] == "Area-Averaged"), regs[0] if regs else None)
        for r in (reg or {}).get("results", []):
            se = next((e["value"] for e in r.get("errors", []) if e["code"] in ("SEp", "ASEp", "SE")), None)
            out[r["code"]] = {"v": r["value"], "se": se}
    return out

if __name__ == "__main__":
    gs = load_json("ref_gauge_stats.json")["g"]; G = {g["id"]: g for g in load_json("gauges.json")}
    fl = load_json("floods.json")
    rows = []
    for gid, s in sorted(gs.items()):
        if s.get("regulated") or not s.get("calc"): continue
        g = G[gid]; t = time.time()
        try: e = estimate(g["lat"], g["lon"])
        except Exception as ex: print("  failed", gid, ex); continue
        c = s["calc"]; f = fl.get(gid, {}).get("T", {})
        pair = lambda est, obs: [e.get(est, {}).get("v"), obs, e.get(est, {}).get("se")]
        row = {"id": gid, "name": s["name"], "da_usgs": g["da_sqmi"], "da_ss": e.get("DRNAREA"), "years": c.get("years"),
               "q7_10": pair("M7D10Y", c.get("q7_10")), "q7_2": pair("M7D2Y", c.get("q7_2")), "q50": pair("D50", c.get("q50")),
               "q10": pair("D10", c.get("q10")), "pk10": pair("PK10AEP", f.get("10")), "pk100": pair("PK1AEP", f.get("100"))}
        rows.append(row)
        print(f"  {gid} {s['name'][:40]}: DA {g['da_sqmi']} vs {e.get('DRNAREA')}; 7Q10 {row['q7_10'][:2]}; Q50 {row['q50'][:2]}; Q100 {row['pk100'][:2]} ({time.time()-t:.0f} s)", flush=True)
    summ = {}
    for k in ("q7_10", "q7_2", "q50", "q10", "pk10", "pk100"):
        r = [x[k][0] / x[k][1] for x in rows if x[k][0] and x[k][1] and x[k][1] > 0]
        if r: summ[k] = {"n": len(r), "median_ratio": round(statistics.median(r), 2), "within_2x": round(sum(1 for v in r if 0.5 <= v <= 2) / len(r) * 100)}
    save_json("streamstats_check.json", {"made": time.strftime("%Y-%m-%d"), "rows": rows, "summary": summ})
    print(json.dumps(summ, indent=1))
