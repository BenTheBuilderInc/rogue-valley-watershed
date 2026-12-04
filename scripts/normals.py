"""Recent monthly flow normals at every stream gauge (USGS and OWRD), for the "typical month" mode and the flow check.
Each gauge is snapped to its NHDPlus V2 segment; its monthly normal is the mean of monthly mean flows over water years
1991-2020 (at least 10 years of a month; "win" lists the years actually used), or, where the record is shorter, every year with data in 1991-2025 (at least 4).
A month counts when it has 25 or more days of data. lb = ln(normal / EROM 1971-2000 monthly mean) at the gauge's segment.
python fetch_daily.py; python fetch_owrd.py; python normals.py  ->  data/normals.json"""
import json, math, re
from collections import defaultdict
from shapely.geometry import shape, Point
from common import DATA, load_json

fl = load_json("flowlines_171003.geojson")["features"]
TERM = next(f for f in fl if f["properties"]["gnis_name"] == "Rogue River" and f["properties"]["terminalfl"] == 1)["properties"]["terminalpa"]
segs = {f["properties"]["hydroseq"]: f for f in fl if f["properties"]["terminalpa"] == TERM and f.get("geometry")}
P = lambda h: segs[h]["properties"]
lines = {h: shape(segs[h]["geometry"]) for h in segs}
ABBR = {"CR": "CREEK", "R": "RIVER", "FK": "FORK", "S": "SOUTH", "N": "NORTH", "E": "EAST", "W": "WEST", "M": "MIDDLE",
        "BR": "BRANCH", "LT": "LITTLE"}
def stream_of(name):
    s = re.split(r" (?:AB|BL|AT|NR|BLW|ABV|ABOVE|BELOW|NEAR|AND)\b|,", name.upper())[0]
    return " ".join(ABBR.get(w, w) for w in s.replace(".", "").split())
def norm(n): return " ".join((n or "").upper().replace(".", "").split())

def snap(g):
    """USGS: drainage-area match (same rule as build_data.py). OWRD: nearest segment whose name matches the station's
    stream (drainage area breaks ties when OWRD lists one)."""
    pt = Point(g["lon"], g["lat"]); best = None
    want = stream_of(g["name"]) if g["src"] == "OWRD" else None
    for h, ln in lines.items():
        d = ln.distance(pt)
        if d > 0.012: continue
        if want is not None:
            nm = norm(P(h)["gnis_name"])
            if not nm or not (nm == want or nm.endswith(" " + want) or want.endswith(" " + nm) or nm.replace("SOUTH FORK ", "S FORK ") == want): continue
            sc = d * 100 + (nm != want) * 5 + (abs(math.log((P(h)["totdasqkm"] or 1e-6) / (g["da_sqmi"] * 2.58999))) if g.get("da_sqmi") else 0)
        else:
            sc = abs(math.log((P(h)["totdasqkm"] or 1e-6) / (g["da_sqmi"] * 2.58999))) + d * 100
        if best is None or sc < best[0]: best = (sc, h, d)
    return best

def monthly(daily):
    by = defaultdict(list)
    for day, q in daily.items():
        y, m = int(day[:4]), int(day[5:7])
        by[(y + (m >= 10), m)].append(q)                       # water year
    return {k: sum(v) / len(v) for k, v in by.items() if len(v) >= 25}

def normals(daily):
    mm = monthly(daily); out, win = [None] * 12, [None] * 12
    for m in range(1, 13):
        a = sorted((wy, v) for (wy, mo), v in mm.items() if mo == m and 1991 <= wy <= 2020)
        if len(a) >= 10: out[m - 1] = sum(v for _, v in a) / len(a); win[m - 1] = f"{a[0][0]}-{a[-1][0]}"; continue
        b = sorted((wy, v) for (wy, mo), v in mm.items() if mo == m and 1991 <= wy <= 2025)
        if len(b) >= 4: out[m - 1] = sum(v for _, v in b) / len(b); win[m - 1] = f"{b[0][0]}-{b[-1][0]}"
    return out, win

if __name__ == "__main__":
    usgs = [dict(g, src="USGS") for g in load_json("gauges.json")]
    owrd = [dict(g, src="OWRD") for g in load_json("owrd_gauges.json")]
    daily = load_json("daily_flow.json"); daily.update(load_json("owrd_daily.json"))
    nodes = []
    for g in usgs + owrd:
        b = snap(g)
        if not b:
            print("  not snapped", g["src"], g["id"], g["name"]); continue
        h = b[1]; N, win = normals(daily.get(g["id"], {}))
        E = [P(h)[f"qe_{m:02d}"] or 0 for m in range(1, 13)]
        rat = sorted(n / e for n, e in zip(N, E) if n and e > 0)
        if rat and rat[len(rat) // 2] < 0.1 and P(h)["totdasqkm"] > 1000:    # a big river reading under a tenth of EROM all year: not a main-stem record
            print("  dropped (not a main-stem flow record)", g["id"], g["name"]); continue
        lb = [round(math.log(n / e), 3) if n and n > 0 and e > 0 else None for n, e in zip(N, E)]
        nodes.append({"id": g["id"], "src": g["src"], "name": g["name"], "op": g.get("operator", "USGS" if g["src"] == "USGS" else ""),
                      "lat": g["lat"], "lon": g["lon"], "seg": h, "da_km2": round(P(h)["totdasqkm"], 1),
                      "segName": P(h)["gnis_name"], "km": round(b[2] * 111, 2), "N": [round(x, 2) if x else None for x in N],
                      "E": [round(x, 2) for x in E], "lb": lb, "win": sorted(set(w for w in win if w))})
        n = nodes[-1]
        print(f"{n['src']} {n['id']} {n['name'][:38]:38} -> {n['segName'] or '-':24} {n['da_km2']:8.1f} km2 {n['km']:.2f} km  "
              f"{n['win']}  Jul {n['N'][6]} vs EROM {n['E'][6]}")
    (DATA / "normals.json").write_text(json.dumps({"made": "water years 1991-2020 (shorter records: 1991-2025)", "nodes": nodes}, indent=0))
    print(len(nodes), "gauges with normals")
