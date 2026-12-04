"""Pull Jackson County address points (public 9-1-1 address layer), paginated at the 2,000 cap."""
import json
from common import get, save_json

URL = "https://jcportal.jacksoncountyor.gov/server/rest/services/Property/Address_Points/FeatureServer/1/query"

def main():
    rows, off = [], 0
    while True:
        # Unit IS NULL: one point per building address, not per apartment
        txt = get(URL, {"where": "Unit IS NULL", "outFields": "OBJECTID,St_FullAd,Post_Comm",
                        "returnGeometry": "true", "outSR": 4326, "geometryPrecision": 5,
                        "orderByFields": "OBJECTID", "resultOffset": off,
                        "resultRecordCount": 2000, "f": "json"})
        f = json.loads(txt).get("features", [])
        rows += [[x["attributes"]["St_FullAd"], x["attributes"]["Post_Comm"], x["geometry"]["x"], x["geometry"]["y"]]
                 for x in f if x.get("geometry")]
        print(f"  {len(rows)}", flush=True)
        if len(f) < 2000:
            break
        off += 2000
    save_json("addresses_jackson.json", rows)

if __name__ == "__main__":
    main()
