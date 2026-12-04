"""Climate normals and long-term trends.
- PRISM 1991-2020 normals, 4 km: annual precipitation and mean temperature (PRISM Climate Group, Oregon State University).
  Cut to the Rogue area and saved as a small grid; build_data.py resamples it for each page.
- Snowpack trend: April 1 snow water equivalent at each SNOTEL station (NRCS AWDB daily data).
- Streamflow trend: water-year mean flow and August mean flow at long-record gauges (USGS annual and monthly statistics).
  Trend = Theil-Sen slope; significance = Mann-Kendall test (two-sided p, normal approximation without tie correction).
Writes data/climate.json.   python fetch_climate.py"""
import io, json, math, zipfile, statistics, datetime as dt
import numpy as np
from common import get, DATA, save_json

X0, Y0, X1, Y1 = -124.7, 41.7, -121.8, 43.35

def prism(var):
    raw = get(f"https://services.nacse.org/prism/data/get/normals/us/4km/{var}/14", binary=True)
    z = zipfile.ZipFile(io.BytesIO(raw))
    names = z.namelist()
    tif = next((n for n in names if n.lower().endswith(".tif")), None)
    bil = next((n for n in names if n.lower().endswith(".bil")), None)
    if tif:
        from PIL import Image
        im = Image.open(io.BytesIO(z.read(tif))); a = np.array(im, dtype=np.float32)
        tags = im.tag_v2; sc = tags.get(33550); tp = tags.get(33922)
        x0, y0, dx, dy = tp[3], tp[4], sc[0], sc[1]
    else:
        hdr = dict(l.split()[:2] for l in z.read(bil[:-4] + ".hdr").decode().splitlines() if len(l.split()) >= 2)
        nr, nc = int(hdr["NROWS"]), int(hdr["NCOLS"]); dx = dy = float(hdr["XDIM"]); x0 = float(hdr["ULXMAP"]) - dx / 2; y0 = float(hdr["ULYMAP"]) + dy / 2
        a = np.frombuffer(z.read(bil), dtype="<f4").reshape(nr, nc).astype(np.float32)
    c0, c1 = int((X0 - x0) / dx), int((X1 - x0) / dx) + 1; r0, r1 = int((y0 - Y1) / dy), int((y0 - Y0) / dy) + 1
    sub = a[r0:r1, c0:c1]; sub = np.where(sub < -9000, np.nan, sub)
    print(f"  PRISM {var}: {names[:3]}, cut {sub.shape}, range {np.nanmin(sub):.1f} to {np.nanmax(sub):.1f}", flush=True)
    return {"x0": x0 + c0 * dx, "y1": y0 - r0 * dy, "dx": dx, "dy": dy, "w": sub.shape[1], "h": sub.shape[0],
            "v": [None if np.isnan(v) else round(float(v), 1) for v in sub.ravel()]}

def theil_sen(xs, ys):
    sl = sorted((ys[j] - ys[i]) / (xs[j] - xs[i]) for i in range(len(xs)) for j in range(i + 1, len(xs)) if xs[j] != xs[i])
    return statistics.median(sl) if sl else 0

def mann_kendall(ys):
    n = len(ys); s = sum((ys[j] > ys[i]) - (ys[j] < ys[i]) for i in range(n) for j in range(i + 1, n))
    var = n * (n - 1) * (2 * n + 5) / 18
    z = (s - 1) / math.sqrt(var) if s > 0 else (s + 1) / math.sqrt(var) if s < 0 else 0
    return 2 * (1 - 0.5 * (1 + math.erf(abs(z) / math.sqrt(2))))

def trend(series):
    xs = sorted(series); ys = [series[x] for x in xs]
    if len(xs) < 20: return None
    s = theil_sen(xs, ys); mean = statistics.mean(ys)
    return {"n": len(xs), "years": [xs[0], xs[-1]], "slope_per_decade": round(s * 10, 3), "pct_per_decade": round(100 * s * 10 / mean, 1) if mean else None,
            "mean": round(mean, 2), "p": round(mann_kendall(ys), 3)}

def snow_trends():
    cond = json.loads((DATA / "conditions.json").read_text(encoding="utf-8"))
    out = {}
    for s in cond["snow"]:
        j = json.loads(get("https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data", {"stationTriplets": s["id"], "elements": "WTEQ", "duration": "DAILY",
                                                                                          "beginDate": "1979-04-01", "endDate": f"{dt.date.today().year}-04-02", "returnFlags": "false"}))
        ser = {}
        for el in j[0].get("data", []):
            for v in el["values"]:
                if v["date"][5:10] == "04-01" and v.get("value") is not None: ser[int(v["date"][:4])] = v["value"]
        t = trend(ser)
        if t: out[s["id"]] = dict(t, name=s["name"]); print(f"  snow {s['name']}: {t}", flush=True)
    return out

GAUGES = {"14328000": "Rogue River above Prospect", "14338000": "Elk Creek near Trail", "14353000": "West Fork Ashland Creek",
          "14357500": "Bear Creek at Medford", "14377100": "Illinois River near Kerby", "14359000": "Rogue River at Raygold", "14361500": "Rogue River at Grants Pass"}

def flow_trends():
    out = {}
    for sid, nm in GAUGES.items():
        # v2.4: monthly means worked out from USGS daily values (the monthly statistics service is retired); a month counts
        # only when every day has a value, as USGS's own monthly statistics required
        from common import ogc
        import calendar
        dd = {}
        for p in ogc("daily", monitoring_location_id=f"USGS-{sid}", parameter_code="00060", statistic_id="00003"):
            try: dd.setdefault((int(p["time"][:4]), int(p["time"][5:7])), []).append(float(p["value"]))
            except (TypeError, ValueError): pass
        mon = {k: statistics.mean(v) for k, v in dd.items() if len(v) == calendar.monthrange(*k)[1]}
        wy = {}
        for (y, m), v in mon.items(): wy.setdefault(y + (1 if m >= 10 else 0), []).append(v)
        annual = {y: statistics.mean(v) for y, v in wy.items() if len(v) == 12 and y >= 1950}
        aug = {y: v for (y, m), v in mon.items() if m == 8 and y >= 1950}
        t1, t2 = trend(annual), trend(aug)
        if t1 or t2: out[sid] = {"name": nm, "annual": t1, "august": t2}; print(f"  flow {nm}: annual {t1} aug {t2}", flush=True)
    return out

if __name__ == "__main__":
    res = {"made": dt.date.today().isoformat(), "ppt": prism("ppt"), "tmean": prism("tmean"), "snow": snow_trends(), "flow": flow_trends()}
    save_json("climate.json", res)
