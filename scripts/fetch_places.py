"""Pull populated places (GNIS via The National Map geonames service) over the Rogue basin."""
import json
from common import get, save_json

URL = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/3/query"

def main():
    txt = get(URL, {"geometry": "-124.6,41.8,-121.9,43.25", "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                    "spatialRel": "esriSpatialRelIntersects", "outFields": "*", "returnGeometry": "true",
                    "outSR": 4326, "f": "json"})
    j = json.loads(txt)
    feats = j.get("features", [])
    if feats:
        print("fields:", list(feats[0]["attributes"].keys()))
    out = []
    for f in feats:
        a = f["attributes"]
        name = a.get("gaz_name") or a.get("GAZ_NAME") or a.get("feature_name") or a.get("FEATURE_NAME")
        g = f["geometry"]
        x, y = (g["x"], g["y"]) if "x" in g else tuple(g["points"][0])
        out.append({"name": name, "lon": x, "lat": y, "cls": a.get("gaz_featureclass"), "county": a.get("county_name")})
    print(len(out), "places", "exceeded" if j.get("exceededTransferLimit") else "")
    save_json("places_gnis.json", out)

if __name__ == "__main__":
    main()
