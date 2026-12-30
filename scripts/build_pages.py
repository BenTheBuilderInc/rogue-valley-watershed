"""Inline engine + three.js + one watershed's data into a self-contained HTML page per watershed.
Run after build_data.py:  python build_pages.py"""
import json, math, re, urllib.parse
from common import ROOT, DATA, BUILD

SRC = ROOT / "src"
DATE = "11 29 26"
PAGES = {
    "ashland": ("Ashland Creek", "Below Reeder Reservoir, Ashland Creek has no gauge of its own; flow there is scaled from the Bear Creek gauge just downstream. A leaf stops at Reeder Reservoir."),
    "wagner":  ("Wagner Creek", "Wagner Creek has no active USGS gauge. Its flow is the NHDPlus model scaled by the nearest Bear Creek gauge, so treat it as a rough estimate. Summer irrigation diversions are not modeled."),
    "bear":    ("Bear Creek", "Emigrant Lake holds water above Ashland; irrigation canals (TID and others) move Bear Creek water in summer and are not modeled."),
    "rogue":   ("Rogue River", "Lost Creek Lake and Applegate Lake hold water behind dams; time in a reservoir is not counted. Address search uses Oregon Address Points, and the US Census geocoder in California."),
    "applegate": ("Applegate River", "Applegate Lake holds water behind a dam; time in the reservoir is not counted. Part of this watershed is in California, where address search uses the US Census geocoder."),
    "illinois": ("Illinois River", "Most of this watershed is in Josephine County and California; address search uses Oregon Address Points, and the US Census geocoder in California. Medium-resolution stream lines only."),
    "littlebutte": ("Little Butte Creek", "Fish Lake and Howard Prairie water and irrigation canals move water in and out of this watershed and are not modeled."),
    "evans":   ("Evans Creek", "Evans Creek joins the Rogue at the town of Rogue River. Medium-resolution stream lines only; summer diversions are not modeled."),
}
SHORT = {"ashland": "Ashland", "wagner": "Wagner", "bear": "Bear", "rogue": "Rogue", "applegate": "Applegate", "illinois": "Illinois", "littlebutte": "Little Butte", "evans": "Evans"}
NEW_1130 = {"Applegate River", "Illinois River", "Little Butte Creek", "Evans Creek"}     # pages first made 11 30 26
fname = lambda name: f"Watershed {name} {'11 30 26' if name in NEW_1130 else DATE}.html"
VERSION = "2.10.0, 12 30 26"           # also in src/extras.js, make_archive.py and CITATION.cff
METHODS_NAME = "Watershed methods 11 30 26.html"
GUIDES_NAME, GUIDES_ES_NAME = "Watershed guides 11 30 26.html", "Watershed guides Spanish 11 30 26.html"
REF_NAME = "Watershed reference 12 1 26.html"     # build_reference.py
# 12 7 26: address of the visitor reports + leaderboard service (Cloudflare Worker in ..\Watershed visitor reports 12 3 26\
# worker), the one switch for both. Empty (now): play.js sends and reads no scores and shows no report link, and no
# reports\ folder is written: the pages are as before. Set, e.g. "https://btb-watershed-reports.<name>.workers.dev" (no
# slash at the end; http://127.0.0.1:<port> for a local wrangler dev test): play.js gets it, and the 16 report form pages
# are built with it into reports\ beside these pages (the Explore link opens them). Set back to empty and run again: the
# reports\ folder moves to Old\Replaced <M D YY> reports\.
REPORTS_ENDPOINT = ""
REPORTS_DIR = ROOT.parent / "Watershed visitor reports 12 3 26"

def slim(js):
    """v2.4: drop whole-line // comments and leading indentation from the page copy of the code (the source keeps them).
    Saves about a fifth of the code size on every page; checked by html_check, the browser tests and the property tests."""
    out = []
    for line in js.splitlines():
        t = line.strip()
        if not t or t.startswith("//"): continue
        out.append(t)
    return "\n".join(out) + "\n"

def short_numbers(js):
    """2.9.0: 0.982 -> .982 in the page copy of the data. The page reads the data as a JavaScript literal, where both are the
    same number, so nothing is rounded. Text in quotes is left alone. Saves about 57 KB on the Rogue page."""
    return re.sub(r'"(?:[^"\\]|\\.)*"|(?<![\d.])0(?=\.\d)', lambda m: m[0] if m[0][0] == '"' else "", js)

# 2.10.0: the example in each page's search box: a public building in that page's own address data (tests/test_six_fixes_browser.py
# drops a leaf from each), or a place its search finds. Never a home. City halls: Ashland; Cave Junction (city website); Eagle Point
# (Oregon Blue Book, 17 Buchanan Ave). Applegate: Ruch Library (Applegater, 2019). No public address checked for Wagner and Evans Creek.
EXAMPLES = {"rogue": "20 E Main St", "bear": "20 E Main St", "ashland": "20 E Main St", "applegate": "7919 Highway 238", "illinois": "222 W Lister St",
            "littlebutte": "17 S Buchanan Ave", "wagner": "Wagner Creek", "evans": "Wimer"}

def example(key):
    e = EXAMPLES[key]; return f"Your address, e.g. {e}" if e[0].isdigit() else f"Address or place, e.g. {e}"

def interstates(dj):
    """{index in dj["roads"]: "I-5"} for the freeway lines that are an interstate in the Census road file (data/roads.geojson, RTTYP "I"):
    every point of the line lies within 60 m of it. Other freeways (the OR 62 expressway) get no name."""
    x0, y0, x1, y1 = dj["bbox"]; kx, ky = dj["wkm"], dj["hkm"]; km = lambda lon, lat: ((lon - x0) / (x1 - x0) * kx, (y1 - lat) / (y1 - y0) * ky)
    segs = {}
    for f in json.loads((DATA / "roads.geojson").read_text(encoding="utf-8"))["features"]:
        if f["properties"]["RTTYP"] != "I": continue
        g = f["geometry"]; nm = "I-" + (f["properties"]["NAME"] or "").replace("I-", "").strip()
        for ln in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
            q = [km(*c[:2]) for c in ln]; segs.setdefault(nm, []).extend(zip(q, q[1:]))
    def far(p, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]; n = dx * dx + dy * dy; t = 0 if n == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n)); return math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t)
    out = {}
    for k, r in enumerate(dj["roads"]):
        if r["c"] != 2: continue
        l = r["l"]; pts = [(l[i] * kx, l[i + 1] * ky) for i in range(0, len(l), 2)]; pts = pts[:: max(1, len(pts) // 12)]
        for nm, sg in segs.items():
            if all(min(far(p, a, b) for a, b in sg) < 0.06 for p in pts): out[str(k)] = nm; break
    return out


def main():
    three = (DATA / "vendor" / "three.min.js").read_text(encoding="utf-8")
    orbit = slim((DATA / "vendor" / "OrbitControls.js").read_text(encoding="utf-8"))
    engine = slim((SRC / "engine.js").read_text(encoding="utf-8"))
    extras = slim((SRC / "extras.js").read_text(encoding="utf-8"))
    methods = (SRC / "methods.html").read_text(encoding="utf-8")
    mname = METHODS_NAME
    navlinks = " ".join(f'<a href="{urllib.parse.quote(fname(v[0]))}">{v[0]}</a>' for v in PAGES.values())
    (ROOT / mname).write_text(methods.replace("{{NAV}}", navlinks).replace("{{REFERENCE}}", urllib.parse.quote(REF_NAME)), encoding="utf-8")
    print(f"wrote {mname}")
    for src, out in (("guides.html", GUIDES_NAME), ("guides_es.html", GUIDES_ES_NAME)):
        if (SRC / src).exists():
            (ROOT / out).write_text((SRC / src).read_text(encoding="utf-8").replace("{{NAV}}", navlinks).replace("{{METHODS}}", urllib.parse.quote(mname)).replace("{{REFERENCE}}", urllib.parse.quote(REF_NAME)), encoding="utf-8")
            print(f"wrote {out}")
    tpl = (SRC / "template.html").read_text(encoding="utf-8")
    nav = [{"key": k, "name": v[0], "short": SHORT[k], "href": urllib.parse.quote(fname(v[0]))} for k, v in PAGES.items()]
    # 2.10.0: the Rogue map's box, so a smaller page knows whether an address it can't place is worth a link there
    next(n for n in nav if n["key"] == "rogue")["box"] = [round(x, 5) for x in json.loads((BUILD / "data_rogue.json").read_text(encoding="utf-8"))["bbox"]]
    import rogue_match          # 2.10.0: which Rogue map reach each reach of a smaller map is
    rogue = json.loads((BUILD / "data_rogue.json").read_text(encoding="utf-8")); rgrid = rogue_match.index(rogue)
    for key, (name, limits) in PAGES.items():
        data = (BUILD / f"data_{key}.json").read_text(encoding="utf-8").rstrip()
        dj = json.loads(data); built = dj["built"]
        if key != "rogue":
            rr = rogue_match.match(dj, rogue, rgrid); assert data.endswith("}"); data = data[:-1] + ',"rr":' + json.dumps(rr, separators=(",", ":")) + "}"
        hw = interstates(dj)          # 2.10.0 round 4: {road line: "I-5"}, so the freeway can be named wherever it is in view
        if hw: data = data[:-1] + ',"hwn":' + json.dumps(hw, separators=(",", ":")) + "}"
        html = (tpl.replace("{{NAME}}", name).replace("{{LIMITS}}", limits).replace("{{EXAMPLE}}", example(key)).replace("{{BUILT}}", built)
                   .replace("{{NAV}}", json.dumps(nav)).replace("{{METHODS}}", urllib.parse.quote(mname))
                   .replace("{{GUIDES}}", urllib.parse.quote(GUIDES_NAME)).replace("{{GUIDES_ES}}", urllib.parse.quote(GUIDES_ES_NAME))
                   .replace("{{REFERENCE}}", urllib.parse.quote(REF_NAME)))
        # big blobs last, and with a function so backslashes are not touched
        for tag, blob in (("{{DATA}}", short_numbers(data).replace("</", "<\\/")), ("{{ENGINE}}", engine), ("{{EXTRAS}}", extras),
                          ("{{ORBIT}}", orbit), ("{{THREE}}", three)):
            i = html.index(tag); html = html[:i] + blob + html[i + len(tag):]
        out = ROOT / fname(name)
        out.write_text(html, encoding="utf-8")
        print(f"wrote {out.name} {out.stat().st_size/1e6:.2f} MB")
    write_side_files(methods)
    home_data()
    copy_buildings()
    reports_pages()
    import build_reference             # the shared reference page (v2.1)
    build_reference.main()

# v2.7 play.js, v2.8 shell.js + shell.css: side files next to the pages, loaded with <script src="..." defer> and
# <link rel="stylesheet" href="shell.css">; a page opened without them works as before, with those features hidden.
# .js files are slimmed like the inline code; shell.js gets the monthly-flow accuracy numbers from the methods page.
SIDE_FILES = ("play.js", "shell.js", "shell.css")

def methods_accuracy(methods):
    """v2.8: the monthly-flow check quoted in the methods page's version history (newest entry first), for shell.js's
    Science view and Standard note: {"n", "medErr", "within2", "ver", "what"}, or None if the sentence is not found."""
    import re
    txt = re.sub(r"<[^>]+>", "", methods)
    pats = [r"(?P<v>\d+\.\d+\.\d+), [A-Z][a-z]{2} \d+, \d{4}:.*?the (?P<n>[\d,]+) measured monthly means give the same median error \((?P<e>\d+)%\) and share within a factor of 2 \((?P<w>[\d.]+)%\)",
            r"(?P<v>\d+\.\d+\.\d+), [A-Z][a-z]{2} \d+, \d{4}:.*?Against (?P<n>[\d,]+) measured monthly means \((?P<what>[^)]*)\).*?median error \d+% before, (?P<e>\d+)% after; within a factor of 2: [\d.]+% before, (?P<w>[\d.]+)% after"]
    hits = [m for p in pats for m in [re.search(p, txt)] if m]
    if not hits: return None
    m = min(hits, key=lambda m: m.start("n"))            # the newest history entry that states it
    what = next((h.group("what") for h in hits if "what" in h.groupdict() and h.group("what")), "")
    return {"n": int(m.group("n").replace(",", "")), "medErr": int(m.group("e")), "within2": float(m.group("w")), "ver": m.group("v"), "what": what}

def home_data():
    """2.10.0: home.json for the start page (build_site.py): each map's box, area and red line, and the maps' own town labels, so
    one address box can open the smallest watershed map that holds a spot. The line is the page's own (u, v in steps of 0.00001,
    delta-coded: the first pair, then differences) and the start page tests it exactly as engine.js insideBoundary does."""
    maps, towns = [], {}
    for key in PAGES:
        d = json.loads((BUILD / f"data_{key}.json").read_text(encoding="utf-8")); b = d["bbox"]; rings = []
        for r in d["boundary"]:
            q = [round(x * 1e5) for x in r]; assert max(abs(a / 1e5 - x) for a, x in zip(q, r)) < 1e-9, f"{key}: boundary finer than 0.00001"
            rings.append(q[:2] + [q[i] - q[i - 2] for i in range(2, len(q))])
        maps.append({"key": key, "name": d["name"], "box": b, "km2": d["areaKm2"], "line": rings})
        for l in d["labels"]:
            if l["k"] != "t": continue
            at = [round(b[0] + l["u"] * (b[2] - b[0]), 5), round(b[3] - l["v"] * (b[3] - b[1]), 5)]
            if l["t"] not in towns or d["areaKm2"] < towns[l["t"]][0]: towns[l["t"]] = (d["areaKm2"], at)          # the smallest map places it finest
    maps.sort(key=lambda m: m["km2"])
    (ROOT / "home.json").write_text(json.dumps({"maps": maps, "towns": {k: towns[k][1] for k in sorted(towns)}}, separators=(",", ":")), encoding="utf-8")
    print(f"wrote home.json {(ROOT / 'home.json').stat().st_size/1e3:.1f} KB: {len(maps)} maps, {len(towns)} towns")

def write_side_files(methods):
    for name in SIDE_FILES:
        src = SRC / name
        if not src.exists(): continue
        text = src.read_text(encoding="utf-8")
        if name == "shell.js":
            acc = methods_accuracy(methods)
            if acc is None: print("WARNING shell.js: monthly-flow accuracy not found in methods.html; Science shows the page's own checks only")
            text = text.replace("/*{{ACC}}*/null", json.dumps(acc))
        if name == "play.js":
            check_endpoint(REPORTS_ENDPOINT)
            assert text.count('/*{{REPORTS}}*/""') == 1, "play.js: REPORTS placeholder"
            text = text.replace('/*{{REPORTS}}*/""', json.dumps(REPORTS_ENDPOINT))
        if name.endswith(".js"): text = slim(text)
        (ROOT / name).write_text(text, encoding="utf-8")
        print(f"wrote {name} {(ROOT / name).stat().st_size/1e3:.1f} KB")

def copy_buildings():
    """v2.7 buildings: build/buildings/<key>/ (fetch_buildings.py tiles) -> buildings/<key>/ next to the pages, read by
    play.js on demand. Copies only new or changed files (by size and time), so a re-run copies nothing. Never deletes:
    a changed file's old copy, and a file in buildings/ that build/buildings no longer has (stale), are moved to
    Old/Replaced <M D YY> buildings/ (same relative path). Touches nothing outside buildings/ and that Old folder.
    Pages work without it."""
    import shutil, datetime
    src, dst = BUILD / "buildings", ROOT / "buildings"
    if not src.exists(): return
    d = datetime.date.today(); old = ROOT / "Old" / f"Replaced {d.month} {d.day} {d.year % 100} buildings"
    def retire(p):
        to = old / p.relative_to(dst); to.parent.mkdir(parents=True, exist_ok=True)
        if to.exists(): to = to.with_name(f"{to.stem} {datetime.datetime.now():%H%M%S}{to.suffix}")
        shutil.move(str(p), str(to))
    n = b = moved = 0; want = set()
    for f in src.rglob("*.json"):
        rel = f.relative_to(src); want.add(rel); out = dst / rel
        st = f.stat()
        if out.exists() and out.stat().st_size == st.st_size and out.stat().st_mtime >= st.st_mtime: continue
        if out.exists(): retire(out); moved += 1
        out.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(f, out); n += 1; b += st.st_size
    if dst.exists():
        for p in list(dst.rglob("*")):
            if p.is_file() and p.relative_to(dst) not in want: retire(p); moved += 1
    tot = sum(1 for _ in dst.rglob("*.json")) if dst.exists() else 0
    print(f"buildings: copied {n} files ({b/1e6:.1f} MB), moved {moved} old/stale to Old/; buildings/ holds {tot} files ({len(want)} in build/buildings)")

def check_endpoint(ep):
    import re
    ok = ep == "" or re.fullmatch(r"https://[a-z0-9.-]+(:\d+)?", ep) or re.fullmatch(r"http://(localhost|127\.0\.0\.1)(:\d+)?", ep)
    assert ok, "REPORTS_ENDPOINT: https://host (no path, no slash at the end), or http://127.0.0.1:<port> for a local test"

def reports_pages():
    """12 7 26: REPORTS_ENDPOINT set: build the 16 report form pages with it into reports/ beside the pages (the Explore
    link). An earlier reports/ is first moved to Old/Replaced <M D YY> reports/; with the endpoint empty it is only moved.
    Never deletes."""
    import shutil, subprocess, sys, datetime
    check_endpoint(REPORTS_ENDPOINT)
    dst = ROOT / "reports"
    if dst.exists():
        d = datetime.date.today(); old = ROOT / "Old" / f"Replaced {d.month} {d.day} {d.year % 100} reports"
        if old.exists(): old = old.with_name(f"{old.name} {datetime.datetime.now():%H%M%S}")
        old.parent.mkdir(parents=True, exist_ok=True); shutil.move(str(dst), str(old)); print(f"reports: moved the earlier reports/ to {old}")
    if not REPORTS_ENDPOINT: return
    script = REPORTS_DIR / "scripts" / "build_prototype.py"
    if not script.exists(): print(f"WARNING reports: {script} not found; no report pages"); return
    dst.mkdir()
    # build_prototype.py needs Python 3.12 or later (a backslash inside an f-string); this script runs on 3.11 too
    py = [sys.executable] if sys.version_info >= (3, 12) else (["py", "-3"] if shutil.which("py") else ["python"])
    r = subprocess.run(py + [str(script), "--endpoint", REPORTS_ENDPOINT, "--out", str(dst)], capture_output=True, text=True)
    if r.returncode: raise SystemExit("reports build failed: " + r.stderr[-800:])
    n = len(list(dst.glob("*.html"))); print(f"reports: {n} report pages in reports/ with {REPORTS_ENDPOINT}")

if __name__ == "__main__":
    main()
