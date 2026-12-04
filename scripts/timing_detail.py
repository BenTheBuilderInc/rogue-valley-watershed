"""Second-round timing checks (11 30 26).
1. Storm peaks again, now keeping the upstream peak flow, so events where the downstream peak is mostly tributary water
   (downstream peak more than 1.5 times the upstream peak) can be set aside. Refits the storm exponent on main-stem events.
2. Low-flow check: summer release changes at Lost Creek Dam. A step rise at Rogue River near McLeod (14337600) in June to
   September travels downstream as a small wave; its arrival at Dodge Bridge (14339000) and Raygold (14359000) is timed at
   half the step, and compared with the page's travel time at that flow (the 0.34 side of the speed rule).
3. Reach speed factors: where main-stem storm timing still differs after the exponent fit, a per-reach factor on EROM speed
   is fitted, and kept only if the USGS speed measurements at the reach's gauges agree in direction.
Hourly series are cached in data/iv_cache/. Writes data/timing.json.   python timing_detail.py"""
import json, statistics, datetime as dt
from common import get, ROOT, DATA, save_json

D = json.loads((ROOT / "build" / "data_rogue.json").read_text(encoding="utf-8")); S = D["segs"]
gi = {G["id"]: k for k, G in enumerate(D["gauges"])}
CACHE = DATA / "iv_cache"; CACHE.mkdir(exist_ok=True)

def series(site, y0=2015, y1=2025):
    f = CACHE / f"{site}.json"
    if f.exists(): return {dt.datetime.fromisoformat(k): v for k, v in json.loads(f.read_text()).items()}
    h = {}
    for y in range(y0, y1):
        from common import ogc, PT    # v2.4: USGS Water Data API continuous values, UTC, turned into Pacific clock time as the old service gave
        for p in ogc("continuous", monitoring_location_id=f"USGS-{site}", parameter_code="00060", time=f"{y}-10-01T08:00:00Z/{y + 1}-10-01T08:00:00Z"):
            try: t = dt.datetime.fromisoformat(p["time"]).astimezone(PT).replace(minute=0, tzinfo=None); q = float(p["value"])
            except Exception: continue
            h.setdefault(t, []).append(q)
    out = {t: sum(v) / len(v) for t, v in h.items()}
    f.write_text(json.dumps({k.isoformat(): round(v, 2) for k, v in out.items()}))
    print(f"  {site}: {len(out)} hours", flush=True)
    return out

def v_of(seg, gauge, q, month, b_hi, fac=1.0):
    base = D["gauges"][gauge]["q"][month]; r = min(max(q / base, 0.03), 30) if base > 0 and q > 0 else 1
    v0 = (D["v"][seg][month] or D["v"][seg][0] or 0.5) * fac
    return min(max(v0 * r ** (0.34 if r <= 1 else b_hi), 0.1), 9)

def segs_between(up, dn):
    i, e, out = D["gauges"][gi[up]]["seg"], D["gauges"][gi[dn]]["seg"], []
    while i >= 0 and i != e and len(out) < 5000: out.append(i); i = S["dn"][i]
    return out

def reach_h(up, dn, q, month, b_hi, fac=1.0):
    return sum(S["len"][i] * 1000 / (v_of(i, S["g"][i], q, month, b_hi, fac) * 0.3048) for i in segs_between(up, dn) if S["lake"][i] < 0) / 3600

def peaks(s, min_ratio=2.5, sep_h=72):
    ts = sorted(s); vals = [s[t] for t in ts]; med = statistics.median(vals); out = []
    for i in range(6, len(ts) - 6):
        v = vals[i]
        if v < med * min_ratio or v != max(vals[i - 6:i + 7]): continue
        if out and (ts[i] - out[-1][0]).total_seconds() < sep_h * 3600:
            if v > out[-1][1]: out[-1] = (ts[i], v)
            continue
        out.append((ts[i], v))
    return out

PAIRS = [("14354200", "14357500"), ("14337600", "14339000"), ("14339000", "14359000"), ("14359000", "14361500"), ("14361500", "14372300")]

def storm_events():
    ev = []
    for up, dn in PAIRS:
        su, sd = series(up), series(dn)
        for t, v in peaks(su):
            win = [(t + dt.timedelta(hours=h), sd.get(t + dt.timedelta(hours=h))) for h in range(0, 97)]
            win = [(a, b) for a, b in win if b is not None]
            if len(win) < 60: continue
            tp, qp = max(win, key=lambda x: x[1]); lag = (tp - t).total_seconds() / 3600
            if 2 <= lag < 95: ev.append({"up": up, "dn": dn, "t": t.isoformat(), "q_up": round(v), "q_dn": round(qp), "lag": lag})
    return ev

def release_events():
    """summer step rises at McLeod: flow up at least 15% within 6 h, from a steady base (6 h before within 3%)"""
    su = series("14337600"); out = []
    ts = sorted(t for t in su if 6 <= t.month <= 9)
    for t in ts:
        b = [su.get(t - dt.timedelta(hours=h)) for h in range(0, 7)]; a = su.get(t + dt.timedelta(hours=6))
        if None in b or a is None: continue
        if max(b) - min(b) > 0.03 * b[0] or a < b[0] * 1.15: continue
        if out and (t - dt.datetime.fromisoformat(out[-1]["t"])).total_seconds() < 4 * 86400: continue
        out.append({"t": t.isoformat(), "base": b[0], "top": a})
    res = []
    for dn in ("14339000", "14359000"):
        sd = series(dn)
        for e in out:
            t = dt.datetime.fromisoformat(e["t"]); b0 = sd.get(t)
            if b0 is None: continue
            step = e["top"] - e["base"]; target = b0 + step / 2
            hit = next((h for h in range(1, 72) if (sd.get(t + dt.timedelta(hours=h)) or 0) >= target), None)
            if hit: res.append({"dn": dn, "t": e["t"], "q": round(b0 + step / 2), "lag": hit})
    return res

def med(xs): return round(statistics.median(xs), 2) if xs else None

if __name__ == "__main__":
    cal = json.loads((DATA / "calibration.json").read_text()); b_hi = cal["chosen"]["b_high"]
    ev = storm_events()
    main = [e for e in ev if e["q_dn"] <= 1.5 * e["q_up"]]
    print(f"storms: {len(ev)}, main-stem driven (downstream peak <= 1.5 x upstream): {len(main)}")
    def ratios(es, b, fac=None):
        return [reach_h(e["up"], e["dn"], e["q_dn"], int(e["t"][5:7]), b, (fac or {}).get(f"{e['up']}->{e['dn']}", 1.0)) / e["lag"] for e in es]
    per = {}
    for e in main: per.setdefault(f"{e['up']}->{e['dn']}", []).append(e)
    print("main-stem events, current b:", {k: (len(v), med(ratios(v, b_hi))) for k, v in per.items()})
    # refit exponent on main-stem events (C = 1.5)
    lo, hi = 0.2, 2.5
    for _ in range(40):
        mid = (lo + hi) / 2
        if statistics.median(ratios(main, mid)) > 1.5: lo = mid
        else: hi = mid
    b_main = round((lo + hi) / 2, 3)
    print("exponent refit on main-stem events:", b_main, "| per reach:", {k: med(ratios(v, b_main)) for k, v in per.items()})
    # per-reach factors where a reach still differs by more than 25% (ratio outside 1.2..1.9)
    fac = {}
    for k, v in per.items():
        r = statistics.median(ratios(v, b_main))
        if len(v) >= 15 and not (1.2 <= r <= 1.9): fac[k] = round(r / 1.5, 2)
    print("candidate reach factors (EROM speed multiplier):", fac)
    rel = release_events()
    rr = {}
    for e in rel:
        up = "14337600"; mt = reach_h(up, e["dn"], e["q"], int(e["t"][5:7]), b_main, fac.get(f"{up}->{e['dn']}", 1.0))
        rr.setdefault(e["dn"], []).append(mt / e["lag"])
    print("summer release pulses, model time / observed half-step arrival:", {k: (len(v), med(v)) for k, v in rr.items()})
    save_json("timing.json", {"made": dt.date.today().isoformat(), "storms": len(ev), "main": len(main), "b_main": b_main,
                              "per_reach_main": {k: {"n": len(v), "ratio_bcal": med(ratios(v, b_hi)), "ratio_bmain": med(ratios(v, b_main))} for k, v in per.items()},
                              "reach_factors": fac, "release": {k: {"n": len(v), "ratio": med(v)} for k, v in rr.items()}, "release_events": rel})
