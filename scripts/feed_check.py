"""Check every live source the watershed pages read in the visitor's browser: status, time, and whether it still sends a
CORS header (without one, browsers refuse the data). Writes data/feed_status.json and prints problems.
python feed_check.py"""
import json, time, datetime as dt
import requests
from common import save_json

ORIGIN = {"Origin": "https://benthebuilderinc.com", "User-Agent": "Mozilla/5.0 (watershed feed check)"}
P = "-122.7151,42.197"; B = "-122.8,42.1,-122.6,42.25"
FEEDS = {
    "USGS live flow (Water Data API)": "https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items?f=json&monitoring_location_id=USGS-14357500&parameter_code=00060",
    "USGS daily values (Water Data API)": "https://api.waterdata.usgs.gov/ogcapi/v0/collections/daily/items?f=json&limit=5&monitoring_location_id=USGS-14357500&parameter_code=00060",
    "USGS StreamStats delineation": "https://streamstats.usgs.gov/ss-delineate/v1/delineate/sshydro/OR?lat=42.14874&lon=-122.71670",
    "NOAA National Water Model reach": "https://api.water.noaa.gov/nwps/v1/reaches/23931062/streamflow?series=short_range",
    "NRCS AWDB snow and reservoirs": "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=341:OR:SNTL&elements=WTEQ&duration=DAILY&beginDate=2026-11-01&endDate=2026-11-02",
    "NRCS forecasts": "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/forecasts?stationTriplets=14359000:OR:USGS&beginPublicationDate=2026-01-01&endPublicationDate=2026-02-01",
    "NOAA MRMS radar rain": f"https://mapservices.weather.noaa.gov/raster/rest/services/obs/mrms_qpe/ImageServer/exportImage?bbox={B}&bboxSR=4326&size=64,48&format=png&f=image",
    "NOAA NWPS gauge": "https://api.water.noaa.gov/nwps/v1/gauges/MFDO3",
    "NWS alerts": "https://api.weather.gov/alerts/active?point=42.197,-122.715",
    "USGS 3DEP point elevation": "https://epqs.nationalmap.gov/v1/json?x=-122.7151&y=42.197&wkid=4326&units=Feet",
    "USGS NLDI basin": "https://api.water.usgs.gov/nldi/linked-data/comid/position?coords=POINT(-122.7151%2042.197)",
    "FEMA flood zones": f"https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query?geometry={P}&geometryType=esriGeometryPoint&inSR=4326&returnGeometry=false&f=json",
    "Macrostrat geology": "https://macrostrat.org/api/v2/geologic_units/map?lat=42.197&lng=-122.7151",
    "DOGAMI landslides": f"https://gis.dogami.oregon.gov/arcgis/rest/services/Public/SLIDO_Inventory/MapServer/11/query?geometry={P}&geometryType=esriGeometryPoint&inSR=4326&returnGeometry=false&f=json",
    "NRCS soils (SDA)": "https://SDMDataAccess.sc.egov.usda.gov/Spatial/SDM.wms?service=WMS&version=1.1.1&request=GetCapabilities",
    "MRLC NLCD": f"https://www.mrlc.gov/geoserver/mrlc_display/NLCD_2021_Land_Cover_L48/wms?service=WMS&version=1.1.1&request=GetMap&layers=NLCD_2021_Land_Cover_L48&styles=&bbox={B}&srs=EPSG:4326&width=16&height=12&format=image/png",
    "DEQ drinking water areas": f"https://arcgis.deq.state.or.us/arcgis/rest/services/DEQ_Services/DrinkingWaterSourceAreas/MapServer/7/query?geometry={P}&geometryType=esriGeometryPoint&inSR=4326&returnGeometry=false&f=json",
    "DEQ water quality status": f"https://arcgis.deq.state.or.us/arcgis/rest/services/WQ/WQ_Assessment_2018_2020/MapServer/3/query?geometry={P}&geometryType=esriGeometryPoint&inSR=4326&distance=300&units=esriSRUnit_Meter&returnGeometry=false&f=json",
    "OWRD water rights": f"https://gis.wrd.state.or.us/server/rest/services/dynamic/PODs_By_Source_WGS84/MapServer/3/query?geometry={P}&geometryType=esriGeometryPoint&inSR=4326&distance=400&units=esriSRUnit_Meter&returnCountOnly=true&f=json",
    "Water Quality Portal": "https://www.waterqualitydata.us/data/Station/search?bBox=-122.73,42.19,-122.70,42.21&mimeType=csv&zip=no",
    "NWI wetlands": f"https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/Wetlands/MapServer/0/query?geometry={P}&geometryType=esriGeometryPoint&inSR=4326&returnGeometry=false&f=json",
    "BLM land manager": f"https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_LimitedScale/MapServer/1/query?geometry={P}&geometryType=esriGeometryPoint&inSR=4326&returnGeometry=false&f=json",
    "Census geocoder": "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=20%20E%20Main%20St%2C%20Ashland%2C%20OR&benchmark=Public_AR_Current&format=jsonp&callback=x",
}
NO_CORS_OK = {"Census geocoder"}       # read by JSONP, so no CORS header is needed

if __name__ == "__main__":
    res, bad = {}, []
    for name, url in FEEDS.items():
        t0 = time.time()
        try:
            r = requests.get(url, headers=ORIGIN, timeout=45); ms = int((time.time() - t0) * 1000)
            cors = bool(r.headers.get("Access-Control-Allow-Origin"))
            okk = r.status_code == 200 and (cors or name in NO_CORS_OK)
            res[name] = {"status": r.status_code, "ms": ms, "cors": cors, "ok": okk}
        except Exception as e:
            res[name] = {"status": None, "ms": int((time.time() - t0) * 1000), "cors": False, "ok": False, "error": str(e)[:120]}
        if not res[name]["ok"]: bad.append(name)
        print(f"  {'ok  ' if res[name]['ok'] else 'FAIL'} {name}: {res[name]['status']}, {res[name]['ms']} ms, CORS {res[name]['cors']}", flush=True)
    save_json("feed_status.json", {"checked": dt.datetime.now().isoformat(timespec="minutes"), "feeds": res, "failing": bad})
    print(f"{len(FEEDS) - len(bad)} of {len(FEEDS)} feeds ok" + (f"; failing: {', '.join(bad)}" if bad else ""))
