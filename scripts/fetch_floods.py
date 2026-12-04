"""Flood records and flood frequency for each gauge on the pages, from USGS annual peak flow files.
Frequency: log-Pearson Type III fitted by moments to log10 annual peaks with the station skew (Wilson-Hilferty
frequency factors). This is a simple station fit, not the official USGS Bulletin 17C estimate, which also uses regional
skew and historic information. Where USGS codes peaks as dam-regulated (code 6), only the regulated years are fitted,
so the numbers describe today's river.
Writes data/floods.json.   python fetch_floods.py"""
import json, math, statistics
from common import get, ROOT, save_json

BUILD = ROOT / "build"
T_LIST = [2, 5, 10, 25, 50, 100]

def z_of_p(p):        # standard normal quantile (Acklam's rational approximation)
    a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00]
    b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01]
    c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00]
    d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00]
    q = p - 0.5
    if abs(q) <= 0.425:
        r = q * q
        return q * (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    r = math.sqrt(-2 * math.log(p if q < 0 else 1 - p))
    x = (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1)
    return x if q < 0 else -x

def lp3(peaks):
    y = [math.log10(q) for q in peaks if q > 0]
    n = len(y); m = statistics.mean(y); s = statistics.stdev(y)
    g = n * sum((v - m) ** 3 for v in y) / ((n - 1) * (n - 2) * s ** 3)
    out = {}
    for T in T_LIST:
        z = z_of_p(1 - 1 / T)
        k = z if abs(g) < 1e-6 else (2 / g) * ((1 + g * z / 6 - g * g / 36) ** 3 - 1)
        out[str(T)] = round(10 ** (m + k * s), -1 if 10 ** (m + k * s) > 1000 else 0)
    return out, round(g, 2)

def boot_ci(peaks, B=2000, seed=1):
    """90% confidence interval (5th and 95th percentiles) for each flood size, by parametric bootstrap: B samples of the
    same length drawn from the fitted log-Pearson III, each refitted the same way (v2.3). Sampling error only; the
    official Bulletin 17C interval comes from EMA with regional skew and can differ."""
    import numpy as np
    rng = np.random.default_rng(seed)
    y = np.log10([q for q in peaks if q > 0]); n = len(y); m = y.mean(); s = y.std(ddof=1)
    g = n * ((y - m) ** 3).sum() / ((n - 1) * (n - 2) * s ** 3)
    if abs(g) < 1e-3: sims = rng.normal(m, s, (B, n))
    else:
        a = 4 / g ** 2
        sims = m + s * np.sign(g) * (rng.gamma(a, 1.0, (B, n)) - a) / np.sqrt(a)
    qs = {str(T): [] for T in T_LIST}
    for row in sims:
        for T, v in lp3(10 ** row)[0].items(): qs[T].append(v)
    rnd = lambda v: float(round(v, -1 if v > 1000 else 0))
    return {T: [rnd(np.percentile(v, 5)), rnd(np.percentile(v, 95))] for T, v in qs.items()}

if __name__ == "__main__":
    ids = {}
    for pth in sorted(BUILD.glob("data_*.json")):          # every page, so a new watershed's gauges are included
        for G in json.loads(pth.read_text(encoding="utf-8"))["gauges"]: ids[G["id"]] = G["name"]
    res = {}
    for sid, nm in sorted(ids.items()):
        # v2.4: USGS Water Data API peaks; its qualifiers map onto the old peak codes: REGULATED = 6, HISTORIC = 7
        from common import ogc, load_json, DATA
        import datetime as dt
        CODE = {"REGULATED": "6", "HISTORIC": "7"}
        # historic peaks (old code 7) saved from the legacy peak files 12 3 26: the new API does not label all of them
        HIST = set(load_json("peaks_historic.json")["peaks"].get(sid, [])) if (DATA / "peaks_historic.json").exists() else set()
        pk = []
        for r in sorted(ogc("peaks", monitoring_location_id=f"USGS-{sid}", parameter_code="00060"), key=lambda r: r["time"]):
            try: q = float(r["value"])
            except (TypeError, ValueError): continue
            d = r["time"][:10]
            if r.get("time_of_day"):     # a peak with a time is stamped in UTC: its Pacific date can be a day earlier
                from common import PT
                d = dt.datetime.fromisoformat(f"{d}T{r['time_of_day']}").astimezone(PT).date().isoformat()
            if "MONTHUNKNOWN" in (r.get("qualifier") or []): d = d[:4]      # the new API fills an unknown month and day with Jan 1
            cd = "".join(CODE.get(x, "") for x in (r.get("qualifier") or [])) + ("7" if d in HIST else "")
            pk.append({"date": d, "q": q, "cd": cd})
        if not pk: continue
        reg = [p for p in pk if "6" in p["cd"]]
        first_reg = min((p["date"] for p in reg), default=None)
        fit_set = [p for p in pk if first_reg and p["date"] >= first_reg] if reg else pk
        fit_set = [p for p in fit_set if "7" not in p["cd"]]      # code 7 = historic peak outside the systematic record
        top = sorted(pk, key=lambda p: -p["q"])[:3]
        d = {"name": nm, "n": len(pk), "years": [pk[0]["date"][:4], pk[-1]["date"][:4]], "top": [{"date": p["date"], "q": p["q"]} for p in top],
             "regulatedFrom": first_reg[:4] if first_reg else None}
        if len(fit_set) >= 15:
            d["T"], d["skew"] = lp3([p["q"] for p in fit_set]); d["nFit"] = len(fit_set)
            d["ci90"] = boot_ci([p["q"] for p in fit_set])
        res[sid] = d
        print(f"  {sid} {nm}: {len(pk)} peaks {d['years']}, record {top[0]['q']:.0f} cfs {top[0]['date']}" +
              (f", Q100 {d['T']['100']:.0f} (fit n={d['nFit']}, skew {d['skew']}{', regulated from ' + d['regulatedFrom'] if first_reg else ''})" if "T" in d else ", too short to fit"), flush=True)
    save_json("floods.json", res)
