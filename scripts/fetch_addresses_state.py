"""Pull Oregon Address Points (statewide, GEOHub) for the counties in the Rogue basin, one point per building address.
Publicly shared under ORS 276A.509; GEOHub terms of use allow reuse and redistribution without a written release
(https://geohub.oregon.gov/pages/terms-of-use, read 12 3 26). Credit: Oregon 9-1-1 Public Safety Answering Points,
Oregon Department of Emergency Management, Oregon Department of Administrative Services.
Replaces the Jackson County layer (fetch_addresses.py), which has no license, and adds Josephine, Curry, Douglas and
Klamath counties. Writes data/addresses_oregon.json as [[full address, city, lon, lat], ...], the format build_data.py reads.
python fetch_addresses_state.py"""
import json
from common import get, save_json

URL = "https://services8.arcgis.com/8PAo5HGmvRMlF2eU/arcgis/rest/services/Oregon_Address_Points/FeatureServer/0/query"
COUNTIES = ["Jackson", "Josephine", "Curry", "Douglas", "Klamath"]     # every Oregon county with land in HUC 171003
# Rogue basin frame (the Rogue page's bbox, rounded out); Douglas and Klamath counties are mostly outside it.
BOX = json.dumps({"xmin": -124.571, "ymin": 41.805, "xmax": -121.998, "ymax": 43.210, "spatialReference": {"wkid": 4326}})
FIELDS = ["AddNum_Pre", "Add_Number", "AddNum_Suf", "St_PreMod", "St_PreDir", "St_PreTyp", "St_PreSep", "St_Name",
          "St_PosTyp", "St_PosDir", "St_PosMod", "Post_Comm", "Inc_Muni"]


def street_of(a):
    parts = [a.get(k) or "" for k in ("St_PreMod", "St_PreDir", "St_PreTyp", "St_PreSep", "St_Name", "St_PosTyp", "St_PosDir", "St_PosMod")]
    return " ".join(p.strip() for p in parts if p and p.strip())


def main():
    seen, rows = set(), []
    for c in COUNTIES:
        off, n_c = 0, 0
        while True:
            txt = get(URL, {"where": f"County='{c} County'", "geometry": BOX, "geometryType": "esriGeometryEnvelope",
                            "inSR": 4326, "spatialRel": "esriSpatialRelIntersects", "outFields": ",".join(FIELDS), "returnGeometry": "true",
                            "outSR": 4326, "geometryPrecision": 5, "orderByFields": "OBJECTID",
                            "resultOffset": off, "resultRecordCount": 2000, "f": "json"})
            d = json.loads(txt)
            if "error" in d: raise RuntimeError(f"{c}: {d['error']}")
            f = d.get("features", [])
            for x in f:
                a, g = x["attributes"], x.get("geometry")
                if not g or a.get("Add_Number") in (None, 0) or (a.get("AddNum_Pre") or "").strip(): continue
                num = f"{a['Add_Number']}{(a.get('AddNum_Suf') or '').strip()}"
                if not num.isdigit(): continue                  # build_data.py packs whole house numbers only
                street = street_of(a); city = (a.get("Post_Comm") or a.get("Inc_Muni") or "").strip()
                if not street: continue
                key = (num, street.upper(), city.upper())
                if key in seen: continue                        # units and floors of one building share one point
                seen.add(key); n_c += 1
                rows.append([f"{num} {street}", city, round(g["x"], 5), round(g["y"], 5)])
            print(f"  {c}: {off + len(f)} read, {n_c} kept", flush=True)
            if not f or (len(f) < 2000 and not d.get("exceededTransferLimit")): break
            off += len(f)
    save_json("addresses_oregon.json", rows)
    print(f"addresses_oregon.json: {len(rows)} building addresses")


if __name__ == "__main__":
    main()
