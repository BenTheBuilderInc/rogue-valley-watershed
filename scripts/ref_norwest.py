"""USFS NorWeST modeled August mean stream temperature per NHDPlus V2 comid (Rogue basin).
Source: USFS EDW map service (regional layer 2 holds all three scenarios on 1 km NorWeST segments).
Per comid: length-weighted mean of its NorWeST segments, deg C, 1 decimal.
Output data/ref_norwest.json: {"meta":{...}, "t":{comid:[S1_93_11, S30_2040D, S32_2080D]}}"""
import json, time, requests
from ref_common import rogue_comids, save_ref, chunks, PULLED

URL = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_NorWeST_StreamTemperatures_01/MapServer/2/query"
UA = {"User-Agent": "watershed-sim-build/1.0"}
F = ["s1_93_11", "s30_2040d", "s32_2080d"]


def query(where, offset):
    p = {"where": where, "outFields": "comid,obspred_id," + ",".join(F), "returnGeometry": "false",
         "returnLengths": "false", "resultOffset": offset, "resultRecordCount": 2000, "f": "json"}
    for i in range(5):
        try:
            r = requests.post(URL, data=p, headers=UA, timeout=180)
            j = r.json()
            if "error" in j:
                raise RuntimeError(j["error"])
            return j
        except Exception as e:
            print("  retry", i + 1, e, flush=True); time.sleep(5 * (i + 1))
    raise RuntimeError("NorWeST query failed")


def length_query(where, offset):
    p = {"where": where, "outFields": "obspred_id", "returnGeometry": "true", "geometryPrecision": 5,
         "resultOffset": offset, "resultRecordCount": 2000, "f": "json"}
    r = requests.post(URL, data=p, headers=UA, timeout=180)
    return r.json()


def seglen(geom):
    import math
    tot = 0.0
    for path in geom.get("paths", []):
        for (x1, y1), (x2, y2) in zip(path, path[1:]):
            tot += math.hypot(x2 - x1, y2 - y1)
    return tot


comids = rogue_comids()
rows, lens = [], {}
for ch in chunks(comids, 150):
    where = "comid IN (" + ",".join(map(str, ch)) + ")"
    off = 0
    while True:
        j = query(where, off)
        feats = j.get("features", [])
        rows += [f["attributes"] for f in feats]
        if not j.get("exceededTransferLimit") and len(feats) < 2000:
            break
        off += len(feats)
    off = 0
    while True:   # geometry pass for segment lengths (weights)
        j = length_query(where, off)
        feats = j.get("features", [])
        for f in feats:
            lens[f["attributes"]["obspred_id"]] = seglen(f.get("geometry") or {})
        if not j.get("exceededTransferLimit") and len(feats) < 2000:
            break
        off += len(feats)
    print(f"  {len(rows)} segments so far", flush=True)

acc = {}
for a in rows:
    w = lens.get(a["obspred_id"]) or 1e-9
    d = acc.setdefault(a["comid"], [[0.0, 0.0] for _ in F])
    for k, f in enumerate(F):
        v = a[f]
        if v is not None and v > -9000:
            d[k][0] += v * w; d[k][1] += w

t = {}
for c, d in acc.items():
    vals = [round(s / w, 1) if w > 0 else None for s, w in d]
    if any(v is not None for v in vals):
        t[str(c)] = vals

meta = {
    "source": "USFS NorWeST modeled stream temperature, EDW map service layer 2 (regional extent)",
    "url": URL.replace("/query", ""),
    "landing": "https://research.fs.usda.gov/rmrs/projects/norwest",
    "data_doi": "https://doi.org/10.2737/RDS-2016-0033",
    "pulled": PULLED,
    "units": "deg C, August mean",
    "fields": ["S1_93_11 1993-2011 mean (baseline)", "S30_2040D 2040s A1B", "S32_2080D 2080s A1B"],
    "method": "length-weighted mean of NorWeST 1 km segments sharing the comid",
    "comids_asked": len(comids), "segments": len(rows), "comids_with_data": len(t),
}
save_ref("ref_norwest.json", {"meta": meta, "t": t})
print(json.dumps(meta, indent=1))
