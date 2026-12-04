"""Pull NHDPlus V2 flowlines with EROM monthly flow/velocity for HUC6 171003 (Rogue).
Source: USGS GeoServer wmadata:nhdflowline_network (NHDPlus V2, medium resolution)."""
import json
from common import get, save_json

URL = "https://api.water.usgs.gov/geoserver/wmadata/ows"
PROPS = ["comid", "gnis_name", "lengthkm", "ftype", "wbareacomi", "streamorde", "hydroseq",
         "dnhydroseq", "divergence", "totdasqkm", "slope", "terminalpa", "terminalfl",
         "pathlength", "minelevsmo", "maxelevsmo", "qe_ma", "ve_ma"] + \
        [f"qe_{m:02d}" for m in range(1, 13)] + [f"ve_{m:02d}" for m in range(1, 13)] + ["the_geom"]

def main():
    feats, start, page = [], 0, 1000
    while True:
        params = {"service": "WFS", "version": "2.0.0", "request": "GetFeature",
                  "typeName": "wmadata:nhdflowline_network", "outputFormat": "application/json",
                  "CQL_FILTER": "BBOX(the_geom,41.8,-124.6,43.25,-121.9) AND reachcode LIKE '171003%'", "count": page, "startIndex": start,
                  "sortBy": "comid", "srsName": "EPSG:4326"}
        txt = get(URL, params)
        fc = json.loads(txt)
        f = fc.get("features", [])
        feats += f
        print(f"  got {len(f)} (total {len(feats)})", flush=True)
        if len(f) < page:
            break
        start += page
    if feats:
        print("  props:", list(feats[0]["properties"].keys())[:8], flush=True)
    save_json("flowlines_171003.geojson", {"type": "FeatureCollection", "features": feats})

if __name__ == "__main__":
    main()
