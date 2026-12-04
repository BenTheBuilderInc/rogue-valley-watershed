"""Check the page's speed and travel-time model against measurements.
1. Speed: USGS field measurements at each gauge (mean channel velocity, ft/s, from the expanded measurement file) against
   the page's speed for the same segment and the measured discharge:  v = v_EROM(month) x (Q / Q_EROM_gauge(month))^0.34.
2. Travel time between gauges: lag of storm peaks from an upstream gauge to the next one downstream (USGS 15-minute data,
   water years 2016 to 2025), against the page's travel time for the same reach at the downstream flow at the time.
   A flood wave travels faster than the water itself (kinematic wave celerity is about 1.3 to 1.7 times the mean
   velocity in natural channels), so the page's water travel time should be somewhat longer than the peak lag.
Writes data/validation.json and prints a summary.   python validate_travel.py"""
import json, math, statistics, datetime as dt
from common import get, ROOT, DATA, save_json

BUILD = ROOT / "build"
D = json.loads((BUILD / "data_rogue.json").read_text(encoding="utf-8"))
S = D["segs"]

def model_v(seg, gauge, q, month):
    G = D["gauges"][gauge]
    base = G["q"][month]
    r = min(max(q / base, 0.03), 30) if base > 0 and q > 0 else 1
    v0 = D["v"][seg][month] or D["v"][seg][0] or 0.5
    cal = json.loads((DATA / "calibration.json").read_text()) if (DATA / "calibration.json").exists() else None
    b = cal["chosen"]["b_high"] if cal and r > 1 else 0.34      # same rule as the pages (calibrate.py)
    return min(max(v0 * r ** b, 0.1), 9)

def rdb(txt):
    rows = [l for l in txt.splitlines() if l and not l.startswith("#")]
    if len(rows) < 3: return []
    hd = rows[0].split("\t")
    return [dict(zip(hd, l.split("\t"))) for l in rows[2:]]

def speeds():
    out = []
    for k, G in enumerate(D["gauges"]):
        if G["seg"] < 0: continue
        rows, url = [], f"https://api.waterdata.usgs.gov/ogcapi/v0/collections/channel-measurements/items?monitoring_location_id=USGS-{G['id']}&limit=2000&f=json"
        while url:        # USGS Water Data API (the old NWIS measurements page now redirects)
            j = json.loads(get(url)); rows += [f["properties"] for f in j.get("features", [])]
            url = next((l["href"] for l in j.get("links", []) if l.get("rel") == "next"), None)
        n = 0
        for r in rows:
            try:
                v, q = float(r.get("channel_velocity") or 0), float(r.get("channel_flow") or 0)
                d = dt.date.fromisoformat(r["time"][:10])
            except Exception: continue
            if v <= 0 or q <= 0 or d.year < 2000: continue
            m = model_v(G["seg"], k, q, d.month)
            out.append({"id": G["id"], "date": d.isoformat(), "q": q, "meas": v, "model": round(m, 3)}); n += 1
        print(f"  {G['id']} {G['name']}: {n} measurements with velocity since 2000", flush=True)
    return out

def series(site, y0=2015, y1=2025):
    """hourly mean discharge {hour: cfs} from USGS 15-minute data, Oct y0 to Sep y1"""
    h = {}
    for y in range(y0, y1):
        from common import ogc, PT    # v2.4: USGS Water Data API continuous values, UTC, turned into Pacific clock time as the old service gave
        for p in ogc("continuous", monitoring_location_id=f"USGS-{site}", parameter_code="00060", time=f"{y}-10-01T08:00:00Z/{y + 1}-10-01T08:00:00Z"):
            try: t = dt.datetime.fromisoformat(p["time"]).astimezone(PT); q = float(p["value"])
            except Exception: continue
            key = t.replace(minute=0, tzinfo=None)
            h.setdefault(key, []).append(q)
    return {k: sum(v) / len(v) for k, v in h.items()}

def peaks(s, min_ratio=2.5, sep_h=72):
    ts = sorted(s); vals = [s[t] for t in ts]
    med = statistics.median(vals)
    out = []
    for i in range(6, len(ts) - 6):
        v = vals[i]
        if v < med * min_ratio or v != max(vals[i - 6:i + 7]): continue
        if out and (ts[i] - out[-1][0]).total_seconds() < sep_h * 3600:
            if v > out[-1][1]: out[-1] = (ts[i], v)
            continue
        out.append((ts[i], v))
    return out

def reach_time(seg_up, seg_dn, q_dn, month, gdn):
    t, i, guard = 0.0, seg_up, 0
    while i >= 0 and i != seg_dn and guard < 5000:
        guard += 1
        if S["lake"][i] < 0: t += S["len"][i] * 1000 / (model_v(i, S["g"][i], q_dn, month) * 0.3048)
        i = S["dn"][i]
    return t / 3600 if i == seg_dn else None

PAIRS = [("14354200", "14357500"), ("14337600", "14339000"), ("14339000", "14359000"), ("14359000", "14361500"), ("14361500", "14372300")]

def lags():
    gi = {G["id"]: k for k, G in enumerate(D["gauges"])}
    res = []
    cache = {}
    for up, dn in PAIRS:
        if up not in gi or dn not in gi: print(f"  skip {up}->{dn}: gauge not on page"); continue
        for s_ in (up, dn):
            if s_ not in cache: cache[s_] = series(s_); print(f"  {s_}: {len(cache[s_])} hours", flush=True)
        su, sd = cache[up], cache[dn]
        Gu, Gd = D["gauges"][gi[up]], D["gauges"][gi[dn]]
        for t, v in peaks(su):
            win = [(t + dt.timedelta(hours=h), sd.get(t + dt.timedelta(hours=h))) for h in range(0, 97)]
            win = [(a, b) for a, b in win if b is not None]
            if len(win) < 60: continue
            tp, qp = max(win, key=lambda x: x[1])
            lag = (tp - t).total_seconds() / 3600
            if lag <= 0 or lag >= 95: continue            # no clear downstream peak in the window
            mt = reach_time(Gu["seg"], Gd["seg"], qp, t.month, gi[dn])
            if mt: res.append({"up": up, "dn": dn, "peak": t.isoformat(), "q_dn": round(qp), "lag_h": round(lag, 1), "model_h": round(mt, 1)})
    return res

def stats(xs):
    if not xs: return {}
    lr = [math.log(x) for x in xs]
    return {"n": len(xs), "median_ratio": round(math.exp(statistics.median(lr)), 2),
            "within_1_5": round(100 * sum(1 for x in xs if 1 / 1.5 <= x <= 1.5) / len(xs)),
            "within_2": round(100 * sum(1 for x in xs if 0.5 <= x <= 2) / len(xs)),
            "p10": round(sorted(xs)[len(xs) // 10], 2), "p90": round(sorted(xs)[len(xs) * 9 // 10], 2)}

if __name__ == "__main__":
    sp = speeds()
    ratios = [s["model"] / s["meas"] for s in sp]
    by = {}
    for s in sp: by.setdefault(s["id"], []).append(s["model"] / s["meas"])
    print("SPEED model/measured, all:", stats(ratios))
    lg = lags()
    lr = [x["model_h"] / x["lag_h"] for x in lg]
    byp = {}
    for x in lg: byp.setdefault(f"{x['up']}->{x['dn']}", []).append(x["model_h"] / x["lag_h"])
    print("TRAVEL model time / observed peak lag, all:", stats(lr))
    for k, v in byp.items(): print("  ", k, stats(v), "median lag h", statistics.median([x["lag_h"] for x in lg if f"{x['up']}->{x['dn']}" == k]))
    save_json("validation.json", {"made": dt.date.today().isoformat(), "speed": {"all": stats(ratios), "by_gauge": {k: stats(v) for k, v in by.items()}, "n_rows": len(sp)},
                                  "travel": {"all": stats(lr), "by_pair": {k: stats(v) for k, v in byp.items()},
                                             "events": lg}, "speed_rows": sp})
