"""Inline engine + three.js + one watershed's data into a self-contained HTML page per watershed.
Run after build_data.py:  python build_pages.py"""
import json, urllib.parse
from common import ROOT, DATA

SRC, BUILD = ROOT / "src", ROOT / "build"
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
VERSION = "2.7.0, 12 7 26"           # also in src/extras.js, make_archive.py and CITATION.cff
METHODS_NAME = "Watershed methods 11 30 26.html"
GUIDES_NAME, GUIDES_ES_NAME = "Watershed guides 11 30 26.html", "Watershed guides Spanish 11 30 26.html"
REF_NAME = "Watershed reference 12 1 26.html"     # build_reference.py

def slim(js):
    """v2.4: drop whole-line // comments and leading indentation from the page copy of the code (the source keeps them).
    Saves about a fifth of the code size on every page; checked by html_check, the browser tests and the property tests."""
    out = []
    for line in js.splitlines():
        t = line.strip()
        if not t or t.startswith("//"): continue
        out.append(t)
    return "\n".join(out) + "\n"

def main():
    three = (DATA / "vendor" / "three.min.js").read_text(encoding="utf-8")
    orbit = (DATA / "vendor" / "OrbitControls.js").read_text(encoding="utf-8")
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
    for key, (name, limits) in PAGES.items():
        data = (BUILD / f"data_{key}.json").read_text(encoding="utf-8")
        built = json.loads(data)["built"]
        html = (tpl.replace("{{NAME}}", name).replace("{{LIMITS}}", limits).replace("{{BUILT}}", built)
                   .replace("{{NAV}}", json.dumps(nav)).replace("{{METHODS}}", urllib.parse.quote(mname))
                   .replace("{{GUIDES}}", urllib.parse.quote(GUIDES_NAME)).replace("{{GUIDES_ES}}", urllib.parse.quote(GUIDES_ES_NAME))
                   .replace("{{REFERENCE}}", urllib.parse.quote(REF_NAME)))
        # big blobs last, and with a function so backslashes are not touched
        for tag, blob in (("{{DATA}}", data.replace("</", "<\\/")), ("{{ENGINE}}", engine), ("{{EXTRAS}}", extras),
                          ("{{ORBIT}}", orbit), ("{{THREE}}", three)):
            i = html.index(tag); html = html[:i] + blob + html[i + len(tag):]
        out = ROOT / fname(name)
        out.write_text(html, encoding="utf-8")
        print(f"wrote {out.name} {out.stat().st_size/1e6:.2f} MB")
    # v2.7: play.js (flythrough, shareable links and later add-ons) is a side file next to the pages, loaded with
    # <script src="play.js" defer>; a page opened without it works as before, with those features hidden
    if (SRC / "play.js").exists():
        (ROOT / "play.js").write_text(slim((SRC / "play.js").read_text(encoding="utf-8")), encoding="utf-8")
        print(f"wrote play.js {(ROOT / 'play.js').stat().st_size/1e3:.1f} KB")
    copy_buildings()
    import build_reference             # the shared reference page (v2.1)
    build_reference.main()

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

if __name__ == "__main__":
    main()
