"""OWRD (Oregon Water Resources Department) stream gauges in the Rogue basin: station list and daily mean flow.
OWRD does not allow browser reads (no CORS header, tested 11 30 26), so these are used offline only:
the flow check (flow_test.py) and the monthly flow normals for streams with no gauge upstream (normals.py).
python fetch_owrd.py        station list + daily flow, then station details
python fetch_owrd.py meta   station details only (operator, drainage area)
  ->  data/owrd_gauges.json [{id, name, status, lat, lon, operator, da_sqmi}], data/owrd_daily.json {id: {"YYYY-MM-DD": cfs}}
Daily window: water years 1991-2025 (published and provisional values; 'estimated' kept)."""
import re, sys, html, time
from common import get, load_json, save_json

BASE = "https://apps.wrd.state.or.us/apps/sw/hydro_near_real_time/"
# Bear Creek irrigation diversions with OWRD daily records (python fetch_owrd.py canals -> data/owrd_canals.json)
CANALS = {"14356500": "Phoenix Canal at Talent", "14356600": "Phoenix Canal bypass to Bear Creek near Talent",
          "14358000": "Bear Creek Canal at Medford", "14352500": "Talent Lateral near Ashland",
          "14348500": "Ashland Lateral near Ashland", "14349500": "East Lateral near Ashland"}
def daily_mdf(sid):
    txt = get(BASE + f"hydro_download.aspx?station_nbr={sid}&start_date=10/1/1990%2012:00:00%20AM"
              "&end_date=9/30/2025%2012:00:00%20AM&dataset=MDF&format=tsv", timeout=180)
    d = {}
    for ln in txt.splitlines()[1:]:
        c = ln.split("\t")
        if len(c) < 3: continue
        try:
            q = float(c[2])
        except ValueError:
            continue
        mm, dd, yy = c[1].split("-")
        if q >= 0: d[f"{yy}-{mm}-{dd}"] = q
    return d
if "canals" in sys.argv:
    out = {}
    for sid, nm in CANALS.items():
        out[sid] = {"name": nm, "daily": daily_mdf(sid)}
        d = out[sid]["daily"]; print(sid, nm, len(d), "days", min(d) if d else "", max(d) if d else "")
    save_json("owrd_canals.json", out); sys.exit()
if "meta" not in sys.argv:
    kml = get(BASE + "near_real_time_gage_station_kml.aspx")
    usgs = {g["id"] for g in load_json("gauges.json")}
    SKIP = re.compile(r"\b(CN|CANAL|DITCH|FLUME|RES|LAKE|DIV|PIPELINE|SPILLWAY|POWERHOUSE|POWERPLANT|WASTEWAY|LAT|LATERAL|RACE|PUMP|DAM|OUTLET|HWY 101)\b")
    st = []
    for f in re.findall(r"<Folder>(.*?)</Folder>", kml, re.S):
        if "Rogue" not in re.search(r"<name>(.*?)</name>", f).group(1): continue
        for p in re.findall(r"<Placemark>(.*?)</Placemark>", f, re.S):
            name = html.unescape(re.search(r"<name>(.*?)</name>", p).group(1)).strip()
            d = html.unescape(re.search(r"<description>(.*?)</description>", p, re.S).group(1))
            m = re.search(r"Station Number: (\d+)", d)
            stream = re.split(r" (?:AB|BL|AT|NR|BLW|ABV|AND)\b", name)[0]          # skip canals, not creeks named after one
            if not m or m.group(1) in usgs or m.group(1).startswith("99") or SKIP.search(stream): continue
            lon, lat = map(float, re.search(r"<coordinates>([^<]+)", p).group(1).split(",")[:2])
            st.append({"id": m.group(1), "name": name, "status": re.search(r"Status: ([^<]+)", d).group(1).strip(), "lat": lat, "lon": lon})
    print(len(st), "candidate stream stations")
    daily = {}
    for s in st:
        url = (BASE + f"hydro_download.aspx?station_nbr={s['id']}&start_date=10/1/1990%2012:00:00%20AM"
               "&end_date=9/30/2025%2012:00:00%20AM&dataset=MDF&format=tsv")
        try:
            txt = get(url, timeout=180)
        except RuntimeError:
            print("  no answer", s["id"]); continue
        d = {}
        for ln in txt.splitlines()[1:]:
            c = ln.split("\t")
            if len(c) < 3: continue
            try:
                q = float(c[2])
            except ValueError:
                continue
            mm, dd, yy = c[1].split("-")
            if q >= 0: d[f"{yy}-{mm}-{dd}"] = q
        if d:
            daily[s["id"]] = d
        print(s["id"], s["name"][:45].ljust(45), len(d), "days", min(d) if d else "", max(d) if d else "", flush=True)
        time.sleep(0.5)
    st = [s for s in st if s["id"] in daily]
    save_json("owrd_daily.json", daily)
else:
    st = load_json("owrd_gauges.json")
for s in st:                                       # operator and drainage area from the station page
    t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", get(BASE + f"display_hydro_graph.aspx?station_nbr={s['id']}"))))
    op = re.search(r"Operator: (.*?) Status:", t); da = re.search(r"Drainage Area: ([\d.,]+)", t)
    s["operator"] = op.group(1).strip() if op else ""
    s["da_sqmi"] = float(da.group(1).replace(",", "")) if da else None
    print(s["id"], s["name"][:40].ljust(40), s["operator"], s["da_sqmi"], flush=True)
    time.sleep(0.3)
save_json("owrd_gauges.json", st)
