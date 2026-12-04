"""Build-time reference layers (sources that browsers cannot read live, or that are too big to query per visit).
- Fish passage barriers: ODFW Oregon Fish Passage Barriers, layer "by type", only barriers marked Blocked or Partial.
- Boating access: Oregon State Marine Board boating access sites (ramps and hand launches).
- Water rights by watershed: OWRD surface-water points of diversion inside each watershed line, de-duplicated by water
  right (snp_id) and use, summed by use. Instream rights are reported apart.
Writes data/barriers.json, data/boating.json, data/rights_<key>.json.   python fetch_reference.py"""
import json
from shapely.geometry import shape
from common import get, save_json, load_json, SHEDS
import requests

BBOX = "-124.6,41.8,-121.9,43.25"

def pull(url, params, page=1000, post=False):
    feats, off = [], 0
    while True:
        p = dict(params, resultOffset=off, resultRecordCount=page, f="json")
        j = requests.post(url, data=p, timeout=300).json() if post else json.loads(get(url, p))
        got = j.get("features", [])
        feats += got
        if len(got) < page or not j.get("exceededTransferLimit", len(got) == page): return feats
        off += page

def barriers():
    fs = pull("https://nrimp.dfw.state.or.us/arcgis/rest/services/FPB/OregonFishPassageBarriers/MapServer/1/query",
              {"where": "fpbFPasSta IN ('Blocked','Partial')", "geometry": BBOX, "geometryType": "esriGeometryEnvelope", "inSR": 4326,
               "outFields": "fpbFtrID,fpbFtrTy,fpbFtrNm,fpbFPasSta,fpbStrNm,fpbHeight,fpbDrop,fpbOwn,fpbStaEvDt,fpbLong,fpbLat", "returnGeometry": "false"})
    out = [{"id": a["fpbFtrID"], "type": a["fpbFtrTy"], "name": a["fpbFtrNm"], "pass": a["fpbFPasSta"], "stream": a["fpbStrNm"],
            "drop": a["fpbDrop"], "owner": a["fpbOwn"], "assessed": (a["fpbStaEvDt"] or "")[:4], "lon": a["fpbLong"], "lat": a["fpbLat"]}
           for a in (f["attributes"] for f in fs) if a.get("fpbLong")]
    print(f"  barriers blocked or partial: {len(out)} ({sum(1 for b in out if b['pass'] == 'Blocked')} blocked)", flush=True)
    save_json("barriers.json", out)

def boating():
    fs = pull("https://services.arcgis.com/uUvqNMGPm7axC2dD/arcgis/rest/services/Boating_Access_Sites_OA/FeatureServer/0/query",
              {"where": "1=1", "geometry": BBOX, "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
               "outFields": "name,waterway_name,manager,facility_type,launch_type,ramp_lanes,PARKING,SANITATION,web_url,oa_status,public_display", "returnGeometry": "true"})
    out = []
    for f in fs:
        a, g = f["attributes"], f.get("geometry") or {}
        if "x" not in g or (a.get("public_display") or "").lower() in ("no", "n", "false"): continue
        out.append({"name": a["name"], "water": a["waterway_name"], "mgr": a["manager"], "type": a["launch_type"] or a["facility_type"],
                    "parking": a["PARKING"], "toilet": a["SANITATION"], "url": a["web_url"], "status": a["oa_status"], "lon": round(g["x"], 5), "lat": round(g["y"], 5)})
    print(f"  boating access sites: {len(out)}", flush=True)
    save_json("boating.json", out)

def rights(key):
    wbd = shape(load_json(f"wbd_{key}.geojson")["features"][0]["geometry"]).simplify(0.003)
    geom = {"rings": [list(map(list, p.exterior.coords)) for p in ([wbd] if wbd.geom_type == "Polygon" else wbd.geoms)], "spatialReference": {"wkid": 4326}}
    seen, by, cnt, ins, n = set(), {}, {}, [], 0
    for lyr in (0, 2, 3):      # reservoirs, springs, streams
        url = f"https://gis.wrd.state.or.us/server/rest/services/dynamic/PODs_By_Source_WGS84/MapServer/{lyr}/query"
        ids = requests.post(url, data={"where": "1=1", "geometry": json.dumps(geom), "geometryType": "esriGeometryPolygon", "inSR": 4326,
                                       "spatialRel": "esriSpatialRelIntersects", "returnIdsOnly": "true", "f": "json"}, timeout=300).json().get("objectIds") or []
        fs = []
        for i in range(0, len(ids), 500):        # offset paging is unreliable on this server; fetch by id instead
            fs += requests.post(url, data={"objectIds": ",".join(map(str, ids[i:i + 500])), "outFields": "snp_id,use_code_description,rate_cfs,max_rate_cfs,acre_feet",
                                           "returnGeometry": "false", "f": "json"}, timeout=300).json().get("features", [])
        assert len(fs) == len(ids), f"layer {lyr}: got {len(fs)} of {len(ids)}"
        for f in fs:
            a = f["attributes"]; k = (a["snp_id"], a["use_code_description"])
            if k in seen: continue
            seen.add(k); n += 1
            u = (a["use_code_description"] or "OTHER").strip().title(); q = a["max_rate_cfs"] or a["rate_cfs"] or 0
            if "Instream" in u: ins.append(q)          # instream rights protect flow on different reaches and seasons: count and largest, not a sum
            else: by[u] = by.get(u, 0) + q; cnt[u] = cnt.get(u, 0) + 1
    top = sorted(by.items(), key=lambda x: -x[1])
    res = {"n": n, "total_cfs": round(sum(by.values()), 1), "instream_n": len(ins), "instream_max": round(max(ins), 1) if ins else 0,
           "by_use": [[u, round(q, 1), cnt[u]] for u, q in top[:8]]}
    print(f"  rights {key}: {n} rights-and-uses, {res['total_cfs']} cfs out-of-stream; {len(ins)} instream, largest {res['instream_max']} cfs; top {top[:3]}", flush=True)
    save_json(f"rights_{key}.json", res)

if __name__ == "__main__":
    import sys
    if "rights" not in sys.argv: barriers(); boating()
    for k in SHEDS: rights(k)
