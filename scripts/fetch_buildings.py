"""Building footprints for every page: download USA Structures (FEMA / ORNL, CC BY 4.0) for the Rogue page frame, which
holds every other page's frame, then cut simplified, quantized side-file tiles per page.
License and source notes: data/buildings_license 12 4 26.md (checked 12 4 26).

  python fetch_buildings.py            download (if missing) + tiles for all 8 pages
  python fetch_buildings.py fetch      download only (data/buildings_raw/usa_structures_rogue_frame.json)
  python fetch_buildings.py tiles      tiles only, from the raw download

Raw download (data/, kept out of the public copy): [[objectid, occ_cls, prim_occ, sqm, height_or_null, rings], ...],
rings = list of [[lon, lat], ...] at 6 decimals (about 0.1 m).

Tiles: build/buildings/<key>/<ix>_<iy>.json and build/buildings/<key>/index.json.
 Page meters: x = u * wkm * 1000 east, y = v * hkm * 1000 south, with u, v the page's own (lon - x0)/(x1 - x0) and
 (y1 - lat)/(y1 - y0), as build_data.py uses. Tile (ix, iy) covers x in [ix*T, ix*T+T), y in [iy*T, iy*T+T), T = tile_m;
 a building goes in the tile holding its first vertex. Tile file: {"t":[ix,iy],"b":[[h_dm, cls, x, y, dx, dy, dx, dy, ...], ...]}
 x, y = first vertex in units of q meters from the tile corner, then deltas; outer ring only, not closed, holes dropped.
 h_dm = height in decimeters (estimated, see est_height). cls = index into index.json "classes".
"""
import json, math, sys, gzip, pathlib, time, requests
from concurrent.futures import ThreadPoolExecutor
from common import ROOT, DATA, UA

URL = "https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services/USA_Structures_View/FeatureServer/0/query"
RAW = DATA / "buildings_raw" / "usa_structures_rogue_frame.json"
OUT = ROOT / "build" / "buildings"
KEYS = ["rogue", "bear", "ashland", "wagner", "applegate", "illinois", "littlebutte", "evans"]
FRAME = (-124.571, 41.805, -121.998, 43.210)       # Rogue page bbox, rounded out; holds every page's frame
CLASSES = ["Residential", "Commercial", "Industrial", "Government", "Education", "Assembly", "Agriculture",
           "Utility and Misc", "Unclassified"]
Q = 0.5                                            # coordinate step, meters
SIMPLIFY = 0.75                                    # Douglas-Peucker tolerance, meters
ATTRIB = ("Building footprints: USA Structures, FEMA Geospatial Response Office and Oak Ridge National Laboratory (ORNL), "
          "CC BY 4.0. Simplified and quantized; heights estimated from building use and size.")


def post(params, tries=5):
    for i in range(tries):
        try:
            r = requests.post(URL, data=params, headers=UA, timeout=300)
            r.raise_for_status(); d = r.json()
            if "error" in d: raise RuntimeError(d["error"])
            return d
        except Exception as e:
            print(f"  retry {i+1}: {e}", flush=True); time.sleep(5 * (i + 1))
    raise RuntimeError("USA Structures query failed")


def fetch():
    box = json.dumps({"xmin": FRAME[0], "ymin": FRAME[1], "xmax": FRAME[2], "ymax": FRAME[3], "spatialReference": {"wkid": 4326}})
    ids = post({"where": "1=1", "geometry": box, "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                "spatialRel": "esriSpatialRelIntersects", "returnIdsOnly": "true", "f": "json"})["objectIds"]
    ids.sort(); print(f"  {len(ids)} structures in the Rogue frame", flush=True)
    chunks = [ids[k:k + 1000] for k in range(0, len(ids), 1000)]

    def one(ch):
        d = post({"objectIds": ",".join(map(str, ch)), "outFields": "OBJECTID,OCC_CLS,PRIM_OCC,SQMETERS,HEIGHT",
                  "returnGeometry": "true", "outSR": 4326, "geometryPrecision": 6, "f": "json"})
        return [[f["attributes"]["OBJECTID"], f["attributes"]["OCC_CLS"], f["attributes"]["PRIM_OCC"],
                 f["attributes"]["SQMETERS"], f["attributes"]["HEIGHT"], f["geometry"]["rings"]]
                for f in d["features"] if f.get("geometry")]
    rows = []
    with ThreadPoolExecutor(4) as ex:
        for n, part in enumerate(ex.map(one, chunks)):
            rows += part
            if n % 20 == 0: print(f"  {len(rows)} read", flush=True)
    RAW.parent.mkdir(exist_ok=True)
    RAW.write_text(json.dumps(rows, separators=(",", ":")), encoding="utf-8")
    print(f"  wrote {RAW.name} {RAW.stat().st_size/1e6:.1f} MB, {len(rows)} structures", flush=True)


def est_height(occ, prim, sqm, height):
    """Meters. USA Structures HEIGHT when given (empty in Oregon as of 12 4 26); else an estimate from use and footprint
    area: storeys x 3 m plus 1.5 m of roof for homes, typical wall heights for the rest. Not measured."""
    if height and height > 0: return float(height)
    prim = (prim or "").lower(); a = sqm or 0
    if occ == "Residential":
        if "manufactured" in prim or "mobile" in prim: return 4.0
        if "multi" in prim or "apartment" in prim or "group" in prim or "nursing" in prim or "dormitor" in prim or "lodging" in prim:
            st = 2 if a < 600 else 3 if a < 2500 else 4
        else: st = 1 if a < 180 else 2
        return st * 3.0 + 1.5
    if occ in ("Commercial", "Industrial"):
        if "hospital" in prim: return 15.0
        if "parking" in prim: return 10.0
        return 5.0 if a < 1000 else 7.0 if a < 5000 else 9.0 if a < 20000 else 11.0
    if occ in ("Government", "Education", "Assembly"):
        return 6.0 if a < 2000 else 9.0 if a < 8000 else 12.0
    if occ == "Agriculture": return 5.0 if a < 500 else 7.0
    return 4.0


def page_meta(key):
    d = json.loads((ROOT / "build" / f"data_{key}.json").read_text(encoding="utf-8"))
    return d["bbox"], d["wkm"], d["hkm"]


def simplify_ring(pts, tol):
    from shapely.geometry import Polygon
    try:
        p = Polygon(pts)
        if not p.is_valid: p = p.buffer(0)
        s = p.simplify(tol, preserve_topology=True)
        if s.geom_type == "MultiPolygon": s = max(s.geoms, key=lambda g: g.area)
        if s.is_empty or s.geom_type != "Polygon": return None
        c = list(s.exterior.coords)[:-1]
        return c if len(c) >= 3 else None
    except Exception:
        return None


def tiles(key, rows):
    (x0, y0, x1, y1), wkm, hkm = page_meta(key)
    W, H = wkm * 1000, hkm * 1000
    T = 1000 if max(W, H) <= 100000 else 2000          # Rogue frame (211 x 155 km): 2 km tiles, others 1 km
    out = OUT / key; out.mkdir(parents=True, exist_ok=True)
    cls_ix = {c: i for i, c in enumerate(CLASSES)}
    bins, n_skip = {}, 0
    for oid, occ, prim, sqm, hgt, rings in rows:
        ring = rings[0]
        pts = [((lon - x0) / (x1 - x0) * W, (y1 - lat) / (y1 - y0) * H) for lon, lat in ring]
        if not any(0 <= x < W and 0 <= y < H for x, y in pts): continue
        pts = simplify_ring(pts, SIMPLIFY)
        if not pts: n_skip += 1; continue
        if pts[0][0] < 0 or pts[0][1] < 0: pts = sorted(pts, key=lambda p: (p[0] < 0 or p[1] < 0))  # first vertex inside
        ix, iy = int(pts[0][0] // T), int(pts[0][1] // T)
        ox, oy = ix * T, iy * T
        q = [(round((x - ox) / Q), round((y - oy) / Q)) for x, y in pts]
        qq = [q[0]] + [p for a, p in zip(q, q[1:]) if p != a]
        if len(qq) < 3: n_skip += 1; continue
        rec = [max(1, round(est_height(occ, prim, sqm, hgt) * 10)), cls_ix.get(occ, len(CLASSES) - 1), qq[0][0], qq[0][1]]
        for a, b in zip(qq, qq[1:]): rec += [b[0] - a[0], b[1] - a[1]]
        bins.setdefault((ix, iy), []).append(rec)
    index, raw_b, gz_b, n = [], 0, 0, 0
    for (ix, iy), recs in sorted(bins.items()):
        s = json.dumps({"t": [ix, iy], "b": recs}, separators=(",", ":")).encode()
        (out / f"{ix}_{iy}.json").write_bytes(s)
        raw_b += len(s); gz_b += len(gzip.compress(s, 9)); n += len(recs)
        index.append([ix, iy, len(recs), len(s)])
    idx = {"key": key, "bbox": [x0, y0, x1, y1], "wkm": wkm, "hkm": hkm, "tile_m": T, "q_m": Q, "simplify_m": SIMPLIFY,
           "origin": "page NW corner; x = u*wkm*1000 east, y = v*hkm*1000 south (meters)",
           "record": "[h_dm, cls, x, y, dx, dy, ...] in q_m units from the tile corner (ix*tile_m, iy*tile_m); outer ring, not closed",
           "tile_bbox": "[ix*tile_m, iy*tile_m, (ix+1)*tile_m, (iy+1)*tile_m] meters; footprints may reach a few meters past it",
           "classes": CLASSES, "heights": "estimated from use and footprint area (USA Structures HEIGHT empty in Oregon)",
           "count": n, "tiles": index, "columns": ["ix", "iy", "count", "bytes"],
           "source": "USA Structures (FEMA / ORNL), " + URL.rsplit("/query", 1)[0] + ", downloaded " + time.strftime("%Y-%m-%d", time.localtime(RAW.stat().st_mtime)),
           "license": "CC BY 4.0, https://creativecommons.org/licenses/by/4.0/", "attribution": ATTRIB}
    s = json.dumps(idx, separators=(",", ":")).encode()
    (out / "index.json").write_bytes(s)
    raw_b += len(s); gz_b += len(gzip.compress(s, 9))
    print(f"  {key}: {n} buildings, {len(index)} tiles of {T} m, {raw_b/1e6:.2f} MB raw, {gz_b/1e6:.2f} MB gzip, {n_skip} skipped", flush=True)
    return n, len(index), raw_b, gz_b


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    if what in ("all", "fetch") and (what == "fetch" or not RAW.exists()): fetch()
    if what in ("all", "tiles"):
        rows = json.loads(RAW.read_text(encoding="utf-8"))
        tot = [0, 0, 0, 0]
        for k in KEYS:
            r = tiles(k, rows); tot = [a + b for a, b in zip(tot, r)]
        print(f"total: {tot[0]} buildings, {tot[1]} tiles, {tot[2]/1e6:.2f} MB raw, {tot[3]/1e6:.2f} MB gzip")


if __name__ == "__main__":
    main()
