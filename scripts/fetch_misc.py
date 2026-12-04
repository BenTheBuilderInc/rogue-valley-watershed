"""Pull WBD boundaries, USGS gauge sites + daily median stats, and 3DEP DEMs.
Run: python -I fetch_misc.py [wbd] [gauges] [dem]"""
import json, sys, io
from common import get, save_json, load_json, DATA, SHEDS

WBD = "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/{}/query"
NWIS = "https://waterservices.usgs.gov/nwis"
DEM = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
HUC8 = "17100307,17100308,17100309,17100310,17100311"

def wbd():
    from shapely.geometry import shape, mapping
    from shapely.ops import unary_union
    for k, s in SHEDS.items():
        if k == "rogue":   # HUC6 171003 is Southern Oregon Coastal; the Rogue is these five HUC8s
            where, fld, layer = "huc8 IN ('" + HUC8.replace(",", "','") + "')", "huc8", 4
        else:
            fld = f"huc{len(s['huc'])}"; where, layer = f"{fld}='{s['huc']}'", s["wbd_layer"]
        txt = get(WBD.format(layer), {"where": where, "outFields": f"{fld},name,areasqkm",
                                      "f": "geojson", "outSR": 4326, "geometryPrecision": 5})
        fc = json.loads(txt)
        for f in fc["features"]:
            print(k, f["properties"], flush=True)
        if len(fc["features"]) > 1:
            u = unary_union([shape(f["geometry"]) for f in fc["features"]]).buffer(0)
            area = sum(f["properties"]["areasqkm"] for f in fc["features"])
            fc = {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": mapping(u),
                  "properties": {"name": s["name"], "areasqkm": round(area, 1), "huc": HUC8}}]}
        save_json(f"wbd_{k}.geojson", fc)

def parse_rdb(txt):
    lines = [l for l in txt.splitlines() if l and not l.startswith("#")]
    hdr = lines[0].split("\t")
    return [dict(zip(hdr, l.split("\t"))) for l in lines[2:]]

def gauges():
    """v2.4: USGS Water Data API. Active discharge gauges (instantaneous 00060 series with data in the last 3 years) in the
    Rogue HUC8s, and each gauge's daily median by calendar date, worked out from its approved daily means (USGS's daily
    statistics service is retired; checked 12 3 26 against USGS's own medians: median difference 0.0% to 0.9%)."""
    import datetime as _dt, statistics as _st
    from common import ogc
    # active = an instantaneous discharge series with data in the last 3 years: a gauge that stopped recently (Rogue above
    # Prospect, June 2024) still matters, because its records set typical-month flows; live mode skips it when it has no reading
    recent = (_dt.datetime.utcnow() - _dt.timedelta(days=3 * 365)).isoformat()
    # each gauge's daily-median period as USGS's retired statistics service used it (saved in gauges.json before 12 3 26),
    # e.g. South Fork Rogue 1950 on, after its diversion began; new gauges use their whole approved record
    prev = {g["id"]: g.get("p50_years", "") for g in (load_json("gauges.json") if (DATA / "gauges.json").exists() else [])}
    # stream sites in the Rogue's bounding box first (a few requests), then their discharge series (one request)
    sites = [m["id"] for m in ogc("monitoring-locations", bbox="-124.6,41.8,-122.0,43.1", site_type_code="ST")
             if (m.get("hydrologic_unit_code") or "")[:8] in HUC8.split(",") and m["id"].startswith("USGS-")]
    ts = []
    for k in range(0, len(sites), 150):      # keep each URL a sensible length
        ts += [t for t in ogc("time-series-metadata", monitoring_location_id=sites[k:k + 150], parameter_code="00060", statistic_id="00011")
               if (t.get("end_utc") or "") >= recent and t.get("primary") == "Primary"]
    ids = sorted({t["monitoring_location_id"] for t in ts})
    out = []
    for ml in ogc("monitoring-locations", id=ids):
        if ml.get("site_type_code") != "ST": continue
        g = {"id": ml["monitoring_location_number"], "name": ml["monitoring_location_name"], "lat": ml["_xy"][1], "lon": ml["_xy"][0], "da_sqmi": float(ml.get("drainage_area") or 0)}
        by = {}
        for p in ogc("daily", monitoring_location_id=ml["id"], parameter_code="00060", statistic_id="00003"):
            try: v = float(p["value"])
            except (TypeError, ValueError): continue
            y0, y1 = (prev.get(ml["monitoring_location_number"]) or "0-9999").split("-")
            if p.get("approval_status") == "Approved" and v >= 0 and y0 <= p["time"][:4] <= y1: by.setdefault(p["time"][5:10], []).append((p["time"][:4], v))
        g["p50"] = {k: round(_st.median(v for _, v in a), 2) for k, a in by.items() if len(a) >= 5}
        yrs = [y for a in by.values() for y, _ in a]
        g["p50_years"] = f"{min(yrs)}-{max(yrs)}" if yrs else ""
        out.append(g); print(f"  {g['id']} {g['name']} da={g['da_sqmi']} p50 days={len(g['p50'])} {g['p50_years']}", flush=True)
    return out

def gauges_legacy():
    sites = parse_rdb(get(f"{NWIS}/site/", {"format": "rdb", "huc": HUC8, "parameterCd": "00060",
                                             "siteStatus": "active", "hasDataTypeCd": "iv", "siteType": "ST",
                                             "siteOutput": "expanded"}))
    out = []
    for s in sites:
        out.append({"id": s["site_no"], "name": s["station_nm"], "lat": float(s["dec_lat_va"]),
                    "lon": float(s["dec_long_va"]), "da_sqmi": float(s["drain_area_va"] or 0)})
    print(f"  {len(out)} active iv discharge sites", flush=True)
    # daily median (p50) by day of year, for "vs normal"
    for g in out:
        try:
            rows = parse_rdb(get(f"{NWIS}/stat/", {"format": "rdb", "sites": g["id"], "statReportType": "daily",
                                                    "statTypeCd": "p50", "parameterCd": "00060"}))
            med = {}
            for r in rows:
                if r.get("p50_va"):
                    med[f"{int(r['month_nu']):02d}-{int(r['day_nu']):02d}"] = float(r["p50_va"])
            g["p50"] = med
            g["p50_years"] = f"{rows[0].get('begin_yr')}-{rows[0].get('end_yr')}" if rows else ""
        except Exception as e:
            g["p50"] = {}
            print("  no stats", g["id"], e)
        print(f"  {g['id']} {g['name']} da={g['da_sqmi']} p50 days={len(g['p50'])} {g.get('p50_years')}", flush=True)
    save_json("gauges.json", out)

def dem():
    from PIL import Image
    import numpy as np
    from shapely.geometry import shape
    sizes = {"rogue": 1600, "bear": 1200, "ashland": 900, "wagner": 900, "applegate": 1300, "illinois": 1300, "littlebutte": 1200, "evans": 1100}
    only = [a for a in sys.argv[1:] if a in SHEDS] or list(SHEDS)
    for k in only:
        fc = load_json(f"wbd_{k}.geojson")
        g = shape(fc["features"][0]["geometry"])
        x0, y0, x1, y1 = g.bounds
        mx, my = (x1 - x0) * 0.06, (y1 - y0) * 0.06
        x0, y0, x1, y1 = x0 - mx, y0 - my, x1 + mx, y1 + my
        # v2.4: the image service keeps pixels square in degrees, so ask for an image with the frame's shape in degrees;
        # before v2.4 the shape was square in metres and the service widened the latitude range by 34 to 35% (see
        # build_data.fit_dem, which corrects grids fetched the old way)
        n = sizes[k]; dx, dy = x1 - x0, y1 - y0
        W, H = (n, max(2, round(n * dy / dx))) if dx >= dy else (max(2, round(n * dx / dy)), n)
        prm = {"bbox": f"{x0},{y0},{x1},{y1}", "bboxSR": 4326, "imageSR": 4326, "size": f"{W},{H}",
               "format": "tiff", "pixelType": "F32", "interpolation": "RSP_BilinearInterpolation"}
        ext = json.loads(get(DEM, dict(prm, f="json")))["extent"]       # the extent the service will actually return
        raw = get(DEM, dict(prm, f="image"), binary=True)
        a = np.array(Image.open(io.BytesIO(raw)), dtype=np.float32)
        a[(a < -100) | (a > 5000) | ~np.isfinite(a)] = 0   # nodata (ocean) to sea level
        np.save(DATA / f"dem_{k}.npy", a)
        (DATA / f"dem_{k}.json").write_text(json.dumps({"bbox": [x0, y0, x1, y1], "w": W, "h": H,
                                                         "extent": [ext["xmin"], ext["ymin"], ext["xmax"], ext["ymax"]],
                                                         "min": float(a.min()), "max": float(a.max())}))
        print(f"  dem {k} {W}x{H} {a.min():.0f}-{a.max():.0f} m", flush=True)

if __name__ == "__main__":
    steps = [a for a in sys.argv[1:] if a in ("wbd", "gauges", "dem")] or ["wbd", "gauges", "dem"]
    for s in steps:
        print("==", s, flush=True)
        globals()[s]()
