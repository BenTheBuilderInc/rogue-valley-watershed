"""Build-time layers for sources that browsers cannot read live.
- Fish: ODFW Fish Habitat Distribution (no CORS header), one file per species, with use type (spawning, rearing, migration).
- Fires: NIFC Interagency Fire Perimeter History, fires of 1,000 acres or more since 2000.
Writes data/fish.geojson and data/fires.geojson.   python fetch_extras.py"""
import json
from common import get, save_json

BBOX = "-124.6,41.8,-121.9,43.25"
FHD = "https://nrimp.dfw.state.or.us/arcgis/rest/services/FHD/OregonFishHabitatDistribution2/MapServer"
SPECIES = {2: "Fall Chinook", 4: "Spring Chinook", 7: "Coho", 11: "Summer steelhead", 13: "Winter steelhead",
           19: "Coastal cutthroat trout", 34: "Pacific lamprey"}
NIFC = "https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/InterAgencyFirePerimeterHistory_All_Years_View/FeatureServer/0/query"

def pull(url, params, page=1000):
    feats, off = [], 0
    while True:
        p = dict(params, resultOffset=off, resultRecordCount=page, f="geojson")
        got = json.loads(get(url, p)).get("features", [])
        feats += got
        if len(got) < page: return feats
        off += page

MTBS = "https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MTBS_01/MapServer/63/query"

if __name__ == "__main__":
    import sys
    if "nwps" in sys.argv:       # NOAA NWPS gauge id (LID) for each USGS gauge, matched by the usgsId in NOAA's own record
        # Rogue basin NWPS gauges from NOAA's bbox listing of 11 30 26 (that listing call is rate-limited, so it is not repeated)
        lst = [{"lid": x} for x in "AGNO3 APLO3 APRO3 ARWO3 EGLO3 ELKO3 EVWO3 GRAO3 JCJO3 KRBO3 LBBO3 LOSO3 MFDO3 MLBO3 RYGO3 WCTO3".split()]
        out = {}
        for g in lst:
            d = json.loads(get(f"https://api.water.noaa.gov/nwps/v1/gauges/{g['lid']}"))
            if d.get("usgsId"): out[d["usgsId"]] = g["lid"]
        print(f"  NWPS: {len(lst)} gauges, {len(out)} with a USGS id")
        save_json("nwps.json", out)
        sys.exit()
    if "fires" in sys.argv:      # MTBS burned area boundaries (USFS/USGS), all years; the NIFC history layer ends in 2018
        fires = pull(MTBS, {"where": "year>=2000", "geometry": BBOX, "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
                            "outFields": "fire_name,year,acres,fire_type", "returnGeometry": "true", "maxAllowableOffset": 0.001}, page=500)
        for f in fires:
            p = f["properties"]; p.update(INCIDENT=p["fire_name"], FIRE_YEAR_INT=p["year"], GIS_ACRES=p["acres"])
        print(f"  MTBS: {len(fires)} burned areas since 2000, latest year {max(f['properties']['year'] for f in fires)}")
        save_json("fires.geojson", {"type": "FeatureCollection", "features": fires})
        sys.exit()
    fish = []
    for lyr, nm in SPECIES.items():
        fs = pull(f"{FHD}/{lyr}/query", {"where": "1=1", "geometry": BBOX, "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                                          "outSR": 4326, "outFields": "fhdUseTy,fhdStNm,fhdRevDt", "returnGeometry": "true",
                                          "maxAllowableOffset": 0.0002})
        for f in fs: f["properties"]["sp"] = nm
        fish += fs
        print(f"  {nm}: {len(fs)} lines", flush=True)
    save_json("fish.geojson", {"type": "FeatureCollection", "features": fish})
    fires = pull(NIFC, {"where": "FIRE_YEAR_INT>=2000 AND GIS_ACRES>=1000", "geometry": BBOX, "geometryType": "esriGeometryEnvelope",
                        "inSR": 4326, "outSR": 4326, "outFields": "INCIDENT,FIRE_YEAR_INT,GIS_ACRES", "returnGeometry": "true",
                        "maxAllowableOffset": 0.001}, page=200)
    print(f"  fires: {len(fires)} perimeters, {sorted({(f['properties']['INCIDENT'], f['properties']['FIRE_YEAR_INT']) for f in fires})[:30]}")
    save_json("fires.geojson", {"type": "FeatureCollection", "features": fires})
