"""Low-flow, duration and flood statistics per USGS gauge in data/gauges.json.
Two sets per gauge:
  pub  = published values from USGS StreamStats GageStats (where present), with citation and years.
  calc = computed here from USGS approved daily mean flow (NWIS dv, 00060), one method for all gauges:
         period = climatic years (Apr 1 - Mar 31) 1981-2024 if >= 10 complete years there (after Lost Creek
         1977 and Applegate 1980 dams), else all complete climatic years on record.
         7Q10 / 7Q2 = annual minimum 7-day mean, log-Pearson III (moments of log10, Wilson-Hilferty factor),
         10% and 50% non-exceedance. Q10/Q50/Q90 = flow exceeded 10/50/90 % of days. QA = mean daily flow.
Output data/ref_gauge_stats.json, all flows in cfs."""
import json, math, statistics, time, datetime, requests
from common import load_json
from ref_common import save_ref, PULLED

UA = {"User-Agent": "watershed-sim-build/1.0"}
GS = "https://streamstats.usgs.gov/gagestatsservices/stations/"
PUB = {"QA": "qa", "D10": "q10", "D50": "q50", "D90": "q90", "M7D10Y": "q7_10", "M7D2Y": "q7_2",
       "PK50AEP": "pk2yr", "PK10AEP": "pk10yr", "PK1AEP": "pk100yr"}


def req(url, params=None, js=True):
    for i in range(5):
        try:
            r = requests.get(url, params=params, headers=UA, timeout=300)
            r.raise_for_status()
            return r.json() if js else r.text
        except Exception as e:
            print("  retry", i + 1, e, flush=True); time.sleep(5 * (i + 1))
    raise RuntimeError(url)


def sig(x):
    if x is None: return None
    if x == 0: return 0
    d = 3 - int(math.floor(math.log10(abs(x)))) - 1
    v = round(x, max(d, -6))
    return int(v) if v == int(v) else v


def lp3(vals, p):
    lv = [math.log10(v) for v in vals if v > 0]
    if len(lv) < 10 or len(lv) < len(vals):     # zero flows: skip LP3 (none expected here)
        return None
    m, s = statistics.mean(lv), statistics.stdev(lv)
    n = len(lv)
    g = (n * sum((x - m) ** 3 for x in lv)) / ((n - 1) * (n - 2) * s ** 3) if s > 0 else 0
    z = statistics.NormalDist().inv_cdf(p)
    k = z if abs(g) < 1e-6 else (2 / g) * ((1 + g * z / 6 - g * g / 36) ** 3 - 1)
    return 10 ** (m + k * s)


def daily(site):
    """approved daily mean discharge, whole record (v2.4: USGS Water Data API daily collection)"""
    from common import ogc
    out = {}
    for p in ogc("daily", monitoring_location_id=f"USGS-{site}", parameter_code="00060", statistic_id="00003"):
        try: v = float(p["value"])
        except (TypeError, ValueError): continue
        if p.get("approval_status") == "Approved" and v >= 0: out[p["time"][:10]] = v
    return out


def calc(d):
    by = {}
    for ds, v in d.items():
        dt = datetime.date.fromisoformat(ds)
        cy = dt.year if dt.month >= 4 else dt.year - 1
        by.setdefault(cy, []).append((dt, v))
    full = {}
    for cy, rows in by.items():
        ndays = (datetime.date(cy + 1, 4, 1) - datetime.date(cy, 4, 1)).days
        if len(rows) == ndays:
            full[cy] = [v for _, v in sorted(rows)]
    recent = [y for y in full if 1981 <= y <= 2024]
    years = sorted(recent) if len(recent) >= 10 else sorted(full)
    if len(years) < 5:
        return None
    mins, allv = [], []
    for y in years:
        s = full[y]
        mins.append(min(sum(s[i:i + 7]) / 7 for i in range(len(s) - 6)))
        allv += s
    allv.sort()
    q = lambda e: allv[int(round((1 - e) * (len(allv) - 1)))]
    return {"years": f"{years[0]}-{years[-1] + 1}", "n_years": len(years),
            "q7_10": sig(lp3(mins, 0.10)), "q7_2": sig(lp3(mins, 0.50)),
            "q90": sig(q(0.90)), "q50": sig(q(0.50)), "q10": sig(q(0.10)),
            "qa": sig(statistics.mean(allv))}


out, cites = {}, {}
for g in load_json("gauges.json"):
    sid = g["id"]
    rec = {"name": g["name"]}
    try:
        j = req(GS + sid)
        rec["regulated"] = j.get("isRegulated")
        pub = {}
        for s in j.get("statistics", []):
            code = (s.get("regressionType") or {}).get("code")
            if code in PUB and s.get("isPreferred", True):
                c = s.get("citation") or {}
                cid = str(c.get("id"))
                cites[cid] = {"title": c.get("title"), "url": c.get("citationURL")}
                pub[PUB[code]] = [sig(s["value"]), s.get("yearsofRecord"), cid]
        rec["pub"] = pub
    except Exception as e:
        rec["pub"] = {}; print(sid, "GageStats failed", e)
    d = daily(sid)
    rec["calc"] = calc(d)
    rec["approved_days"] = len(d)
    out[sid] = rec
    print(sid, len(rec["pub"]), rec["calc"], flush=True)

meta = {
    "pulled": PULLED, "units": "cfs",
    "sources": {"pub": "https://streamstats.usgs.gov/gagestatsservices/stations/{id}",
                "calc": "https://api.waterdata.usgs.gov/ogcapi/v0/collections/daily (approved daily mean discharge, 00060)"},
    "pub_format": "[value, years of record, citation id]",
    "pub_keys": {v: k for k, v in PUB.items()},
    "calc_method": ("Climatic years Apr-Mar, 1981-2024 if >=10 complete years else full record; approved data only; "
                    "7Q10/7Q2 log-Pearson III of annual 7-day minimum means (Wilson-Hilferty); "
                    "Q90/Q50/Q10 flow exceeded 90/50/10% of days; QA mean daily flow over the same years."),
    "citations": cites,
    "gauges": len(out),
}
save_ref("ref_gauge_stats.json", {"meta": meta, "g": out})
