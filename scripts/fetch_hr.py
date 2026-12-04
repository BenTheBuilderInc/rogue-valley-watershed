"""NHDPlus HR network flowlines for the small watersheds (denser small creeks than NHDPlus V2).
Writes data/hr_<key>.geojson.   python fetch_hr.py [ashland wagner]"""
import sys, json
from shapely.geometry import shape
from common import get, save_json, load_json

URL = "https://hydro.nationalmap.gov/arcgis/rest/services/NHDPlus_HR/MapServer/3/query"
FIELDS = ("nhdplusid,gnis_name,lengthkm,ftype,fcode,streamorde,hydroseq,dnhydroseq,terminalpa,"
          "divergence,totdasqkm,qema,vema,qama,vama,wbarea_permanent_identifier")

def fetch(key):
    wbd = shape(load_json(f"wbd_{key}.geojson")["features"][0]["geometry"])
    x0, y0, x1, y1 = wbd.buffer(0.01).bounds
    feats, off = [], 0
    while True:
        txt = get(URL, {"geometry": f"{x0},{y0},{x1},{y1}", "geometryType": "esriGeometryEnvelope",
                        "inSR": 4326, "outSR": 4326, "spatialRel": "esriSpatialRelIntersects",
                        "outFields": FIELDS, "returnGeometry": "true", "f": "geojson",
                        "resultOffset": off, "resultRecordCount": 1000})
        page = json.loads(txt).get("features", [])
        feats += page
        print(f"  {key}: {len(feats)}", flush=True)
        if len(page) < 1000: break
        off += 1000
    save_json(f"hr_{key}.geojson", {"type": "FeatureCollection", "features": feats})

if __name__ == "__main__":
    for k in (sys.argv[1:] or ["ashland", "wagner"]):
        fetch(k)
