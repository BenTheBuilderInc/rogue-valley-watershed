"""Turn the raw downloads in data/ into one compact JSON per watershed (build/data_<key>.json).
Run after the fetch_*.py scripts:  python -I build_data.py"""
import json, math, io, base64, datetime
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from shapely.geometry import shape, Point, LineString
from shapely.prepared import prep
from scipy.ndimage import gaussian_filter
import contourpy
from common import DATA, ROOT, load_json as _load_json

_JSON = {}
def load_json(name):          # each data file is parsed once; nothing below changes a loaded object
    if name not in _JSON: _JSON[name] = _load_json(name)
    return _JSON[name]

BUILD = ROOT / "build"; BUILD.mkdir(exist_ok=True)

SHEDS = {
    "rogue":   dict(name="Rogue River", stream="Rogue River", parent=None, outlet_label="the Pacific at Gold Beach",
                    vex=4.0, tex=1440, mesh=320, timescale=3, nlabels=12, contour=(500, 2500), csmooth=1.5, ctol=3.0, tq=55, rtol=2.5, addr_q=50,
                    towns=["Gold Beach", "Agness", "Grants Pass", "Cave Junction", "Rogue River",
                           "Medford", "Ashland", "Eagle Point", "Shady Cove", "Prospect", "Jacksonville"]),
    "bear":    dict(name="Bear Creek", stream="Bear Creek", parent="Rogue River", outlet_label="the Rogue River",
                    vex=2.5, tex=2048, mesh=300, timescale=2, contour=(200, 1000),
                    towns=["Ashland", "Talent", "Phoenix", "Medford", "Central Point", "Jacksonville", "White City"]),
    "ashland": dict(name="Ashland Creek", stream="Ashland Creek", parent="Bear Creek", outlet_label="Bear Creek",
                    vex=1.6, tex=1600, mesh=240, timescale=1, towns=["Ashland"], view="north", contour=(100, 500)),
    "wagner":  dict(name="Wagner Creek", stream="Wagner Creek", parent="Bear Creek", outlet_label="Bear Creek",
                    vex=1.6, tex=1600, mesh=240, timescale=1, towns=["Talent"], view="north", contour=(100, 500)),
    "applegate": dict(name="Applegate River", stream="Applegate River", parent="Rogue River", outlet_label="the Rogue River",
                    vex=3.0, tex=2048, mesh=300, timescale=2, contour=(250, 1000), tq=70,
                    towns=["Jacksonville", "Ruch", "Applegate", "Williams", "Murphy", "Wilderville"]),
    "illinois": dict(name="Illinois River", stream="Illinois River", parent="Rogue River", outlet_label="the Rogue River",
                    vex=3.0, tex=2048, mesh=300, timescale=2, contour=(250, 1000), tq=70,
                    towns=["Cave Junction", "Kerby", "Selma", "O'Brien", "Takilma", "Agness"]),
    "littlebutte": dict(name="Little Butte Creek", stream="Little Butte Creek", parent="Rogue River", outlet_label="the Rogue River",
                    vex=2.5, tex=2048, mesh=300, timescale=2, contour=(200, 1000),
                    towns=["Eagle Point", "Lake Creek", "Brownsboro", "White City"]),
    "evans":   dict(name="Evans Creek", stream="Evans Creek", parent="Rogue River", outlet_label="the Rogue River",
                    vex=2.5, tex=2048, mesh=300, timescale=2, contour=(200, 1000), towns=["Wimer", "Rogue River"]),
}
DAM_LAKES = {"Lost Creek Lake", "Emigrant Lake", "Applegate Lake", "Reeder Reservoir", "Fish Lake",
             "Willow Lake", "Agate Lake"}
FALLBACK_GAUGE = "14372300"   # Rogue near Agness: used below the last gauge on the network
MONTHS = ["ma"] + [f"{m:02d}" for m in range(1, 13)]
FISH_GEOMS = CITY_GEOMS = FIRE_GEOMS = None       # geometries shared by every watershed, made once (build_data speedup 12 1 26)

def whole(o):        # whole floats become ints before writing (2520 not 2520.0): same numbers, smaller pages (12 1 26)
    if isinstance(o, float): return int(o) if math.isfinite(o) and o == int(o) and abs(o) < 1e15 else o
    if isinstance(o, list): return [whole(x) for x in o]
    if isinstance(o, dict): return {k: whole(v) for k, v in o.items()}
    return o

def r3(x):
    if x is None or x <= 0: return 0
    y = float(f"{x:.3g}")
    return int(y) if y == int(y) else y       # 2520 not 2520.0: saves bytes on the Rogue page (3,072 KB limit)

OWRD_WORDS = {"Cr": "Creek", "R": "River", "Fk": "Fork", "Br": "Branch", "Lk": "Lake", "D": "Ditch", "Ab": "above", "Bl": "below",
              "Blw": "below", "Nr": "near", "At": "at", "N": "North", "S": "South", "E": "East", "W": "West", "M": "Middle", "Near": "near"}
def title(s):
    s = (s or "").strip()
    return " ".join(w.capitalize() if not w[:1].isdigit() else w.lower() for w in s.split())

# ---------------- network ----------------
fl = load_json("flowlines_171003.geojson")["features"]
mouth = [f for f in fl if f["properties"]["gnis_name"] == "Rogue River" and f["properties"]["terminalfl"] == 1]
assert mouth, "Rogue mouth not found"
TERM = mouth[0]["properties"]["terminalpa"]
segs = {}
for f in fl:
    p = f["properties"]
    if p["terminalpa"] != TERM or not f.get("geometry"):
        continue
    segs[p["hydroseq"]] = f
print("Rogue network segments:", len(segs))
P = lambda hs: segs[hs]["properties"]
dn = {hs: (P(hs)["dnhydroseq"] if P(hs)["dnhydroseq"] in segs else None) for hs in segs}
up = {}
for hs, d in dn.items():
    if d is not None: up.setdefault(d, []).append(hs)
name_of = lambda hs: (P(hs)["gnis_name"] or "").strip()

# ---------------- waterbodies / dams ----------------
wbs = {f["properties"]["comid"]: f for f in load_json("waterbodies_171003.geojson")["features"]}
lake_of = {}
for hs in segs:
    w = P(hs)["wbareacomi"]
    if w and w in wbs:
        nm = (wbs[w]["properties"]["gnis_name"] or "").strip()
        if nm in DAM_LAKES or wbs[w]["properties"]["ftype"] == "Reservoir":
            lake_of[hs] = nm or "Reservoir"
# Reservoirs NHDPlus V2 did not link to their flowlines (Reeder Reservoir): artificial paths inside the polygon
for w in wbs.values():
    nm = (w["properties"]["gnis_name"] or "").strip()
    if nm in set(lake_of.values()) or not (nm in DAM_LAKES or w["properties"]["ftype"] == "Reservoir"):
        continue
    poly = shape(w["geometry"]).buffer(0.0003)
    for hs in segs:
        p = P(hs)
        if p["ftype"] == "ArtificialPath" and p["lengthkm"] < 1.5 and poly.intersects(shape(segs[hs]["geometry"])):
            lake_of[hs] = nm or "Reservoir"
            print(f"  linked {nm} -> seg {p['comid']} {p['lengthkm']} km")
print("dam lakes on network:", sorted(set(lake_of.values())))

# ---------------- gauges ----------------
gauges = load_json("gauges.json")
NORM = {n["id"]: n for n in load_json("normals.json")["nodes"]} if (DATA / "normals.json").exists() else {}   # normals.py
seg_lines = {hs: shape(segs[hs]["geometry"]) for hs in segs}
gauge_seg = {}
for g in gauges:
    pt = Point(g["lon"], g["lat"])
    best = None
    for hs, ln in seg_lines.items():
        d = ln.distance(pt)
        if d > 0.012: continue
        da = P(hs)["totdasqkm"] or 1e-6
        score = abs(math.log(da / max(g["da_sqmi"] * 2.58999, 1e-6))) + d * 100
        if best is None or score < best[0]: best = (score, hs, d)
    if best:
        gauge_seg[g["id"]] = best[1]
        print(f"  gauge {g['id']} -> {name_of(best[1]) or 'unnamed'} da {P(best[1])['totdasqkm']:.0f} km2 "
              f"vs {g['da_sqmi']*2.59:.0f}, {best[2]*111:.2f} km")
    else:
        print("  gauge not snapped", g["id"], g["name"])
seg_gauge_here = {hs: gid for gid, hs in gauge_seg.items()}
ctrl = {}
for hs in sorted(segs):            # ascending hydroseq = downstream first
    if hs in seg_gauge_here: ctrl[hs] = seg_gauge_here[hs]
    elif dn[hs] is not None: ctrl[hs] = ctrl[dn[hs]]
    else: ctrl[hs] = FALLBACK_GAUGE

# gauges upstream of each segment (nearest ones only), stopping at storage dams, whose flow is not passed through
# day by day. The page adds their live flow in and scales only the local inflow (flow_test.py: typical error 35% -> 20%).
def upstream_gauges(order_up_first, ups_of, gauge_at, store):
    U = {}
    for h in order_up_first:
        s = set()
        for u in ups_of.get(h, []):
            if u in store: continue
            s |= {gauge_at[u]} if u in gauge_at else U.get(u, frozenset())
        U[h] = frozenset(s)
    return U
STORE_V2 = {h for h, nm in lake_of.items() if nm in DAM_LAKES}
U_V2 = upstream_gauges(sorted(segs, reverse=True), up, seg_gauge_here, STORE_V2)

# ---------------- fill EROM no-data (-9999, e.g. the tidal Rogue estuary) from the main upstream segment ----------------
QV = {}
nfill = 0
for hs in sorted(segs, reverse=True):       # descending hydroseq = upstream first
    p = P(hs); ups = up.get(hs, [])
    main_up = max(ups, key=lambda h: P(h)["totdasqkm"]) if ups else None
    q, v = [], []
    for k, m in enumerate(MONTHS):
        qq, vv = p.get(f"qe_{m}"), p.get(f"ve_{m}")
        if qq is None or qq <= 0: qq = QV[main_up][0][k] if main_up else 0.01; nfill += 1
        if vv is None or vv <= 0: vv = QV[main_up][1][k] if main_up else 0.5; nfill += 1
        q.append(qq); v.append(vv)
    QV[hs] = (q, v)
print("EROM values filled from upstream:", nfill)

# ---------------- places / addresses ----------------
places = load_json("places_gnis.json")
# Oregon Address Points (statewide, GEOHub; fetch_addresses_state.py) since 2.6: redistributable, and covers Josephine,
# Curry, Douglas and Klamath too. The Jackson County layer (fetch_addresses.py) has no license and is the fallback only.
ADDR_SRC = "Oregon Address Points" if (DATA / "addresses_oregon.json").exists() else "Jackson County address points"
addr = load_json("addresses_oregon.json" if ADDR_SRC.startswith("Oregon") else "addresses_jackson.json")

def upstream_set(outlet):
    out, stack = set(), [outlet]
    while stack:
        h = stack.pop()
        if h in out: continue
        out.add(h); stack += up.get(h, [])
    return out

def find_outlet(cfg):
    cands = []
    for hs in segs:
        if name_of(hs) != cfg["stream"]: continue
        d = dn[hs]
        if cfg["parent"] is None:
            if d is None: cands.append(hs)
        elif d is not None and name_of(d) == cfg["parent"]:
            cands.append(hs)
    return max(cands, key=lambda h: P(h)["totdasqkm"])

def hillshade(a, cell_x, cell_y, vex=1.5):
    gy, gx = np.gradient(a * vex, cell_y, cell_x)
    slope = np.arctan(np.hypot(gx, gy)); aspect = np.arctan2(-gx, gy)
    az, alt = math.radians(315), math.radians(40)
    hs = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    return np.clip(hs, 0, 1)

def fit_dem(dem, meta):
    """v2.4 fix: the 3DEP image service keeps pixels square in degrees. Asked for an image whose shape was square in
    metres, it widened the latitude range to fit (Rogue: 41.5621 to 43.4527 for a frame of 41.8054 to 43.2094), and
    every page before v2.4 drew that taller image into the frame, stretching the terrain north to south by 34 to 35%
    (found by the MapLibre prototype session 12 3 26; checked against the service's own extent). Resample the grid from
    the extent the service returned onto the page's frame. A grid fetched with square-degree pixels (fetch_misc.py from
    v2.4, which also records "extent") passes through unchanged."""
    from scipy.ndimage import map_coordinates
    x0, y0, x1, y1 = meta["bbox"]; H0, W0 = dem.shape
    if "extent" in meta: ax0, ay0, ax1, ay1 = meta["extent"]
    else:
        px = max((x1 - x0) / W0, (y1 - y0) / H0); cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        ax0, ax1, ay0, ay1 = cx - W0 * px / 2, cx + W0 * px / 2, cy - H0 * px / 2, cy + H0 * px / 2
    if abs(ax0 - x0) + abs(ax1 - x1) + abs(ay0 - y0) + abs(ay1 - y1) < 1e-6: return dem
    pxx, pxy = (ax1 - ax0) / W0, (ay1 - ay0) / H0
    W, H = max(2, round((x1 - x0) / pxx)), max(2, round((y1 - y0) / pxy))
    cols = (x0 + (np.arange(W) + 0.5) * (x1 - x0) / W - ax0) / pxx - 0.5
    rows = (ay1 - (y1 - (np.arange(H) + 0.5) * (y1 - y0) / H)) / pxy - 0.5
    rr, cc = np.meshgrid(rows, cols, indexing="ij")
    return map_coordinates(dem, [rr, cc], order=1, mode="nearest").astype(np.float32)

def build(key, cfg):
    print(f"== {key}")
    wbd = shape(load_json(f"wbd_{key}.geojson")["features"][0]["geometry"])
    meta = json.loads((DATA / f"dem_{key}.json").read_text())
    x0, y0, x1, y1 = meta["bbox"]
    dem = np.load(DATA / f"dem_{key}.npy").astype(np.float32)
    dem = fit_dem(dem, meta)
    dem = np.clip(dem, -5, 2900)       # Mt McLoughlin, the highest point in the basin, is about 2,894 m
    H, W = dem.shape
    lat0 = (y0 + y1) / 2; kx = 111.32 * math.cos(math.radians(lat0)); ky = 110.54
    wkm, hkm = (x1 - x0) * kx, (y1 - y0) * ky
    to_uv = lambda lon, lat: ((lon - x0) / (x1 - x0), (y1 - lat) / (y1 - y0))

    outlet = find_outlet(cfg)
    inside = upstream_set(outlet)
    chain = []
    h = dn[outlet]
    while h is not None:
        chain.append(h); h = dn[h]
    print(f"  outlet {name_of(outlet)} da {P(outlet)['totdasqkm']:.1f} km2, {len(inside)} segs, chain {len(chain)}")
    v2_outlet, v2_inside = outlet, inside
    # generic accessors: V2 segments use the globals; NHDPlus HR segments (keys "hr<hydroseq>") override them
    PP, LN, DN, QVl, CT, LK = P, seg_lines, dict(dn), QV, ctrl, lake_of
    gseg = dict(gauge_seg)
    UU = U_V2
    hrp = DATA / f"hr_{key}.geojson"
    if hrp.exists():
        hby = {"hr%d" % f_["properties"]["hydroseq"]: f_ for f_ in load_json(hrp.name)["features"]
               if f_.get("geometry") and f_["properties"]["ftype"] != 336}     # canals and ditches left out
        HP = lambda h: hby[h]["properties"]
        hnm = lambda h: (HP(h)["gnis_name"] or "").strip()
        hdn = {h: "hr%d" % HP(h)["dnhydroseq"] for h in hby}
        hup = {}
        for h, d in hdn.items(): hup.setdefault(d, []).append(h)
        cand = [h for h in hby if hnm(h) == cfg["stream"] and hdn[h] in hby and hnm(hdn[h]) == cfg["parent"]]
        houtlet = max(cand, key=lambda h: HP(h)["totdasqkm"])
        hin, st = set(), [houtlet]
        while st:
            h = st.pop()
            if h in hin: continue
            hin.add(h); st += hup.get(h, [])
        PP = lambda h: HP(h) if h in hby else P(h)
        LN = dict(seg_lines); LN.update({h: shape(hby[h]["geometry"]) for h in hin})
        for h in hin: DN[h] = hdn[h] if hdn[h] in hin else chain[0]
        # flow: HR mean annual flow scaled so the HR outlet matches V2's monthly flow at the same outlet;
        # speed: HR mean annual speed times V2's monthly shape at the outlet
        oq, ov = QV[v2_outlet]
        fq = [oq[k] / HP(houtlet)["qema"] for k in range(len(MONTHS))]
        fv = [ov[k] / ov[0] for k in range(len(MONTHS))]
        QVl = dict(QV); nf = 0
        for h in sorted(hin, key=lambda h: -HP(h)["hydroseq"]):          # upstream first
            p = HP(h); ups = [u for u in hup.get(h, []) if u in hin]
            mu = max(ups, key=lambda u: HP(u)["totdasqkm"]) if ups else None
            q0, v0 = p["qema"] or 0, p["vema"] or 0
            if q0 <= 0: q0 = QVl[mu][0][0] / fq[0] if mu else 0.01; nf += 1
            if v0 <= 0: v0 = QVl[mu][1][0] if mu else 0.5; nf += 1
            QVl[h] = ([q0 * f for f in fq], [v0 * f for f in fv])
        # dam lakes: HR artificial paths inside a dam lake polygon
        LK = dict(lake_of)
        for w in wbs.values():
            nm_ = (w["properties"]["gnis_name"] or "").strip()
            if not (nm_ in DAM_LAKES or w["properties"]["ftype"] == "Reservoir"): continue
            poly = shape(w["geometry"]).buffer(0.0003)
            if not poly.intersects(wbd): continue
            for h in hin:
                if HP(h)["ftype"] == 558 and poly.contains(LN[h].interpolate(0.5, normalized=True)):
                    LK[h] = nm_ or "Reservoir"
        # gauges inside the shed snap to HR segments
        for g in gauges:
            if gauge_seg.get(g["id"]) not in inside: continue
            pt = Point(g["lon"], g["lat"])
            best = min(((abs(math.log((HP(h)["totdasqkm"] or 1e-6) / (g["da_sqmi"] * 2.58999))) + LN[h].distance(pt) * 100, h)
                        for h in hin if LN[h].distance(pt) < 0.012), default=None)
            if best:
                gseg[g["id"]] = best[1]
                print(f"  HR gauge {g['id']} -> {hnm(best[1]) or 'unnamed'} da {HP(best[1])['totdasqkm']:.1f} km2 vs {g['da_sqmi']*2.59:.1f}")
        here = {h: gid for gid, h in gseg.items() if h in hin}
        CT = dict(ctrl)
        for h in sorted(hin, key=lambda h: HP(h)["hydroseq"]):          # downstream first
            CT[h] = here.get(h) or CT[DN[h]]
        UU = dict(U_V2)
        UU.update(upstream_gauges(sorted(hin, key=lambda h: -HP(h)["hydroseq"]),
                                  {h: [u for u in hup.get(h, []) if u in hin] for h in hin}, here,
                                  {h for h in hin if LK.get(h) in DAM_LAKES}))
        print(f"  HR: {len(hin)} segs (V2 had {len(inside)}), outlet da {HP(houtlet)['totdasqkm']:.1f} km2, "
              f"qema {HP(houtlet)['qema']:.1f} vs V2 {oq[0]:.1f} cfs, lakes {sorted(set(LK[h] for h in hin if h in LK))}, filled {nf}")
        inside, outlet = hin, houtlet
    nm_of = lambda h: (PP(h)["gnis_name"] or "").strip()
    order = sorted(inside, key=lambda h: -PP(h)["hydroseq"]) + chain   # index order: shed segs, then chain
    idx = {h: i for i, h in enumerate(order)}

    # texture + mesh
    tw = cfg["tex"] if W >= H else int(cfg["tex"] * W / H)
    th = int(tw * H / W)
    hs = hillshade(dem, wkm * 1000 / W, hkm * 1000 / H)
    e = (dem - dem.min()) / max(1, dem.max() - dem.min())
    low = np.array([38, 48, 36]); high = np.array([92, 88, 70])
    rgb = (low[None, None, :] * (1 - e[..., None]) + high[None, None, :] * e[..., None])
    rgb = rgb * (0.35 + 0.95 * hs[..., None])
    img = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).resize((tw, th), Image.BICUBIC)
    mask = Image.new("L", (tw, th), 0); md = ImageDraw.Draw(mask)
    polys = [wbd] if wbd.geom_type == "Polygon" else list(wbd.geoms)
    for pg in polys:
        md.polygon([(to_uv(*c)[0] * tw, to_uv(*c)[1] * th) for c in pg.exterior.coords], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(2))
    dark = Image.eval(img, lambda v: int(v * 0.45))
    img = Image.composite(img, dark, mask)
    buf = io.BytesIO(); img.save(buf, "JPEG", quality=cfg.get("tq", 82), optimize=True)
    tex_b64 = base64.b64encode(buf.getvalue()).decode()
    mw = cfg["mesh"] if W >= H else int(cfg["mesh"] * W / H); mh = int(mw * H / W)
    small = np.array(Image.fromarray(dem).resize((mw, mh), Image.BILINEAR))
    h16 = np.clip(np.round(small + 100), 0, 65535).astype("<u2")
    dem_b64 = base64.b64encode(h16.tobytes()).decode()

    # segments
    tol = (x1 - x0) / tw * 0.8
    names, name_i = [], {}
    def ni(s):
        s = s or ""
        if s not in name_i: name_i[s] = len(names); names.append(s)
        return name_i[s]
    S = {k: [] for k in ("n", "o", "len", "dn", "g", "lake", "da", "off", "u")}
    usets = [[]]; uset_i = {frozenset(): 0}
    Q, V, coords = [], [], []
    gids = []
    for h in order:
        p = PP(h)
        S["n"].append(ni(nm_of(h))); S["o"].append(p["streamorde"]); S["len"].append(round(p["lengthkm"], 3))
        d = DN[h]; S["dn"].append(idx[d] if d in idx else -1)
        gid = CT[h]
        if gid not in gids: gids.append(gid)
        S["g"].append(gids.index(gid))
        us = UU.get(h, frozenset())
        for x in sorted(us):
            if x not in gids: gids.append(x)
        if us not in uset_i: uset_i[us] = len(usets); usets.append(sorted(gids.index(x) for x in us))
        S["u"].append(uset_i[us])
        S["lake"].append(ni(LK[h]) if h in LK else -1)
        S["da"].append(round(p["totdasqkm"], 1))
        Q.append([r3(x) for x in QVl[h][0]]); V.append([r3(x) for x in QVl[h][1]])
        if h in inside:
            ln = LN[h].simplify(tol)
            cs = list(ln.coords) if ln.geom_type == "LineString" else [c for g in ln.geoms for c in g.coords]
            S["off"].append(len(coords) // 2)
            for lon, lat in cs:
                u, v = to_uv(lon, lat)
                coords += [int(round(min(max(u, 0), 1) * 65535)), int(round(min(max(v, 0), 1) * 65535))]
        else:
            S["off"].append(len(coords) // 2)
    S["off"].append(len(coords) // 2)
    S["nIn"] = len(inside)
    # Rogue main stem below Lost Creek Dam: NHDPlus V2 segments with no smoothed elevation drop get EROM's flat-slope speed
    # (about 1.1 ft/s). These are old dam pools (Savage Rapids, Gold Ray, both since removed) and long canyon runs where the
    # smoothed DEM is flat. Their monthly speeds are replaced with the mean of the nearest sloped main-stem segments upstream
    # and downstream. The tidal estuary (west of 124.30 W) keeps its values. Storm timing and speed checks: calibrate.py.
    up_of = {}
    for j, h in enumerate(order):
        if S["dn"][j] >= 0: up_of.setdefault(S["dn"][j], []).append(j)
    def is_main(j):
        h = order[j]
        return not str(h).startswith("hr") and nm_of(h) == "Rogue River" and LK.get(h) is None
    def flat(j):
        p = PP(order[j]); c = LN[order[j]].centroid
        return is_main(j) and c.y < 42.66 and c.x > -124.30 and (p.get("maxelevsmo") or 0) - (p.get("minelevsmo") or 0) <= 0
    nfix = 0
    for j in range(len(order)):
        if not flat(j): continue
        u_, d_ = j, j
        for _ in range(400):
            ups = [x for x in up_of.get(u_, []) if is_main(x)]
            if not ups: u_ = None; break
            u_ = ups[0]
            if not flat(u_): break
        for _ in range(400):
            d_ = S["dn"][d_]
            if d_ < 0 or not is_main(d_): d_ = None; break
            if not flat(d_): break
        src = [x for x in (u_, d_) if x is not None and not flat(x)]
        if not src: continue
        V[j] = [r3(sum(V[x][m] for x in src) / len(src)) for m in range(len(MONTHS))]; nfix += 1
    if nfix: print(f"  Rogue main stem: {nfix} flat-slope segments given neighboring speeds")
    # fish (ODFW Fish Habitat Distribution): a species is on a segment when 3 of 5 points along it lie within ~100 m of
    # that species' mapped habitat. Stored as a bitmask per segment, bit k = FISH[k]
    FISH = ["Fall Chinook", "Spring Chinook", "Coho", "Summer steelhead", "Winter steelhead", "Coastal cutthroat trout", "Pacific lamprey"]
    S["fish"] = [0] * len(order)
    from shapely.geometry import box
    if (DATA / "fish.geojson").exists():
        from shapely.strtree import STRtree
        from shapely.ops import unary_union
        trees = {}
        bbp = box(x0, y0, x1, y1)
        global FISH_GEOMS
        if FISH_GEOMS is None:
            feats = load_json("fish.geojson")["features"]
            FISH_GEOMS = {sp: [shape(f_["geometry"]) for f_ in feats if f_["properties"]["sp"] == sp and f_.get("geometry")] for sp in FISH}
        for k, sp in enumerate(FISH):
            ls = FISH_GEOMS[sp]
            ls = [g for g in ls if g.intersects(bbp)]
            if ls: trees[k] = STRtree(ls)
        for j, h in enumerate(order):
            pts = [LN[h].interpolate(t, normalized=True) for t in (0.1, 0.3, 0.5, 0.7, 0.9)]
            for k, tr in trees.items():
                hits = sum(1 for p in pts if len(tr.query(p, predicate="dwithin", distance=0.0012)))
                if hits >= 3: S["fish"][j] |= 1 << k
        print(f"  fish: {sum(1 for m in S['fish'] if m)} of {len(order)} segments with mapped salmon, steelhead, cutthroat or lamprey")
    # v2.1: the NHDPlus V2 COMID behind each segment. V2 segments are their own; an HR segment (Ashland, Wagner) takes the
    # V2 segment with the same name within 300 m of its midpoint, else none (unnamed HR creeks have no V2 line of their own).
    def v2_of(h):
        if not str(h).startswith("hr"): return h
        nm = nm_of(h)
        if not nm: return None
        c = LN[h].interpolate(0.5, normalized=True)
        best = min(((seg_lines[x].distance(c), x) for x in v2_inside if name_of(x) == nm), default=None)
        return best[1] if best and best[0] < 0.003 else None
    v2seg = [v2_of(h) for h in order]
    comid_of = [P(x)["comid"] if x is not None else None for x in v2seg]
    # NorWeST modeled August stream temperature (ref_norwest.py), per segment as two bytes, base64: baseline 1993-2011 in
    # tenths of a degree C (0 = no value) and the 2080s rise in tenths. 2 bytes a segment keeps the Rogue page under 3 MB.
    twd = None
    if (DATA / "ref_norwest.json").exists():
        NW = load_json("ref_norwest.json")["t"]; tb = bytearray()
        for c in comid_of:
            t = NW.get(str(c)) if c else None
            b = int(round(t[0] * 10)) if t and t[0] is not None else 0
            r = int(round((t[2] - t[0]) * 10)) if t and t[0] is not None and t[2] is not None else 0
            tb += bytes([min(max(b, 0), 255), min(max(r, 0), 255)])
        twd = base64.b64encode(bytes(tb)).decode()
        print(f"  NorWeST August temperature on {sum(1 for k in range(0, len(tb), 2) if tb[k])} of {len(order)} segments")
    # public drinking-water surface intakes (ref_intakes.py), at town or plant level: placed on this page's segment for
    # the intake's V2 COMID (the most downstream HR segment that maps to it on the Ashland and Wagner pages)
    intakes = []
    if (DATA / "ref_intakes.json").exists():
        lakes_here = sorted({LK[h] for h in order if h in LK}, key=len, reverse=True)
        for x in load_json("ref_intakes.json")["intakes"]:
            # an intake in a reservoir or lake sits at that lake's outlet on this page (Reeder Reservoir: lower Ashland Creek
            # is one long V2 segment, so the published river mile would put the intake below downtown Ashland)
            lk = next((n for n in lakes_here if n and n.lower() in (x["water"] + " " + x["where"]).lower()), None)
            js = [j for j, h in enumerate(order) if LK.get(h) == lk] if lk else []
            js = js or [j for j, c in enumerate(comid_of) if c == x["comid"]]
            if not js: continue
            j = min(js, key=lambda j: PP(order[j])["hydroseq"])          # lowest hydroseq = most downstream
            intakes.append({"seg": j, "lake": lk, "s": x["system"], "t": x["town"], "w": x["water"], "ty": x["type"], "rm": x["rm"], "pop": x["pop"], "pws": x["pws"]})
        print(f"  drinking-water intakes on this page's network: {[i_['t'] + (' @' + i_['lake'] if i_['lake'] else '') for i_ in intakes]}")
    # fish passage barriers (ODFW), blocked or partial, snapped to a mapped stream segment within ~130 m
    barr = []
    if (DATA / "barriers.json").exists():
        from shapely.strtree import STRtree
        nin = len(inside); lines = [LN[h] for h in order[:nin]]; tree = STRtree(lines); near_b = wbd.buffer(0.005)
        for b in load_json("barriers.json"):
            pt = Point(b["lon"], b["lat"])
            if not near_b.contains(pt): continue
            j = tree.query_nearest(pt, max_distance=0.0015)
            if len(j) == 0: continue
            u, v = to_uv(b["lon"], b["lat"]); nm_ = (b["name"] or "").strip(); ty = (b["type"] or "")[:20]
            if key == "rogue" and ty != "Dam":      # Rogue page size: name, type and year kept for dams only
                barr.append([round(u, 3), round(v, 3), int(j[0]), 1 if b["pass"] == "Blocked" else 0]); continue
            barr.append([round(u, 4), round(v, 4), int(j[0]), 1 if b["pass"] == "Blocked" else 0, ty,
                         "" if nm_.lower().startswith("unnamed") else nm_[:40], b["assessed"] or ""])
        print(f"  barriers on mapped streams: {len(barr)} ({sum(1 for x in barr if x[3])} blocked)")
    # boating access sites (Oregon State Marine Board)
    boats = []
    if (DATA / "boating.json").exists():
        near_s = wbd.buffer(0.01)
        for s_ in load_json("boating.json"):
            if not near_s.contains(Point(s_["lon"], s_["lat"])): continue
            u, v = to_uv(s_["lon"], s_["lat"])
            boats.append({"u": round(u, 4), "v": round(v, 4), "lon": s_["lon"], "lat": s_["lat"], "n": s_["name"], "w": s_["water"], "t": s_["type"], "m": s_["mgr"], "url": s_["url"]})
        print(f"  boating access sites: {len(boats)}")
    rights = load_json(f"rights_{key}.json") if (DATA / f"rights_{key}.json").exists() else None
    # wildfire perimeters (NIFC), 1,000 acres or more since 2000
    fires = []
    if (DATA / "fires.geojson").exists():
        bbp = box(x0, y0, x1, y1); nearf = wbd.buffer(0.02)
        global FIRE_GEOMS
        if FIRE_GEOMS is None:
            best = {}       # the history layer repeats a fire once per reporting agency: keep the largest perimeter per name and year
            for f_ in load_json("fires.geojson")["features"]:
                if not f_.get("geometry") or f_["properties"].get("fire_type") == "Prescribed Fire": continue
                k_ = ((f_["properties"]["INCIDENT"] or "").strip().lower(), f_["properties"]["FIRE_YEAR_INT"])
                if k_ not in best or (f_["properties"]["GIS_ACRES"] or 0) > (best[k_]["properties"]["GIS_ACRES"] or 0): best[k_] = f_
            FIRE_GEOMS = [(f_, shape(f_["geometry"]).buffer(0)) for f_ in best.values()]
        for f_, g in FIRE_GEOMS:
            if not g.intersects(nearf): continue
            g = g.intersection(bbp); rings = []
            for pg in ([g] if g.geom_type == "Polygon" else [x for x in getattr(g, "geoms", []) if x.geom_type == "Polygon"]):
                ring = []
                for lon, lat in pg.simplify(tol * 2).exterior.coords:
                    u, v = to_uv(lon, lat); ring += [round(u, 3 if key == "rogue" else 4), round(v, 3 if key == "rogue" else 4)]
                if len(ring) >= 8: rings.append(ring)
            pr = f_["properties"]
            if rings:
                c = g.representative_point(); cu, cv = to_uv(c.x, c.y)
                fires.append({"n": (pr["INCIDENT"] or "").title(), "y": pr["FIRE_YEAR_INT"], "ac": round(pr["GIS_ACRES"] or 0), "r": rings, "u": round(cu, 4), "v": round(cv, 4)})
        print(f"  fires: {[(f['n'], f['y']) for f in fires]}")

    # gauges used
    gl = []
    k = 0
    while k < len(gids):                     # each gauge's own upstream gauges, for its local-inflow ratio
        for x in sorted(UU.get(gseg.get(gids[k]), frozenset())):
            if x not in gids: gids.append(x)
        k += 1
    for gid in gids:
        g = next(x for x in gauges if x["id"] == gid)
        gs = gseg.get(gid)
        days = []
        for m, nd in zip(range(1, 13), [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]):
            for dd in range(1, nd + 1):
                days.append(g["p50"].get(f"{m:02d}-{dd:02d}", 0))
        u, v = to_uv(g["lon"], g["lat"])
        gname = title(g["name"]).replace(" Or", ", OR").replace(",,", ",")
        for w in ("At", "Near", "Nr", "Below", "Blw", "Above", "Abv"):
            gname = gname.replace(f" {w} ", f" {w.lower()} ")
        gl.append({"id": gid, "name": gname,
                   "u": round(u, 5), "v": round(v, 5), "seg": idx.get(gs, -1),
                   "q": [r3(x) for x in QVl[gs][0]] if gs else [0] * len(MONTHS), "p50": days, "yrs": g.get("p50_years", ""),
                   "inShed": bool(gs in inside), "ud": sorted(gids.index(x) for x in UU.get(gs, frozenset()))})
        nn = NORM.get(gid)                   # recent monthly normals (normals.py): [annual, Jan..Dec], 0 where missing
        if nn and any(nn["N"]):
            gl[-1]["n"] = [r3(sum(nn["N"]) / 12) if all(nn["N"]) else 0] + [r3(x) if x else 0 for x in nn["N"]]
            gl[-1]["nw"] = "1991-2020" if nn["win"] == ["1991-2020"] else f"{min(w[:4] for w in nn['win'])}-{max(w[-4:] for w in nn['win'])}"
        lid = (load_json("nwps.json") if (DATA / "nwps.json").exists() else {}).get(gid)
        if lid: gl[-1]["lid"] = lid          # NOAA NWPS gauge id, from NOAA's own usgsId field
        fl = (load_json("floods.json") if (DATA / "floods.json").exists() else {}).get(gid)
        if fl: gl[-1]["fl"] = {k: fl[k] for k in ("n", "years", "top", "regulatedFrom", "T", "nFit", "skew", "ci90") if k in fl}
        pub = ((load_json("ref_gauge_stats.json") if (DATA / "ref_gauge_stats.json").exists() else {"g": {}})["g"].get(gid) or {}).get("pub", {})
        if any(k in pub for k in ("pk2yr", "pk10yr", "pk100yr")):    # USGS published flood sizes (GageStats), for comparison (v2.3)
            gl[-1]["pk"] = {T: pub[k][:2] for T, k in (("2", "pk2yr"), ("10", "pk10yr"), ("100", "pk100yr")) if k in pub}
    # small-stream EROM correction points (normals.py): gauges on streams under 100 km2, USGS and OWRD, near this page:
    # [u, v, ln(normal / EROM) Jan..Dec] and "src|id|name" for the gauge list
    bn, bi = [], []
    for n in NORM.values():
        if n["da_km2"] >= 100 or not any(x is not None for x in n["lb"]): continue
        u, v = to_uv(n["lon"], n["lat"])
        if not (-30 / wkm < u < 1 + 30 / wkm and -30 / hkm < v < 1 + 30 / hkm): continue      # within 30 km of the page
        bn.append([round(u, 5), round(v, 5)] + [None if x is None else round(x, 2) for x in n["lb"]])
        nm = " ".join(OWRD_WORDS.get(w, w) for w in title(n["name"]).replace(",", "").split() if w != "Or")
        bi.append(f"{n['src']}|{n['id']}|{nm}")
    print(f"  small-stream normal points: {len(bn)}")
    # milestones: water "reaches" the label when it leaves the end of this segment
    ms = [{"seg": idx[outlet], "label": cfg["outlet_label"]}]
    if cfg["parent"] == "Bear Creek":
        last_bear = next((h for h in chain if dn[h] is not None and name_of(dn[h]) == "Rogue River"), None)
        if last_bear: ms.append({"seg": idx[last_bear], "label": "the Rogue River"})
    if cfg["parent"]:
        ms.append({"seg": idx[chain[-1]], "label": "the Pacific at Gold Beach"})

    # stream labels: longest named streams, label at the middle segment
    totlen = {}
    for h in inside:
        nm = nm_of(h)
        if nm: totlen.setdefault(nm, []).append(h)
    labels = []
    for nm, hs_ in sorted(totlen.items(), key=lambda kv: -sum(PP(h)["lengthkm"] for h in kv[1]))[:cfg.get("nlabels", 22)]:
        hs_.sort(key=lambda h: PP(h)["hydroseq"])
        mid = hs_[len(hs_) // 2]
        c = LN[mid].interpolate(0.5, normalized=True)
        u, v = to_uv(c.x, c.y)
        labels.append({"t": nm, "u": round(u, 4), "v": round(v, 4), "k": "s"})
    pw = prep(wbd.buffer(0.02))
    for t in cfg["towns"]:
        for pl in places:
            if pl["name"] == t and x0 <= pl["lon"] <= x1 and y0 <= pl["lat"] <= y1:
                u, v = to_uv(pl["lon"], pl["lat"])
                labels.append({"t": t, "u": round(u, 4), "v": round(v, 4), "k": "t"}); break
    # lakes outline
    lakes = []
    for w in wbs.values():
        g = shape(w["geometry"])
        if not g.intersects(wbd) or w["properties"]["areasqkm"] < 0.15: continue
        nm = (w["properties"]["gnis_name"] or "").strip()
        gs_ = [g] if g.geom_type == "Polygon" else list(g.geoms)
        for pg in gs_:
            ring = []
            for lon, lat in pg.simplify(tol).exterior.coords:
                u, v = to_uv(lon, lat); ring += [round(u, 5), round(v, 5)]
            lakes.append({"n": nm, "r": ring})
        if nm:
            c = g.representative_point(); u, v = to_uv(c.x, c.y)
            labels.append({"t": nm, "u": round(u, 4), "v": round(v, 4), "k": "l"})
    # boundary
    bnd = []
    for pg in polys:
        ring = []
        for lon, lat in pg.simplify(tol).exterior.coords:
            u, v = to_uv(lon, lat); ring += [round(u, 5), round(v, 5)]
        bnd.append(ring)
    # contours (feet) from a lightly smoothed DEM, delta + zigzag varint packed
    iv, ix = cfg["contour"]
    zft = gaussian_filter(dem, cfg.get("csmooth", 1.2)) * 3.28084
    gen = contourpy.contour_generator(z=zft)
    ctol = (W / tw) * cfg.get("ctol", 1.6)            # simplify tolerance in DEM cells
    lv, npt, cenc, prev = [], [], bytearray(), (0, 0)
    def put(x):
        z = (x << 1) ^ (x >> 63)
        while True:
            b = z & 0x7F; z >>= 7
            cenc.append(b | (0x80 if z else 0))
            if not z: return
    for lev in range(int(math.ceil(zft.min() / iv) * iv), int(zft.max()) + 1, iv):
        for arr in gen.lines(lev):
            if len(arr) < 4: continue
            ls = LineString(arr).simplify(ctol)
            pts = [(int(round(c / (W - 1) * 65535)), int(round(r / (H - 1) * 65535))) for c, r in ls.coords]
            if len(pts) < 2 or ls.length < ctol * 4: continue
            lv.append(lev); npt.append(len(pts))
            for p in pts:
                put(p[0] - prev[0]); put(p[1] - prev[1]); prev = p
    contours = {"iv": iv, "ix": ix, "lv": lv, "np": npt, "b64": base64.b64encode(bytes(cenc)).decode()}
    # city limits and major roads (Census TIGER)
    from shapely.geometry import box
    bb = box(x0, y0, x1, y1)
    cities = []
    global CITY_GEOMS
    if CITY_GEOMS is None: CITY_GEOMS = [(f_, shape(f_["geometry"]).buffer(0)) for f_ in load_json("cities.geojson")["features"]]
    for f_, g in CITY_GEOMS:
        if not g.intersects(bb): continue
        g = g.intersection(bb)
        nm_ = f_["properties"]["BASENAME"]
        rings = []
        for pg in ([g] if g.geom_type == "Polygon" else [x for x in getattr(g, "geoms", []) if x.geom_type == "Polygon"]):
            ring = []
            for lon, lat in pg.simplify(tol).exterior.coords:
                u, v = to_uv(lon, lat); ring += [round(u, 5), round(v, 5)]
            rings.append(ring)
        if rings: cities.append({"n": nm_, "r": rings})
        lon, lat = float(f_["properties"]["INTPTLON"]), float(f_["properties"]["INTPTLAT"])
        if pw.contains(Point(lon, lat)) and not any(l["t"] == nm_ and l["k"] == "t" for l in labels):
            u, v = to_uv(lon, lat); labels.append({"t": nm_, "u": round(u, 4), "v": round(v, 4), "k": "t"})
    roads, rlen = [], {}
    for f_ in load_json("roads.geojson")["features"]:
        g = shape(f_["geometry"])
        if not g.intersects(bb): continue
        g = g.intersection(bb); p = f_["properties"]
        cls = 2 if p["MTFCC"] == "S1100" else 1
        nm_ = (p["NAME"] or "").strip()
        shield = None
        if p["RTTYP"] == "I": shield = "I-" + nm_.replace("I-", "").strip()
        elif p["RTTYP"] == "U": shield = "US " + nm_.replace("US Hwy", "").strip().split()[0]
        elif p["RTTYP"] == "S" and nm_.startswith("State Hwy"): shield = ("CA " if g.centroid.y < 42.0 else "OR ") + nm_[9:].strip().split()[0]
        if shield: shield = shield.split()[0] + " " + "".join(ch for ch in shield.split()[-1] if ch.isdigit()) if " " in shield else shield
        for ln_ in ([g] if g.geom_type == "LineString" else [x for x in getattr(g, "geoms", []) if x.geom_type == "LineString"]):
            line = []
            for lon, lat in ln_.simplify(tol * cfg.get("rtol", 1)).coords:
                u, v = to_uv(lon, lat); line += [round(u, 5), round(v, 5)]
            if len(line) >= 4: roads.append({"c": cls, "l": line})
            if shield and ln_.length > rlen.get(shield, (0,))[0]: rlen[shield] = (ln_.length, ln_)
    near_sh = wbd.buffer(0.05)                    # once, not once per road shield (8.9 s of the 42 s build)
    for sh, (L_, ln_) in rlen.items():
        c = ln_.interpolate(0.5, normalized=True)
        if not near_sh.contains(c): continue
        u, v = to_uv(c.x, c.y); labels.append({"t": sh, "u": round(u, 4), "v": round(v, 4), "k": "r"})
    print(f"  {len(lv)} contour lines ({len(cenc)/1e3:.0f} KB), {len(cities)} cities, {len(roads)} road lines, shields {sorted(rlen)}")
    # irrigation canals and ditches (NHD CanalDitch): map layer only, the leaf does not follow them
    canals, clen = [], {}
    near_c = wbd.buffer(0.01)
    for f_ in load_json("canals.geojson")["features"]:
        g = shape(f_["geometry"])
        if not g.intersects(near_c): continue
        g = g.intersection(bb); nm_ = (f_["properties"].get("gnis_name") or "").strip()
        if key == "rogue" and not nm_: continue      # unnamed farm ditches are too small to see at Rogue scale (keeps the page under 3 MB)
        for ln_ in ([g] if g.geom_type == "LineString" else [x for x in getattr(g, "geoms", []) if x.geom_type == "LineString"]):
            line = []
            for lon, lat in ln_.simplify(tol * cfg.get("rtol", 1)).coords:
                u, v = to_uv(lon, lat); line += [round(u, 5), round(v, 5)]
            if len(line) >= 4: canals.append({"n": 1 if nm_ else 0, "l": line})
            if nm_: clen[nm_] = clen.get(nm_, []) + [ln_]
    for nm_, parts in clen.items():          # one label per named canal, on its longest piece, if that piece is long enough
        ln_ = max(parts, key=lambda x: x.length)
        if ln_.length < (0.02 if key == "rogue" else 0.006): continue
        c = ln_.interpolate(0.5, normalized=True)
        if not wbd.contains(c): continue
        u, v = to_uv(c.x, c.y); labels.append({"t": nm_, "u": round(u, 4), "v": round(v, 4), "k": "k"})
    print(f"  {len(canals)} canal lines, {len(clen)} named")
    # live conditions: SNOTEL and reservoir stations in or near the watershed (values are fetched by the page)
    cond = load_json("conditions.json")
    near = wbd.buffer(0.05 if key == "rogue" else 0.12)
    KLAMATH = "Klamath basin. Its water is moved to Emigrant Lake through Green Springs Powerplant."
    def pick(lst, extra):
        out = []
        for s in lst:
            pt = Point(s["lon"], s["lat"])
            if not near.contains(pt): continue
            u, v = to_uv(s["lon"], s["lat"])
            d = {"id": s["id"], "name": s["name"], "elev": s["elev"], "u": round(u, 5), "v": round(v, 5), "inShed": wbd.contains(pt),
                 "lat": s["lat"], "lon": s["lon"]}
            for k in extra: d[k] = s[k]
            for k in ("src", "usgs", "lvlMed", "snap", "note"):
                if k in s: d[k] = s[k]
            if s["name"] in ("Howard Prairie", "Hyatt Prairie") and "usable" in s: d["note"] = KLAMATH
            out.append(d)
        return out
    conditions = {"snow": pick(cond["snow"], []), "res": pick(cond["res"], ["usable", "cap", "med"]),
                  "rainLegend": cond["rainLegend"]}
    print(f"  conditions: snow {[s['name'] for s in conditions['snow']]}, reservoirs {[s['name'] for s in conditions['res']]}")
    # climate: PRISM 1991-2020 normals cut to this page, plus trends for this page's snow stations and gauges
    clim = None
    if (DATA / "climate.json").exists():
        C = load_json("climate.json"); P_, T_ = C["ppt"], C["tmean"]
        c0 = max(0, int((x0 - P_["x0"]) / P_["dx"])); c1 = min(P_["w"], int((x1 - P_["x0"]) / P_["dx"]) + 2)
        r0 = max(0, int((P_["y1"] - y1) / P_["dy"])); r1 = min(P_["h"], int((P_["y1"] - y0) / P_["dy"]) + 2)
        cell = lambda G_, r, c: G_["v"][r * G_["w"] + c]
        clim = {"x0": round(P_["x0"] + c0 * P_["dx"], 6), "y1": round(P_["y1"] - r0 * P_["dy"], 6), "dx": P_["dx"], "dy": P_["dy"], "w": c1 - c0, "h": r1 - r0,
                "p": [None if cell(P_, r, c) is None else round(cell(P_, r, c)) for r in range(r0, r1) for c in range(c0, c1)],
                "t": [None if cell(T_, r, c) is None else round(cell(T_, r, c) * 10) for r in range(r0, r1) for c in range(c0, c1)],
                "snow": [dict(v, id=k) for k, v in C["snow"].items() if any(s["id"] == k for s in conditions["snow"])],
                "flow": [dict(v, id=k) for k, v in C["flow"].items() if any(g["id"] == k for g in gl)], "made": C["made"]}
    us_sp, last = [], 0
    for k_, x_ in enumerate(S.pop("u")):
        if x_: us_sp += [k_ - last, x_]; last = k_
    S["uS"] = us_sp
    valid = load_json("validation.json") if (DATA / "validation.json").exists() else None
    if valid: valid = {"made": valid["made"], "speed": valid["speed"]["all"], "nSpeed": valid["speed"]["n_rows"], "travel": valid["travel"]["all"], "byPair": valid["travel"]["by_pair"]}
    cal = load_json("calibration.json") if (DATA / "calibration.json").exists() else None
    if valid and cal:      # calibrated speed-flow exponent above normal flow (calibrate.py)
        ch = cal["C"][str(cal["chosen"]["C"])]
        valid.update(bHigh=cal["chosen"]["b_high"], calSpeed=ch["speeds"], calStorm=ch["storm_ratio"], calC=cal["chosen"]["C"])
        if "ranges" in cal:
            valid["rgAll"] = cal["ranges"]["all"][:2]
            for g_ in gl:
                if g_["id"] in cal["ranges"]["gauges"]: g_["rg"] = cal["ranges"]["gauges"][g_["id"]][:2]
        if "reach_factors" in cal: valid["reach"] = cal["reach_factors"]
    if valid and (DATA / "flow_test.json").exists():     # leave-one-out flow test (flow_test.py)
        ft = load_json("flow_test.json"); sm = ft["summary"]
        valid["flow"] = {"run": ft["run"], "years": ft["years"], "usgs": sm["usgs"], "all": sm["all"],
                         "nOwrd": sm["all"]["all"]["n"] - sm["usgs"]["all"]["n"]}
    # addresses inside the watershed
    pin = prep(wbd)
    aq = cfg.get("addr_q", 1)     # coordinate step in 1e-5 degrees; Rogue 50 (about 40 to 55 m; its terrain is 145 m a pixel and 600 m a mesh cell) keeps the page under 3,072 KB
    streets, st_i, pts = [], {}, []
    for full, city, lon, lat in addr:
        if not (x0 <= lon <= x1 and y0 <= lat <= y1) or not pin.contains(Point(lon, lat)): continue
        full = (full or "").strip()
        num, _, street = full.partition(" ")
        if not num.isdigit() or not street: continue
        k_ = f"{title(street)}, {title(city)}"
        if k_ not in st_i: st_i[k_] = len(streets); streets.append(k_)
        pts.append((st_i[k_], int(num), int(round((lon - x0) * 1e5 / aq)), int(round((lat - y0) * 1e5 / aq))))
    # streets grouped by town, so each town name is stored once ("cities": [[town, number of streets], ...]); saves about
    # 80 KB on the Rogue page. engine.js joins them back to "Street, Town".
    order = sorted(range(len(streets)), key=lambda i: (streets[i].rsplit(", ", 1)[1], streets[i].rsplit(", ", 1)[0]))
    remap = {old: new for new, old in enumerate(order)}
    streets = [streets[i] for i in order]; pts = [(remap[p[0]],) + p[1:] for p in pts]
    st_names, st_cities = [s.rsplit(", ", 1)[0] for s in streets], []
    for s in streets:
        c = s.rsplit(", ", 1)[1]
        if st_cities and st_cities[-1][0] == c: st_cities[-1][1] += 1
        else: st_cities.append([c, 1])
    pts.sort()
    # delta + zigzag varint, base64: about a third the size of plain JSON numbers
    enc, prev = bytearray(), (0, 0, 0, 0)
    for p in pts:
        d = (p[0] - prev[0], p[1] - (prev[1] if p[0] == prev[0] else 0), p[2] - prev[2], p[3] - prev[3])
        for x in d:
            z = (x << 1) ^ (x >> 63)
            while True:
                b = z & 0x7F; z >>= 7
                enc.append(b | (0x80 if z else 0))
                if not z: break
        prev = p
    flat = base64.b64encode(bytes(enc)).decode()
    print(f"  {len(pts)} addresses, {len(streets)} streets, {len(gl)} gauges, {len(labels)} labels")

    out = {"key": key, "name": cfg["name"], "bbox": [x0, y0, x1, y1], "wkm": round(wkm, 3), "hkm": round(hkm, 3),
           "vex": cfg["vex"], "view": cfg.get("view", "south"), "timescale": cfg["timescale"], "outletLabel": cfg["outlet_label"],
           # areaKm2: NHDPlus drainage area at the outlet (matches WBD within 1.3%)
           "areaKm2": round(P(v2_outlet)["totdasqkm"], 1), "texW": tw, "texH": th, "tex": tex_b64,
           "mesh": {"w": mw, "h": mh, "b64": dem_b64}, "names": names, "segs": S, "q": Q, "v": V,
           "xy": coords, "gauges": gl, "bn": bn, "bi": bi, "usets": usets, "milestones": ms, "labels": labels, "lakes": lakes, "boundary": bnd,
           "contours": contours, "cities": cities, "roads": roads, "canals": canals, "conditions": conditions, "fires": fires, "fishNames": FISH, "clim": clim, "valid": valid, "barriers": barr, "boats": boats, "rights": rights,
           "tw": twd, "intakes": intakes,
           "addr": {"streets": st_names, "cities": st_cities, "n": len(pts), "b64": flat, "src": ADDR_SRC, **({"q": aq} if aq != 1 else {})},
           "built": datetime.date.today().isoformat()}
    p = BUILD / f"data_{key}.json"
    p.write_text(json.dumps(whole(out), separators=(",", ":")), encoding="utf-8")
    print(f"  wrote {p.name} {p.stat().st_size/1e6:.2f} MB")

if __name__ == "__main__":
    import sys
    for k in (sys.argv[1:] or SHEDS):
        build(k, SHEDS[k])
