"""Shared paths and HTTP helper for the watershed data pull."""
import json, time, pathlib, requests

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA, BUILD = ROOT / "data", ROOT / "build"
DATA.mkdir(exist_ok=True)
UA = {"User-Agent": "watershed-sim-build/1.0"}

# Watershed definitions. outlet_comid filled by build step from the network.
SHEDS = {
    "rogue":   {"name": "Rogue River",   "huc": "171003", "wbd_layer": 3},
    "bear":    {"name": "Bear Creek",    "huc": "1710030801", "wbd_layer": 5},
    "ashland": {"name": "Ashland Creek", "huc": "171003080106", "wbd_layer": 6},
    "wagner":  {"name": "Wagner Creek",  "huc": "171003080108", "wbd_layer": 6},
    "applegate":  {"name": "Applegate River",    "huc": "17100309",   "wbd_layer": 4},
    "illinois":   {"name": "Illinois River",     "huc": "17100311",   "wbd_layer": 4},
    "littlebutte": {"name": "Little Butte Creek", "huc": "1710030708", "wbd_layer": 5},
    "evans":      {"name": "Evans Creek",        "huc": "1710030803", "wbd_layer": 5},
}

def get(url, params=None, tries=4, timeout=300, binary=False):
    import os
    h = dict(UA)
    # USGS Water Data API: 1,000 requests an hour per address without a key. A free key from
    # https://api.waterdata.usgs.gov/signup raises it; set it once with:  setx USGS_API_KEY "<key>"
    if "api.waterdata.usgs.gov" in url and os.environ.get("USGS_API_KEY"): h["X-Api-Key"] = os.environ["USGS_API_KEY"]
    for i in range(tries):
        try:
            r = requests.get(url, params=params, headers=h, timeout=timeout)
            if r.status_code == 429:          # over the hourly allowance: wait it out if it resets within 10 minutes
                wait = int(r.headers.get("Retry-After", "60"))
                if wait > 600: raise RuntimeError(f"USGS hourly request allowance used up; it resets in {wait // 60} minutes. Set USGS_API_KEY (see common.py) or run later.")
                print(f"  USGS allowance used up, waiting {wait} s", flush=True); time.sleep(wait + 1); continue
            r.raise_for_status()
            return r.content if binary else r.text
        except RuntimeError: raise
        except Exception as e:
            print(f"  retry {i+1}: {e}", flush=True)
            time.sleep(5 * (i + 1))
    raise RuntimeError(f"failed: {url}")

# USGS Water Data API (OGC API), v2.4: replaces WaterServices (iv, dv, stat, peak), which USGS shuts off Feb 22, 2027
OGC = "https://api.waterdata.usgs.gov/ogcapi/v0/collections"
def ogc(collection, **params):
    """All features' properties from one OGC collection, following 'next' links. Pass list values for several gauges."""
    q = {"f": "json", "limit": 50000}
    for k, v in params.items(): q[k] = ",".join(v) if isinstance(v, (list, tuple)) else v
    url, out = f"{OGC}/{collection}/items", []
    while url:
        js = json.loads(get(url, q)); q = None
        out += [dict(f["properties"], _xy=(f.get("geometry") or {}).get("coordinates")) for f in js.get("features", [])]
        url = next((l["href"] for l in js.get("links", []) if l.get("rel") == "next"), None)
    return out
from zoneinfo import ZoneInfo
PT = ZoneInfo("America/Los_Angeles")      # the old service gave local clock times
usgs_id = lambda p: p["monitoring_location_id"].replace("USGS-", "")

def save_json(name, obj):
    p = DATA / name
    p.write_text(json.dumps(obj), encoding="utf-8")
    print(f"  wrote {p.name} {p.stat().st_size/1e6:.2f} MB", flush=True)
    return p

def load_json(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))
