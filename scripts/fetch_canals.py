"""Irrigation canals and ditches, Jackson County GIS layer "Irrigation Canals" (US Forest Service data, with the
irrigation district on each line). TYPE 21 and 23 are the ditches and canals; the rest of that layer is streams.
Drawn as a map layer only: the leaf does not follow them. Jackson County only (no Josephine or Curry canals).
Writes data/canals.geojson.   python fetch_canals.py
(The USGS NHD canal query timed out repeatedly on 11 30 26, so the county layer is used.)"""
import json
from common import get, save_json

URL = "https://jcportal.jacksoncountyor.gov/server/rest/services/Environmental/Irrigation_Canals/MapServer/7/query"

if __name__ == "__main__":
    feats, off = [], 0
    while True:
        txt = get(URL, {"where": "TYPE IN (21,23)", "outFields": "OBJECTID,NAME,TYPE,DISTRICT", "returnGeometry": "true",
                        "outSR": 4326, "maxAllowableOffset": 0.00015, "f": "geojson", "resultOffset": off, "resultRecordCount": 1000})
        page = json.loads(txt).get("features", [])
        feats += page
        if len(page) < 1000: break
        off += 1000
    for f in feats:        # same property name as NHD, which build_data.py reads
        p = f["properties"]; p["gnis_name"] = (p.get("NAME") or "").strip()
    names = sorted({f["properties"]["gnis_name"] for f in feats if f["properties"]["gnis_name"]})
    print(f"{len(feats)} canal lines, {len(names)} named: {names[:40]}")
    save_json("canals.geojson", {"type": "FeatureCollection", "features": feats})
