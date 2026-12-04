"""Station lists and normals for the live conditions layers.
- Snowpack: NRCS SNOTEL stations (AWDB REST). The page reads snow water (WTEQ), depth (SNWD) and water-year
  precipitation (PREC) live, with AWDB's own medians.
- Reservoirs: AWDB reservoir stations with capacity. AWDB returns no median for reservoir storage, so the
  1991-2020 median storage for each calendar day is worked out here from AWDB's daily history.
- Rain: NOAA MRMS radar QPE image service; legend colors read here so the page can show a key.
Writes data/conditions.json.   python fetch_conditions.py"""
import json, io, base64, statistics
from PIL import Image
from common import get, save_json

AWDB = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1"
MRMS = "https://mapservices.weather.noaa.gov/raster/rest/services/obs/mrms_qpe/ImageServer"
X0, Y0, X1, Y1 = -124.6, 41.8, -121.9, 43.25
USGS_LAKE = {"Lost": "14335040", "Applegate": "14361900"}     # USGS lake-level sites, read live by the page

def stations():
    txt = get(f"{AWDB}/stations", {"stationTriplets": "*:OR:SNTL,*:CA:SNTL,*:OR:BOR,*:CA:BOR",
                                    "returnReservoirMetadata": "true", "returnForecastPointMetadata": "false"})
    out = []
    for s in json.loads(txt):
        if not (X0 <= s["longitude"] <= X1 and Y0 <= s["latitude"] <= Y1): continue
        if s.get("endDate", "2100")[:4] < "2026": continue
        if s["networkCode"] == "BOR" and not s.get("reservoirMetadata"): continue
        out.append(s)
    return out

def resc_median(triplet):
    txt = get(f"{AWDB}/data", {"stationTriplets": triplet, "elements": "RESC", "duration": "DAILY",
                               "beginDate": "1991-10-01", "endDate": "2020-09-30", "returnFlags": "false"})
    by = {}
    for el in json.loads(txt)[0].get("data", []):
        for v in el["values"]:
            if v.get("value") is not None: by.setdefault(v["date"][5:10], []).append(v["value"])
    days = []
    for m, nd in zip(range(1, 13), [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]):
        for d in range(1, nd + 1):
            vals = by.get(f"{m:02d}-{d:02d}") or by.get(f"{m:02d}-{d-1:02d}") or []
            days.append(round(statistics.median(vals)) if len(vals) >= 10 else None)
    return days, min((len(v) for v in by.values()), default=0)

def median_by_day(by, need):
    days = []
    for m, nd in zip(range(1, 13), [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]):
        for d in range(1, nd + 1):
            vals = by.get(f"{m:02d}-{d:02d}") or by.get(f"{m:02d}-{d-1:02d}") or []
            days.append(round(statistics.median(vals), 1) if len(vals) >= need else None)
    return days

RISE = "https://data.usbr.gov/rise/api/result"
def rise_median(item):
    """Reclamation RISE daily storage, 1991-2020 median by calendar day (RISE pages at 10,000 rows)."""
    by, page = {}, 1
    while True:
        j = json.loads(get(RISE, {"itemId": item, "dateTime[after]": "1991-10-01", "dateTime[before]": "2020-10-01",
                                  "itemsPerPage": 10000, "page": page}))
        for r in j["data"]:
            a = r["attributes"]
            if a.get("result") is not None: by.setdefault(a["dateTime"][5:10], []).append(float(a["result"]))
        if page * 10000 >= j["meta"]["totalItems"]: break
        page += 1
    return [None if v is None else round(v) for v in median_by_day(by, 10)], min((len(v) for v in by.values()), default=0)

OWRD = "https://apps.wrd.state.or.us/apps/sw/hydro_near_real_time/hydro_download.aspx"
def owrd(station, dataset, col):
    txt = get(OWRD, {"station_nbr": station, "start_date": "1/1/1991", "end_date": __import__("datetime").date.today().strftime("%m/%d/%Y"),
                     "dataset": dataset, "format": "tsv"}, binary=True).decode("utf-8-sig")
    out = {}
    for ln in txt.splitlines()[1:]:
        p = ln.split("\t")
        if len(p) > 2 and p[2].strip(): out[p[1]] = float(p[2])
    return out

def willow():
    """Willow Lake (OWRD 14335240). OWRD sends no CORS header, so the page cannot read it live: snapshot at build time.
    Full = 3,017 ft (Medford Water); volume at that level read from OWRD's own stage and volume pairs."""
    vol, stg = owrd("14335240", "Midnight_Volume", 2), owrd("14335240", "Midnight_Stage", 2)
    pairs = sorted((stg[d], vol[d]) for d in vol if d in stg)
    lo = max((p for p in pairs if p[0] <= 3017), key=lambda p: p[0]); hi = min((p for p in pairs if p[0] >= 3017), key=lambda p: p[0])
    full = lo[1] if hi[0] == lo[0] else lo[1] + (hi[1] - lo[1]) * (3017 - lo[0]) / (hi[0] - lo[0])
    by = {}
    for d, v in vol.items(): by.setdefault(f"{d[:2]}-{d[3:5]}", []).append(v)
    last = max(vol, key=lambda d: (d[6:], d[:5]))
    yrs = min((len(v) for v in by.values()), default=0)
    return {"id": "OWRD:14335240", "name": "Willow Lake", "lat": 42.47296, "lon": -122.44826, "elev": 3017, "huc": "",
            "src": "owrd", "usable": round(full, -1), "cap": round(full, -1),
            "med": [None if v is None else round(v) for v in median_by_day(by, 8)], "medYears": yrs,
            "snap": {"v": vol[last], "date": f"{last[6:]}-{last[:2]}-{last[3:5]}", "stage": stg.get(last)},
            "note": "Medford Water. Oregon Water Resources Department data, which this page cannot read live: this is a snapshot from the build date. Full is 3,017 ft (Medford Water); the volume at full is read from OWRD's stage and volume record."}

def usgs_level_median(site):
    """USGS daily lake level (62614), 1991-2020 median by calendar day. USGS publishes no daily statistics for these sites."""
    from common import ogc
    by = {}
    for p in ogc("daily", monitoring_location_id=f"USGS-{site}", parameter_code="62614", time="1991-10-01/2020-09-30"):
        try: v = float(p["value"])
        except (TypeError, ValueError): continue
        if v > 0: by.setdefault(p["time"][5:10], []).append(v)
    return median_by_day(by, 10), min((len(v) for v in by.values()), default=0)

def mrms_legend(fn):
    rr = json.dumps({"rasterFunction": fn})
    lg = json.loads(get(f"{MRMS}/legend", {"renderingRule": rr, "f": "json"}))["layers"][0]["legend"]
    out = []
    for e in lg:
        im = Image.open(io.BytesIO(base64.b64decode(e["imageData"]))).convert("RGBA")
        r, g, b, a = im.getpixel((im.width // 2, im.height // 2))
        out.append({"t": e["label"].replace(" (inches)", ""), "c": f"#{r:02x}{g:02x}{b:02x}"})
    return out

if __name__ == "__main__":
    st = stations()
    snow, res = [], []
    for s in st:
        base = {"id": s["stationTriplet"], "name": s["name"], "lat": s["latitude"], "lon": s["longitude"],
                "elev": round(s["elevation"]), "huc": s.get("huc", "")}
        if s["networkCode"] == "SNTL":
            snow.append(base)
        else:
            md = s["reservoirMetadata"]
            days, yrs = resc_median(s["stationTriplet"])
            base.update(cap=md.get("capacity"), usable=md.get("usableCapacity") or md.get("capacity"), med=days, medYears=yrs)
            lvl = USGS_LAKE.get(s["name"].split(" ")[0])
            if lvl:        # second, independent reading: USGS lake level
                lm, ly = usgs_level_median(lvl)
                base.update(usgs=lvl, lvlMed=lm, lvlYears=ly)
            res.append(base)
            print(f"  reservoir {s['name']}: usable {base['usable']} af, median from {yrs}+ years", flush=True)
    # Agate Reservoir is not in AWDB: Reclamation RISE. RISE answers scripts but refuses browsers (403 from Chrome and Edge,
    # tested 11 30 26), so the page shows a snapshot from the build date. Capacity: usbr.gov/projects/index.php?id=20
    am, ay = rise_median(129059)
    import datetime as _dt
    j = json.loads(get(RISE, {"itemId": 129059, "dateTime[after]": (_dt.date.today() - _dt.timedelta(days=10)).isoformat(), "itemsPerPage": 50}))
    last = max((r["attributes"] for r in j["data"] if r["attributes"].get("result") is not None), key=lambda a: a["dateTime"])
    res.append({"id": "RISE:129059", "name": "Agate Reservoir", "lat": 42.415, "lon": -122.77222, "elev": 1486, "huc": "",
                "src": "rise", "cap": 4800, "usable": 4780, "med": am, "medYears": ay,
                "snap": {"v": float(last["result"]), "date": last["dateTime"][:10]},
                "note": "Bureau of Reclamation RISE data, which this page cannot read live: snapshot from the build date. Capacity from Reclamation (4,780 af active)."})
    print(f"  Agate: median from {ay}+ years", flush=True)
    w = willow(); res.append(w)
    print(f"  Willow: full {w['usable']} af, snapshot {w['snap']}, median from {w['medYears']}+ years", flush=True)
    print(f"  {len(snow)} SNOTEL stations, {len(res)} reservoirs", flush=True)
    save_json("conditions.json", {"snow": snow, "res": res, "rainLegend": {"24": mrms_legend("rft_24hr"), "72": mrms_legend("rft_72hr")}})
