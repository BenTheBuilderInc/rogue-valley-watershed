"""Build the website from the repository: one folder per page with an index.html, a landing page, 404.html and .nojekyll.

    python build_site.py --src <repository folder> --out <site folder>      (defaults: the folder above this script's
                                                                             folder, and site/ inside it)

Standard library only, so it runs as is in the GitHub Actions Pages workflow (.github/workflows/pages.yml), which calls
    python3 .github/scripts/build_site.py --src . --out site
on every push to main. The dated page files in the repository stay as they are; the site gets clean, stable paths
(/rogue-river/, /methods/, /guides/es/ ...), and links between the pages are rewritten in the site copy only.

To add a stream: build its page as usual (scripts/build_pages.py), then add one line to PAGES below (folder name, the
page's file name without its date, the name shown, a one-line description and the area). Order in PAGES is the order
on the landing page. The build stops with an error if a page is missing, matches more than one file, or still links to
a dated file name after the rewrite, so a broken link never reaches the site.

v2.7 side files: the map pages load play.js (<script src="play.js">) and building tiles (buildings/<key>/...) by
relative paths. On the site play.js is copied once to the site root and each map page's tag is rewritten to
../play.js; each page's own tiles go to <folder>/buildings/<key>/ (KEYS below), so the page finds them at the same
relative path and nothing is copied twice. A repository without play.js or buildings/ builds as before.
v2.8 side files: shell.js and shell.css (layouts and views) are handled like play.js: copied once to the site root, each
map page's <script src="shell.js"> and <link href="shell.css"> rewritten to ../shell.*, exactly one of each per page.
"""
import argparse, html, re, shutil, sys
from pathlib import Path
from urllib.parse import quote

# (folder, file name before the date, name shown, one-line description, area or "")
PAGES = [
    ("rogue-river", "Watershed Rogue River", "Rogue River", "The whole basin, from the Cascades to the Pacific at Gold Beach.", "5,164 sq mi"),
    ("illinois-river", "Watershed Illinois River", "Illinois River", "From the Siskiyou Mountains to the Rogue at Agness.", "990 sq mi"),
    ("applegate-river", "Watershed Applegate River", "Applegate River", "From the Siskiyous through Applegate Lake to the Rogue below Grants Pass.", "770 sq mi"),
    ("little-butte-creek", "Watershed Little Butte Creek", "Little Butte Creek", "From the Cascades past Lake Creek to the Rogue at Eagle Point.", "373 sq mi"),
    ("bear-creek", "Watershed Bear Creek", "Bear Creek", "Ashland, Talent, Phoenix, Medford and Central Point, into the Rogue.", "361 sq mi"),
    ("evans-creek", "Watershed Evans Creek", "Evans Creek", "Through Wimer to the Rogue at the city of Rogue River.", "224 sq mi"),
    ("ashland-creek", "Watershed Ashland Creek", "Ashland Creek", "Ashland's water supply, from Mount Ashland through Reeder Reservoir to Bear Creek.", "25 sq mi"),
    ("wagner-creek", "Watershed Wagner Creek", "Wagner Creek", "From the hills above Talent to Bear Creek.", "23 sq mi"),
]
# page folder -> the page key play.js uses for buildings/<key>/ (build_pages.py PAGES keys)
KEYS = {"rogue-river": "rogue", "illinois-river": "illinois", "applegate-river": "applegate", "little-butte-creek": "littlebutte",
        "bear-creek": "bear", "evans-creek": "evans", "ashland-creek": "ashland", "wagner-creek": "wagner"}
PLAY_TAG = '<script src="play.js" defer></script>'
# side files at the site root and the one tag each map page loads it with (v2.7 play.js; v2.8 shell.js, shell.css)
SIDE = [("play.js", PLAY_TAG, '<script src="{}play.js" defer></script>'),
        ("shell.js", '<script src="shell.js" defer></script>', '<script src="{}shell.js" defer></script>'),
        ("shell.css", '<link rel="stylesheet" href="shell.css">', '<link rel="stylesheet" href="{}shell.css">')]
OTHER = [
    ("reference", "Watershed reference", "Reference tables", "Every basin stream reach with water temperature and land use, gauge statistics, drinking-water intakes and a glossary."),
    ("methods", "Watershed methods", "Methods", "How the model works, every layer and data source, checks, known limits, version history and how to cite."),
    ("guides", "Watershed guides", "Plain-language guides", "Where your water goes, flood zones, snow, salmon and temperature, how far to trust the times, classroom activities."),
    ("guides/es", "Watershed guides Spanish", "Guías en español", "Las mismas guías en español."),
]
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
REPO = "https://github.com/BenTheBuilderInc/rogue-valley-watershed"
DOI = "10.5281/zenodo.24811286"
HREF_ES, LANG_ES = ' hreflang="es" lang="es"', ' lang="es"'
DATED = re.compile(r"Watershed(?: |%20)[A-Za-z]+(?:(?: |%20)[A-Za-z]+)*(?: |%20)\d{1,2}(?: |%20)\d{1,2}(?: |%20)\d{2}\.html")

CSS = """body{font-family:Aptos,Calibri,"Segoe UI",Arial,sans-serif;line-height:1.5;color:#222;max-inline-size:51rem;margin:1.5rem auto;padding:0 1rem}
h1{font-size:1.667rem;margin-block:1rem .5rem}h2{font-size:1.25rem;margin-block:2rem .5rem}a{color:#1a4f8a}
:focus-visible{outline:3px solid #1a4f8a;outline-offset:2px}.skip{position:absolute;inset-inline-start:-999rem}.skip:focus{position:static}
.meta{font-size:.917rem;color:#555}ul.list{list-style:none;padding:0;margin:0}ul.list li{border-block-end:1px solid #ddd;padding-block:.6rem}
ul.list a{display:inline-block;min-block-size:2.75rem;line-height:2.75rem;font-weight:600;font-size:1.083rem}.area{color:#555;font-size:.917rem}
.doi{display:inline-flex;font-size:.917rem;text-decoration:none;border-radius:.25rem;overflow:hidden;min-block-size:2.75rem;align-items:stretch}
.doi span{padding:.6rem .6rem}.doi span:first-child{background:#555;color:#fff}.doi span:last-child{background:#1a4f8a;color:#fff}
.cite{background:#f6f2ee;padding:.75rem 1rem;border-radius:.4rem}footer{margin-block:2.5rem 1rem;font-size:.917rem;color:#555}
footer a{display:inline-block;min-block-size:2.75rem;line-height:2.75rem}"""


def find(src: Path, prefix: str) -> Path:
    rx = re.compile(re.escape(prefix) + r" \d{1,2} \d{1,2} \d{2}\.html$")
    hits = sorted(p for p in src.iterdir() if p.is_file() and rx.match(p.name))
    if len(hits) != 1:
        sys.exit(f"build_site: expected one file named '{prefix} M D YY.html' in {src}, found {len(hits)}: {[p.name for p in hits]}")
    return hits[0]


def version(src: Path) -> tuple[str, str]:
    t = (src / "CITATION.cff").read_text(encoding="utf-8") if (src / "CITATION.cff").exists() else ""
    v = re.search(r'^version:\s*"?([^"\n]+)"?', t, re.M); d = re.search(r'^date-released:\s*"?([^"\n]+)"?', t, re.M)
    ds = d.group(1).strip() if d else ""
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", ds):
        y, m, dd = map(int, ds.split("-")); ds = f"{MONTHS[m - 1]} {dd}, {y}"
    return (v.group(1).strip() if v else ""), ds


def page(title: str, body: str, lang: str = "en", root: str = "") -> str:
    return f"""<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="text-scale" content="scale">
<title>{html.escape(title)}</title>
<meta name="description" content="Interactive 3D maps of the Rogue River basin in southern Oregon: drop a leaf and follow the water to the Pacific.">
<style>{CSS}</style>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<main id="main">
{body}
</main>
</body>
</html>
"""


def main():
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--src", type=Path, default=here.parent.parent)
    ap.add_argument("--out", type=Path, default=None)
    a = ap.parse_args()
    src = a.src.resolve(); out = (a.out or (src / "site")).resolve()
    if out == src or out in src.parents: sys.exit("build_site: --out must be a folder of its own")
    if out.exists():
        if any(out.iterdir()) and not (out / ".nojekyll").exists(): sys.exit(f"build_site: {out} is not empty and not an earlier site build; not touching it")
        shutil.rmtree(out)
    out.mkdir(parents=True)

    items = [(f, find(src, p)) for f, p, *_ in PAGES + OTHER]
    target = {}                                           # dated file name (plain and %20 form) -> folder
    for folder, p in items:
        target[p.name] = folder; target[quote(p.name)] = folder
    names = sorted(target, key=len, reverse=True)
    rx = re.compile("|".join(re.escape(n) for n in names))
    total = 0
    side = [s for s in SIDE if (src / s[0]).is_file()]
    for folder, p in items:
        depth = folder.count("/") + 1
        up = "../" * depth
        t = p.read_text(encoding="utf-8")
        t, n = rx.subn(lambda m: up + target[m.group(0)] + "/", t)
        left = sorted(set(DATED.findall(t)))
        if left: sys.exit(f"build_site: {p.name} still links to dated files after the rewrite: {left}")
        if folder in KEYS:                                # v2.7/2.8: one copy of each side file at the site root
            for name, tag, new in side:
                if t.count(tag) != 1: sys.exit(f"build_site: {p.name} should load {name} exactly once, found {t.count(tag)}")
                t = t.replace(tag, new.format(up))
        d = out / folder; d.mkdir(parents=True, exist_ok=True)
        (d / "index.html").write_text(t, encoding="utf-8", newline="")
        total += n
        print(f"  {folder + '/':22} <- {p.name}  ({n} links rewritten, {p.stat().st_size / 1024:,.0f} KB)")

    # v2.7 side files
    for name, *_ in side: shutil.copy2(src / name, out / name); print(f"  {name} -> site root ({(src / name).stat().st_size / 1024:,.0f} KB)")
    for folder, key in KEYS.items():
        b = src / "buildings" / key
        if b.is_dir():
            shutil.copytree(b, out / folder / "buildings" / key)
            n_b = sum(1 for _ in b.glob("*.json")); print(f"  {folder}/buildings/{key}/ <- {n_b:,} files")

    ver, date = version(src)
    lis = "\n".join(f'<li><a href="{f}/">{html.escape(name)}</a> <span class="area">{html.escape(area)}</span><br>{html.escape(desc)}</li>'
                    for f, _, name, desc, area in PAGES)
    es = lambda f, s: s if f.endswith("/es") else ""
    other = "\n".join(f'<li><a href="{f}/"{es(f, HREF_ES)}>{html.escape(name)}</a><br><span{es(f, LANG_ES)}>{html.escape(desc)}</span></li>'
                      for f, _, name, desc in OTHER)
    body = f"""<p class="meta">Ben The Builder Inc &middot; Ashland, Oregon{f" &middot; version {html.escape(ver)}" if ver else ""}{f", {html.escape(date)}" if date else ""}</p>
<h1>Rogue Valley watershed leaf simulator</h1>
<p><strong>Beta.</strong> We are still testing this tool. Travel times are estimates and are often off by up to a factor of 2, so please don't use it for flood or safety decisions.</p>
<p>Interactive 3D maps of the Rogue River basin in southern Oregon. Drop a leaf on the map, search an address or use your location: the leaf runs downhill to the nearest stream, then floats to the Rogue and the Pacific. The stream card shows flow, speed, today against normal, travel times with a range, fish, August water temperature and the next drinking-water intake downstream. Every number names its source and date.</p>
<p>The maps need a current browser with 3D graphics (WebGL). They are large pages (about 1.4 to 3 MB) and load best on Wi-Fi.</p>
<h2>Watersheds</h2>
<ul class="list">
{lis}
</ul>
<h2>Reading and reference</h2>
<ul class="list">
{other}
</ul>
<h2 id="cite">How to cite</h2>
<p><a class="doi" href="https://doi.org/{DOI}" aria-label="DOI {DOI}"><span>DOI</span><span>{DOI}</span></a></p>
<p class="cite">Ben The Builder Inc. (2026). <em>Rogue Valley watershed leaf simulator</em>{f" (Version {html.escape(ver)})" if ver else ""} [Computer software]. Zenodo. <a href="https://doi.org/{DOI}">https://doi.org/{DOI}</a></p>
<p>This DOI always points to the latest version; each version also has its own DOI on the Zenodo record. Please also cite the data you use; the methods page lists every source.</p>
<h2>Licenses</h2>
<ul>
<li>Code: <a href="{REPO}/blob/main/LICENSE">MIT</a>.</li>
<li>Page text and processed data: <a href="{REPO}/blob/main/LICENSE-DATA.md">CC BY 4.0</a>.</li>
<li>three.js r147: MIT. Source data keep their own terms; see <a href="{REPO}/blob/main/THIRD_PARTY_NOTICES.md">third-party notices</a>.</li>
</ul>
<p>Not an official product of USGS, NOAA, EPA, USDA, the US Census Bureau, the State of Oregon or Jackson County; no endorsement is implied. Travel times are model estimates, not forecasts or flood warnings. For flood safety, follow the National Weather Service and local emergency managers.</p>
<footer><a href="{REPO}">Source code, data and change log on GitHub</a> &middot; <a href="{REPO}/issues">Report a problem</a> &middot; <a href="https://benthebuilderinc.com">Ben The Builder Inc</a></footer>"""
    (out / "index.html").write_text(page("Rogue Valley watershed leaf simulator | Ben The Builder Inc", body), encoding="utf-8", newline="\n")

    nf = """<p class="meta">Ben The Builder Inc</p>
<h1>Page not found</h1>
<p>This address has no page. The watershed maps are listed on the <a id="home" href="https://watershed.benthebuilderinc.com/">start page</a>.</p>"""
    (out / "404.html").write_text(page("Page not found | Rogue Valley watershed leaf simulator", nf), encoding="utf-8", newline="\n")
    (out / ".nojekyll").write_text("", encoding="utf-8")
    n_files = sum(1 for p in out.rglob("*") if p.is_file())
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    print(f"build_site: {len(items)} pages, {total} links rewritten, landing page, 404.html, .nojekyll; {n_files} files, {size / 1e6:.1f} MB in {out}")


if __name__ == "__main__":
    main()
