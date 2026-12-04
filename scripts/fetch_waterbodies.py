"""Pull NHDPlus V2 waterbodies (lakes, reservoirs) over the Rogue basin, area >= 0.1 km2."""
import json
from common import get, save_json

URL = "https://api.water.usgs.gov/geoserver/wmadata/ows"

def main():
    params = {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeName": "wmadata:nhdwaterbody",
              "outputFormat": "application/json", "srsName": "EPSG:4326",
              "CQL_FILTER": "BBOX(the_geom,41.8,-124.6,43.25,-121.9) AND areasqkm >= 0.05"}
    fc = json.loads(get(URL, params))
    # Reeder Reservoir (Ashland's water supply, comid 23934036) is missed by the bbox query; fetch it by id
    have = {f["properties"]["comid"] for f in fc["features"]}
    for cid in (23934036,):
        if cid not in have:
            extra = json.loads(get(URL, {**params, "CQL_FILTER": f"comid={cid}"}))
            fc["features"] += extra["features"]
            print("  added by id:", [f["properties"]["gnis_name"] for f in extra["features"]])
    for f in fc["features"]:
        p = f["properties"]
        f["properties"] = {k: p.get(k) for k in ("comid", "gnis_name", "ftype", "areasqkm", "reachcode")}
    print(len(fc["features"]), "waterbodies")
    big = sorted(fc["features"], key=lambda f: -f["properties"]["areasqkm"])[:15]
    for f in big:
        print(" ", f["properties"])
    save_json("waterbodies_171003.geojson", fc)

if __name__ == "__main__":
    main()
