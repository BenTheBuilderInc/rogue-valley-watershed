"""Leave-one-out test of how the pages estimate flow on streams away from a gauge.
Each gauge (USGS, and OWRD from v2.0) is hidden in turn and its daily flow (water years 2011-2025) is predicted from the
USGS gauges only, since only USGS can be read live by the page. OWRD gauges serve as test points and, through their
monthly normals, as fixed points for the EROM correction (normals.py).
  A  v1.8: EROM monthly flow x (live / EROM) at the next gauge downstream
  E  v1.9: gauges upstream are added in (not across storage dams); only the local inflow between gauges is scaled.
     No gauge upstream: EROM x (live / EROM) at the downstream gauge.
  F  v2.0, no gauge upstream, stream under 100 km2: EROM x exp(lb) x (live / recent normal) at the downstream gauge,
     where lb = ln(recent normal / EROM), averaged over the 4 nearest gauges on streams under 100 km2 (USGS and OWRD,
     weights 1 / (km^2 + 4), hidden gauge left out) and held within x3. Larger streams keep E.
  Tried and not kept (python flow_test.py exp): F1 all gauges; F2 gauges with no gauge upstream; F3 = F2 weighted by
     drainage-area likeness; G = F2 with the live anomaly from the 3 nearest live gauges; H50-H250 size limits with no
     cap; D100 cap x2. Uncapped H100 lowered the median most but made Star Gulch 96% -> 262%.
Typical month (normals): hide each gauge and predict its recent monthly normal: T0 EROM alone, T1 EROM re-based through
the gauges downstream and upstream (same logic as live, with normals in place of live readings), T2 = T1 with rule F.
python fetch_daily.py; python fetch_owrd.py; python normals.py; python flow_test.py  ->  data/flow_test.json"""
import json, math, statistics as st, datetime, sys
from common import DATA, load_json

fl = load_json("flowlines_171003.geojson")["features"]
TERM = next(f for f in fl if f["properties"]["gnis_name"] == "Rogue River" and f["properties"]["terminalfl"] == 1)["properties"]["terminalpa"]
segs = {f["properties"]["hydroseq"]: f["properties"] for f in fl if f["properties"]["terminalpa"] == TERM and f.get("geometry")}
P = lambda h: segs[h]
dn = {h: (P(h)["dnhydroseq"] if P(h)["dnhydroseq"] in segs else None) for h in segs}
NODES = {n["id"]: n for n in load_json("normals.json")["nodes"]}
daily = load_json("daily_flow.json"); daily.update(load_json("owrd_daily.json"))
daily = {k: {d: q for d, q in v.items() if "2010-10-01" <= d <= "2025-09-30"} for k, v in daily.items()}
LIVE = [k for k, n in NODES.items() if n["src"] == "USGS"]           # what the page can read
gseg = {k: n["seg"] for k, n in NODES.items()}
seg_live = {gseg[k]: k for k in LIVE}
DAM_LAKES = {"Lost Creek Lake", "Emigrant Lake", "Applegate Lake", "Reeder Reservoir", "Fish Lake", "Willow Lake", "Agate Lake"}
from shapely.geometry import shape
wbs = {f["properties"]["comid"]: f for f in load_json("waterbodies_171003.geojson")["features"]}
lake = {h for h in segs if P(h)["wbareacomi"] in wbs and (wbs[P(h)["wbareacomi"]]["properties"]["gnis_name"] or "").strip() in DAM_LAKES}
geo = {f["properties"]["hydroseq"]: f for f in fl if f["properties"]["hydroseq"] in segs}
for w in wbs.values():                             # Reeder: NHDPlus V2 did not link its flowlines
    if (w["properties"]["gnis_name"] or "").strip() == "Reeder Reservoir":
        poly = shape(w["geometry"]).buffer(0.0003)
        lake |= {h for h in segs if P(h)["ftype"] == "ArtificialPath" and P(h)["lengthkm"] < 1.5 and poly.intersects(shape(geo[h]["geometry"]))}
def downpath(h):
    out = []
    while h is not None: out.append(h); h = dn[h]
    return out
path = {k: downpath(h) for k, h in gseg.items()}
def is_up(a, b): return a != b and gseg[b] in path[a]
E = lambda h, m: P(h)[f"qe_{m:02d}"] or 0
def Nrm(k, m):
    x = NODES[k]["N"][m - 1]; return x if x and x > 0 else None

def next_down(h, hide):
    for x in downpath(h)[1:] if h in seg_live else downpath(h):
        if x in seg_live and seg_live[x] != hide: return seg_live[x]
    return None
def frontier(h, hide, ok):
    """live gauges upstream of segment h (not across storage dams) for which ok(g), not upstream of another such gauge"""
    ups = [g for g in LIVE if g != hide and h in path[g] and gseg[g] != h and ok(g)
           and not any(x in lake for x in path[g][:path[g].index(h)])]
    return [g for g in ups if not any(o != g and is_up(g, o) for o in ups)]
FALL = "14372300"
noUpType = {k for k in NODES if not frontier(gseg[k], k, lambda g: True)}
def km(a, b):
    A, B = NODES[a], NODES[b]
    return math.hypot((A["lon"] - B["lon"]) * 111.3 * math.cos(math.radians(42.4)), (A["lat"] - B["lat"]) * 111.3)
def lbI(hide, m, variant):
    """ln(normal / EROM) at the hidden gauge's place, from the nearest other gauges"""
    c = []
    for k, n in NODES.items():
        if k == hide or n["seg"] == gseg[hide] or n["lb"][m - 1] is None: continue
        if variant in HT:                # size-limited: only gauges on streams under the size limit
            if n["da_km2"] >= HT[variant]: continue
        elif variant != "F1" and k not in noUpType: continue
        d = km(hide, k); w = 1 / (d * d + 4)
        if variant == "F3": w *= math.exp(-abs(math.log(NODES[hide]["da_km2"] / max(n["da_km2"], 0.1))))
        c.append((d, w, n["lb"][m - 1]))
    c.sort(); c = c[:4]
    x = sum(w * x for _, w, x in c) / sum(w for _, w, _ in c) if c else 0.0
    return min(max(x, -CAP[variant]), CAP[variant]) if variant in CAP else x

LBC = {}
# size-limited variants: correct only streams under this many km2, from gauges on streams under it; C, D and F also
# hold the correction within x3 (C100, F) or x2 (D100). F (= C100) is the v2.0 method.
HT = {"H50": 50, "H75": 75, "H100": 100, "H150": 150, "H250": 250, "C100": 100, "D100": 100, "F": 100}
CAP = {"C100": math.log(3), "D100": math.log(2), "F": math.log(3)}
def predict(hide, day, m, method):
    s = gseg[hide]; Es = E(s, m)
    have = lambda g: day in daily.get(g, {})
    D = next_down(s, hide)
    if D is None or not have(D): D = FALL if FALL != hide and have(FALL) else None
    if D is None: return None
    rD = daily[D][day] / max(E(gseg[D], m), 1e-6)
    if method == "A":
        return Es * min(max(rD, 0.03), 30)
    U = frontier(s, hide, have)
    if not U:
        if method == "E" or (method in HT and NODES[hide]["da_km2"] >= HT[method]): return Es * min(max(rD, 0.03), 30)
        v = "F2" if method == "G" else method
        key = (hide, m, v)
        if key not in LBC: LBC[key] = lbI(hide, m, v)
        if method == "G":                          # anomaly from the 3 nearest live gauges with no gauge upstream
            c = sorted((km(hide, k), k) for k in LIVE if k != hide and k in noUpType and have(k) and Nrm(k, m) and daily[k][day] > 0)[:3]
            if not c: return None
            la = sum(math.log(daily[k][day] / Nrm(k, m)) / (d * d + 4) for d, k in c) / sum(1 / (d * d + 4) for d, _ in c)
            return Es * math.exp(LBC[key]) * min(max(math.exp(la), 0.03), 30)
        aD = daily[D][day] / (Nrm(D, m) or max(E(gseg[D], m), 1e-6))
        return Es * math.exp(LBC[key]) * min(max(aD, 0.03), 30)
    UD = frontier(gseg[D], hide, have)
    incE = E(gseg[D], m) - sum(E(gseg[g], m) for g in UD)
    incO = daily[D][day] - sum(daily[g][day] for g in UD)
    r = incO / incE if incE > 0.05 * E(gseg[D], m) and incO > 0 else rD
    r = min(max(r, 0.03), 30)
    base = sum(daily[g][day] for g in U)
    return max(base + r * max(Es - sum(E(gseg[g], m) for g in U), 0), 0.01 * Es)

def predict_normal(hide, m, method):
    """typical month: the hidden gauge's recent normal, from EROM and the other gauges' normals"""
    s = gseg[hide]; Es = E(s, m)
    if method == "T0": return Es
    have = lambda g: Nrm(g, m) is not None
    D = next_down(s, hide)
    if D is None or not have(D): D = FALL if FALL != hide and have(FALL) else None
    U = frontier(s, hide, have)
    if not U:
        if method == "T2" and NODES[hide]["da_km2"] < HT["F"]: return Es * math.exp(lbI(hide, m, "F"))
        return Es * Nrm(D, m) / E(gseg[D], m) if D else Es
    if D is None: return None
    UD = frontier(gseg[D], hide, have)
    incE = E(gseg[D], m) - sum(E(gseg[g], m) for g in UD); incO = Nrm(D, m) - sum(Nrm(g, m) for g in UD)
    r = incO / incE if incE > 0.05 * E(gseg[D], m) and incO > 0 else Nrm(D, m) / E(gseg[D], m)
    return max(sum(Nrm(g, m) for g in U) + min(max(r, 0.03), 30) * max(Es - sum(E(gseg[g], m) for g in U), 0), 0.01 * Es)

if "log" in sys.argv:
    # v2.4: rolling accuracy record. The last 7 days of USGS daily means, each USGS gauge hidden in turn and estimated
    # from the others with the page's method (F, v2.0 on), appended to data/accuracy_log.csv (one row per gauge and day,
    # rows already logged are skipped). Run weekly by rebuild_all.ps1.  python flow_test.py log
    import csv
    from common import ogc, usgs_id
    end = datetime.date.today() - datetime.timedelta(days=1); start = end - datetime.timedelta(days=6)
    daily = {k: {} for k in NODES}
    for p in ogc("daily", monitoring_location_id=[f"USGS-{k}" for k in LIVE], parameter_code="00060", statistic_id="00003", time=f"{start}/{end}"):
        try: daily[usgs_id(p)][p["time"][:10]] = float(p["value"])
        except (TypeError, ValueError, KeyError): pass
    logf = DATA / "accuracy_log.csv"; seen = set()
    if logf.exists():
        with open(logf, newline="") as f: seen = {(r["date"], r["gauge"]) for r in csv.DictReader(f)}
    new = []
    for gid in LIVE:
        for day, obs in sorted(daily.get(gid, {}).items()):
            if obs <= 0 or (day, gid) in seen: continue
            p = predict(gid, day, int(day[5:7]), "F")
            if p: new.append({"date": day, "gauge": gid, "name": NODES[gid]["name"], "class": "noUp" if gid in noUpType else "between",
                              "observed_cfs": obs, "estimated_cfs": round(p, 2), "ratio": round(p / obs, 3), "logged": str(datetime.date.today())})
    with open(logf, "a", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["date", "gauge", "name", "class", "observed_cfs", "estimated_cfs", "ratio", "logged"])
        if not seen: w.writeheader()
        w.writerows(new)
    if new:
        e = sorted(abs(math.log(r["ratio"])) for r in new)
        print(f"accuracy log: {len(new)} new rows, {start} to {end}; median error {math.exp(st.median(e)) - 1:.0%}")
    else: print("accuracy log: nothing new")
    sys.exit(0)

EXP = "exp" in sys.argv
METHODS = ["E", "F1", "F2", "F3", "G", "H50", "H75", "H100", "H150", "H250", "C100", "D100", "F"] if EXP else ["A", "E", "F"]
res = {}
for gid, n in NODES.items():
    if len(daily.get(gid, {})) < 365: continue
    row = {"name": n["name"], "src": n["src"], "down": next_down(gseg[gid], gid)}
    recent = sorted(daily[gid])[-30:]
    row["cls"] = "between" if any(frontier(gseg[gid], gid, lambda g, d=d: d in daily.get(g, {})) for d in recent) else "noUp"
    if EXP and row["cls"] != "noUp": continue
    for meth in METHODS:
        err = []
        for day, obs in daily[gid].items():
            if obs <= 0: continue
            p = predict(gid, day, int(day[5:7]), meth)
            if p: err.append(math.log(p / obs))
        if not err: continue
        a = sorted(abs(e) for e in err)
        row[meth] = {"n": len(err), "bias": round(math.exp(st.median(err)), 2),
                     "medErr": round(math.exp(st.median(a)) - 1, 3), "p80Err": round(math.exp(a[int(.8 * len(a))]) - 1, 3),
                     "within25": round(sum(x < math.log(1.25) for x in a) / len(a), 3)}
    for tm in ([] if EXP else ("T0", "T1", "T2")):
        e = [abs(math.log(p / Nrm(gid, m))) for m in range(1, 13) if Nrm(gid, m) and (p := predict_normal(gid, m, tm))]
        if e: row[tm] = round(math.exp(st.median(e)) - 1, 3)
    res[gid] = row
    print(n["src"], gid, n["name"][:30].ljust(30), row["cls"].ljust(7), *[(m, row.get(m, {}).get("medErr")) for m in METHODS],
          "T", row.get("T0"), row.get("T1"), row.get("T2"), flush=True)

def summary(keys, meths):
    out = {"n": len(keys)}
    for m in meths:
        ks = [k for k in keys if m in res[k]]
        if ks: out[m] = {"medErr": round(st.median(res[k][m]["medErr"] for k in ks), 3),
                         "within25": round(st.mean(res[k][m]["within25"] for k in ks), 3)}
    for t in ("T0", "T1", "T2"):
        ks = [k for k in keys if t in res[k]]
        if ks: out[t] = round(st.median(res[k][t] for k in ks), 3)
    return out
summ = {}
for setname, src in (("usgs", {"USGS"}), ("all", {"USGS", "OWRD"})):
    ks = [k for k in res if res[k]["src"] in src and "E" in res[k]]
    summ[setname] = {"all": summary(ks, METHODS)}
    for cls in ("between", "noUp"):
        summ[setname][cls] = summary([k for k in ks if res[k]["cls"] == cls], METHODS)
print(json.dumps(summ, indent=1))
(DATA / ("flow_test_exp.json" if EXP else "flow_test.json")).write_text(json.dumps({"run": str(datetime.date.today()), "years": "water years 2011-2025",
                                                 "summary": summ, "gauges": res}, indent=1))
