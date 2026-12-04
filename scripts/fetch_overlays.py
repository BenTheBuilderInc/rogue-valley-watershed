"""City limits (Census incorporated places) and major roads (Census primary and secondary roads) for the Rogue area.
Writes data/cities.geojson and data/roads.geojson.   python fetch_overlays.py"""
import json
from common import get, save_json

TW = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb"
BBOX = "-124.6,41.8,-121.9,43.25"

def pull(url, fields, offset_deg):
    feats, off = [], 0
    while True:
        txt = get(url, {"geometry": BBOX, "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
                        "spatialRel": "esriSpatialRelIntersects", "outFields": fields, "returnGeometry": "true",
                        "maxAllowableOffset": offset_deg, "f": "geojson", "resultOffset": off, "resultRecordCount": 1000})
        page = json.loads(txt).get("features", [])
        feats += page
        if len(page) < 1000: break
        off += 1000
    print(f"  {url.rsplit('/', 3)[-3]} {len(feats)}", flush=True)
    return feats

if __name__ == "__main__":
    cities = pull(f"{TW}/Places_CouSub_ConCity_SubMCD/MapServer/4/query", "NAME,BASENAME,AREALAND,INTPTLAT,INTPTLON", 0.0001)
    save_json("cities.geojson", {"type": "FeatureCollection", "features": cities})
    roads = []
    for lyr in (2, 6):        # 2 primary (interstates), 6 secondary (US and state highways)
        roads += pull(f"{TW}/Transportation/MapServer/{lyr}/query", "NAME,MTFCC,RTTYP,BASENAME", 0.0002)
    save_json("roads.geojson", {"type": "FeatureCollection", "features": roads})
