"""EPA StreamCat watershed metrics per NHDPlus V2 comid (Rogue basin).
Output data/ref_streamcat.json: {"meta":{...,"fields":[...]}, "m":{comid:[values in field order]}}"""
import json, time, requests
from ref_common import rogue_comids, save_ref, chunks, PULLED

URL = "https://api.epa.gov/StreamCat/streams/metrics"
UA = {"User-Agent": "watershed-sim-build/1.0"}
NAMES = ["pctdecid2019", "pctconif2019", "pctmxfst2019", "pcturbop2019", "pcturblo2019", "pcturbmd2019",
         "pcturbhi2019", "pctcrop2019", "pcthay2019", "pctwdwet2019", "pcthbwet2019", "pctimp2019",
         "rddens", "damdens", "precip9120", "bfi", "elev"]

FIELDS = [  # key, label, units
    ("forest_cat", "Forest in local catchment (NLCD 2019 deciduous+conifer+mixed)", "%"),
    ("forest_ws", "Forest in whole upstream watershed", "%"),
    ("urban_ws", "Developed land in watershed (open+low+medium+high)", "%"),
    ("ag_ws", "Cropland + hay/pasture in watershed", "%"),
    ("imperv_ws", "Impervious surface in watershed (NLCD 2019)", "%"),
    ("wetland_ws", "Woody + herbaceous wetland in watershed", "%"),
    ("road_ws", "Road density in watershed", "km/km2"),
    ("dam_ws", "Dam density in watershed (NID)", "dams/km2"),
    ("precip_ws", "Mean annual precipitation 1991-2020 (PRISM)", "mm"),
    ("bfi_ws", "Base flow index (share of flow from groundwater)", "%"),
    ("elev_ws", "Mean elevation of watershed", "m"),
]


def fetch(ch):
    p = {"name": ",".join(NAMES), "areaOfInterest": "cat,ws", "comid": ",".join(map(str, ch))}
    for i in range(5):
        try:
            r = requests.get(URL, params=p, headers=UA, timeout=180)
            r.raise_for_status()
            return r.json()["items"]
        except Exception as e:
            print("  retry", i + 1, e, flush=True); time.sleep(5 * (i + 1))
    raise RuntimeError("StreamCat failed")


def r1(v, nd=1):
    return None if v is None or v < -9000 else round(v, nd)


comids = rogue_comids()
items = []
for ch in chunks(comids, 100):
    items += fetch(ch)
    print(f"  {len(items)} rows", flush=True)

m = {}
for it in items:
    g = lambda k: it.get(k)
    def s(*ks):
        vs = [g(k) for k in ks]
        return None if any(v is None for v in vs) else sum(vs)
    vals = [
        r1(s("pctdecid2019cat", "pctconif2019cat", "pctmxfst2019cat")),
        r1(s("pctdecid2019ws", "pctconif2019ws", "pctmxfst2019ws")),
        r1(s("pcturbop2019ws", "pcturblo2019ws", "pcturbmd2019ws", "pcturbhi2019ws")),
        r1(s("pctcrop2019ws", "pcthay2019ws")),
        r1(g("pctimp2019ws")),
        r1(s("pctwdwet2019ws", "pcthbwet2019ws")),
        r1(g("rddensws"), 2),
        r1(g("damdensws"), 4),
        r1(g("precip9120ws"), 0),
        r1(g("bfiws"), 0),
        r1(g("elevws"), 0),
    ]
    vals = [int(v) if isinstance(v, float) and v.is_integer() else v for v in vals]
    m[str(it["comid"])] = vals

meta = {
    "source": "EPA StreamCat Dataset (NHDPlus V2 catchments), StreamCat API",
    "url": URL, "landing": "https://www.epa.gov/national-aquatic-resource-surveys/streamcat-dataset",
    "pulled": PULLED,
    "fields": [{"key": k, "label": l, "units": u} for k, l, u in FIELDS],
    "raw_metrics": NAMES,
    "note": "cat = local catchment only; ws = everything upstream incl. the catchment. Sums of NLCD 2019 classes.",
    "comids_asked": len(comids), "comids_returned": len(m),
}
save_ref("ref_streamcat.json", {"meta": meta, "m": m})
print(json.dumps({k: v for k, v in meta.items() if k != "fields"}, indent=1))
