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
v2.10 start page: home.json (build_pages.py: the maps' red lines and towns) goes into the landing page for its address box,
and home-wide.webp with home-phone.webp (a picture of a leaf's path from the map) opens it. A repository without them builds the page as before.
    --buildings <folder>   take the building tiles from another folder;  --no-buildings   leave them out (a quick look only)
"""
import argparse, html, json, re, shutil, sys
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
footer a{display:inline-block;min-block-size:2.75rem;line-height:2.75rem}
.hero{display:block;inline-size:100%;block-size:auto;max-block-size:40svh;object-fit:cover;border-radius:.5rem;background:#0b1a26}figure{margin:0 0 .75rem}figcaption{font-size:.917rem;color:#555}@media (max-width:40em){.hero{max-block-size:26svh}h1{margin-block-start:.25rem}}
#find{margin-block:.75rem 1rem}#find label{display:block;font-weight:600;font-size:1.083rem}#find .row{display:flex;gap:.5rem;flex-wrap:wrap;margin-block:.35rem}
#find input{flex:1 1 13rem;min-inline-size:0;box-sizing:border-box;font:inherit;padding:.5rem .75rem;min-block-size:2.75rem;border:1px solid #767676;border-radius:.4rem;color:#222;background:#fff}
#find button{font:inherit;font-weight:600;min-block-size:2.75rem;padding-inline:1.1rem;border:0;border-radius:.4rem;background:#1a4f8a;color:#fff;cursor:pointer}
#find p{margin-block:.35rem}#findmsg:not(:empty){font-weight:600;border-inline-start:.25rem solid #a33;padding-inline-start:.6rem}"""

# 2.10.0 start page address box. A town comes from the maps' own labels; anything with a number goes to the US Census geocoder, asked
# as the map pages ask it (extras.js geoQs: Oregon, then California, then as typed). The smallest map whose red line holds the
# spot opens, with the spot in the link's # part, which browsers do not send to the site. Typed text is only ever set as text.
HOME_JS = r"""(function(){"use strict";
var H=JSON.parse(document.getElementById("homedata").textContent),$=function(i){return document.getElementById(i)},f=$("find"),q=$("place"),msg=$("findmsg"),busy=false;
H.maps.forEach(function(m){m.line=m.line.map(function(r){var o=r.slice();for(var i=2;i<o.length;i++)o[i]+=o[i-2];return o.map(function(x){return x/1e5})})});
function holds(m,lon,lat){var b=m.box,u=(lon-b[0])/(b[2]-b[0]),v=(b[3]-lat)/(b[3]-b[1]),s=false;
m.line.forEach(function(r){for(var i=0,j=r.length-2;i<r.length;j=i,i+=2){var xi=r[i],yi=r[i+1],xj=r[j],yj=r[j+1];if((yi>v)!==(yj>v)&&u<(xj-xi)*(v-yi)/(yj-yi)+xi)s=!s}});return s}
function pick(lon,lat){for(var i=0;i<H.maps.length;i++)if(holds(H.maps[i],lon,lat))return H.maps[i];return null}
function link(m,lon,lat,t){return m.folder+"/#at="+lat.toFixed(5)+","+lon.toFixed(5)+"&q="+encodeURIComponent(t)}
function norm(s){return s.toLowerCase().replace(/[.,]/g," ").replace(/\s+(or|ore|oregon)\s*$/,"").replace(/\s+/g," ").trim()}
function town(s){var n=norm(s);for(var k in H.towns)if(norm(k)===n)return{name:k,at:H.towns[k]};return null}
function census(a){return new Promise(function(ok,no){var cb="censusCb"+Date.now(),s=document.createElement("script"),t=setTimeout(function(){end();no(new Error("timeout"))},15000);
function end(){clearTimeout(t);window[cb]=function(){};s.remove()}
window[cb]=function(j){end();ok(((j||{}).result||{}).addressMatches||[])};s.onerror=function(){end();no(new Error("not reached"))};
s.src="https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address="+encodeURIComponent(a)+"&benchmark=Public_AR_Current&format=jsonp&callback="+cb;document.head.appendChild(s)})}
function asks(a){if(/\b(OR|CA)\b/.test(a)||/oregon|california/i.test(a))return[a];var st=function(s){return/\d{5}(-\d{4})?\s*$/.test(a)?a.replace(/,?\s*(\d{5}(-\d{4})?)\s*$/,", "+s+" $1"):a+", "+s};return[st("OR"),st("CA"),a]}
function say(t){msg.textContent=t}
function open(lon,lat,t){var m=pick(lon,lat);if(!m){say(t+" is outside the Rogue River basin, so none of these maps cover it.");return false}
say("Opening the "+m.name+" map at "+t+".");location.href=link(m,lon,lat,t);return true}
async function go(){var a=q.value.trim();if(!a){say("Type a town or a street address first.");q.focus();return}
var t=town(a);if(t){if(pick(t.at[0],t.at[1]))open(t.at[0],t.at[1],t.name);else say(t.name+" is on the Rogue River map, just outside the watershed line. Open the map below and tap a spot inside the line.");return}
if(!/\d/.test(a)){say("No town called \""+a+"\" on these maps. Try a street address with its town, or open a map below and tap your spot.");return}
if(busy)return;busy=true;say("Asking the US Census geocoder...");
try{var first=null,hit=null,qs=asks(a);for(var i=0;i<qs.length&&!hit;i++){var ms=await census(qs[i]);first=first||ms[0];hit=ms.find(function(m){return pick(m.coordinates.x,m.coordinates.y)})}
var m=hit||first;if(m)open(m.coordinates.x,m.coordinates.y,m.matchedAddress);else say("The US Census geocoder has no match for \""+a+"\". Check the number and street and add the town, or open a map below and tap your spot.")}
catch(e){say("The US Census geocoder could not be reached. Open a map below and tap your spot.")}busy=false}
f.addEventListener("submit",function(e){e.preventDefault();go()});q.addEventListener("input",function(){if(!busy)say("")});f.hidden=false;
window.__home={pick:pick,town:town,link:link,asks:asks,H:H}})();"""


def find(src: Path, prefix: str) -> Path:
    rx = re.compile(re.escape(prefix) + r" \d{1,2} \d{1,2} \d{2}\.html$")
    hits = sorted(p for p in src.iterdir() if p.is_file() and rx.match(p.name))
    if len(hits) != 1:
        sys.exit(f"build_site: expected one file named '{prefix} M D YY.html' in {src}, found {len(hits)}: {[p.name for p in hits]}")
    return hits[0]


HERO_ALT = "3D map of the Rogue River basin with a pink line running from Ashland through Bear Creek and the Rogue River to the Pacific."
HERO_CAP = "Pink: water's path from Ashland City Hall to the Pacific."

# 2.10.0 start page only: dark like the maps, the picture across the full width, the address box on it, the maps as cards
HOME_CSS = """body{max-inline-size:none;margin:0;padding:0;background:#0b0f14;color:#e8eef3;color-scheme:dark}
a{color:#bfe3ff}:focus-visible{outline-color:#ffd34d}main,footer{display:block}
.wrap{max-inline-size:72rem;margin-inline:auto;padding-inline:clamp(1rem,4vw,2rem)}
figure{margin:0;background:#0b0f14}.hero{inline-size:100%;block-size:auto;max-block-size:none;border-radius:0;object-fit:contain}
figcaption{color:#b3c2cf;padding-block:.4rem}
.start{display:grid;gap:clamp(1rem,4vw,3rem);align-items:center;padding-block:.5rem 1.5rem}
h1{font-size:clamp(1.6rem,1.1rem + 2.4vw,2.75rem);line-height:1.12;margin:0 0 .5rem;text-wrap:balance}
.start p{margin-block:.35rem}.start .brand{margin:0 0 .25rem;color:#f4a51c;font-weight:600}.lede{font-size:1.083rem;color:#d4dee6}
#find{margin:0;background:#121a22;border:1px solid #2a3742;border-radius:.8rem;padding:1rem}
#find input{background:#0b0f14;color:#e8eef3;border-color:#7f929f}#find button{background:#f4a51c;color:#1a1206}
.meta,.area{color:#b3c2cf}#findmsg:not(:empty){border-color:#ffb4a6}.est{font-size:1rem}
h2{font-size:1.5rem;margin-block:0 .75rem}section{padding-block:2rem;border-block-start:1px solid #1d2832}
.cards{list-style:none;margin:0;padding:0;display:grid;gap:.75rem;grid-template-columns:repeat(auto-fill,minmax(min(100%,16rem),1fr))}
.refs{grid-template-columns:repeat(auto-fill,minmax(min(100%,12.5rem),1fr))}.cards li{position:relative;background:#121a22;border:1px solid #2a3742;border-radius:.8rem;padding:.9rem 1rem}
.cards li:hover{border-color:#f4a51c}.cards a{font-weight:600;font-size:1.167rem;text-decoration:none;color:#e8eef3}.cards a::after{content:"";position:absolute;inset:0}
.cards p{margin:.25rem 0 0;color:#d4dee6}.cards .area{float:inline-end}
.fine{font-size:.917rem;color:#b3c2cf;max-inline-size:50rem}.fine h2{color:#e8eef3;margin-block-start:1.5rem}.fine h2:first-child{margin-block-start:0}.fine a,footer a{color:#bfe3ff}.cite{background:#121a22}footer{color:#b3c2cf;margin:0;padding-block:1rem 2rem}
@media (max-width:40em){figcaption{padding-block:.3rem}.start{padding-block:.25rem 1.25rem}.start{gap:.4rem}.start>div{display:contents}.start .lede{font-size:1rem;order:1}.start h1,.start .brand{margin:0}figcaption{font-size:.8rem;padding-block:.15rem}#find{padding:.8rem}h1{margin-block:0 .4rem}}
@media (min-width:56em){.start{grid-template-columns:1fr minmax(24rem,28rem);padding-block:1rem 2.5rem}}"""


def webp_size(p: Path) -> tuple[int, int]:
    """Width and height of a lossy (VP8) webp, from its header."""
    b = p.read_bytes()[:30]
    if b[:4] != b"RIFF" or b[12:16] != b"VP8 ": sys.exit(f"build_site: {p.name} should be a lossy webp")
    return int.from_bytes(b[26:28], "little") & 0x3FFF, int.from_bytes(b[28:30], "little") & 0x3FFF


def version(src: Path) -> tuple[str, str]:
    t = (src / "CITATION.cff").read_text(encoding="utf-8") if (src / "CITATION.cff").exists() else ""
    v = re.search(r'^version:\s*"?([^"\n]+)"?', t, re.M); d = re.search(r'^date-released:\s*"?([^"\n]+)"?', t, re.M)
    ds = d.group(1).strip() if d else ""
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", ds):
        y, m, dd = map(int, ds.split("-")); ds = f"{MONTHS[m - 1]} {dd}, {y}"
    return (v.group(1).strip() if v else ""), ds


def page(title: str, body: str, lang: str = "en", root: str = "", css: str = "") -> str:
    return f"""<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="text-scale" content="scale">
<title>{html.escape(title)}</title>
<meta name="description" content="Interactive 3D maps of the Rogue River basin in southern Oregon: drop a leaf and follow the water to the Pacific.">
<style>{CSS}{css}</style>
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
    ap.add_argument("--buildings", type=Path, default=None); ap.add_argument("--no-buildings", action="store_true")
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
        b = (a.buildings or src / "buildings") / key
        if b.is_dir() and not a.no_buildings:
            shutil.copytree(b, out / folder / "buildings" / key)
            n_b = sum(1 for _ in b.glob("*.json")); print(f"  {folder}/buildings/{key}/ <- {n_b:,} files")

    ver, date = version(src)
    lis = "\n".join(f'<li><span class="area">{html.escape(area)}</span><a href="{f}/">{html.escape(name)}</a><p>{html.escape(desc)}</p></li>'
                    for f, _, name, desc, area in PAGES)
    es = lambda f, s: s if f.endswith("/es") else ""
    order = ["guides", "guides/es", "methods", "reference"]; rows = {f: (name, desc) for f, _, name, desc in OTHER}
    if 'id="teach"' in (src / "src" / "guides.html").read_text(encoding="utf-8"): rows["guides/#teach"] = ("For teachers", "Classroom activities to use with the maps."); order.insert(1, "guides/#teach")
    other = "\n".join(f'<li><a href="{f}{"" if "#" in f else "/"}"{es(f, HREF_ES)}>{html.escape(rows[f][0])}</a><p{es(f, LANG_ES)}>{html.escape(rows[f][1])}</p></li>' for f in order)
    # 2.10.0: the picture and the address box
    pic = find_box = ""
    if (src / "home-wide.webp").is_file():
        for n in ("home-wide.webp", "home-phone.webp"): shutil.copy2(src / n, out / n)
        (w, h), (pw, ph) = webp_size(src / "home-wide.webp"), webp_size(src / "home-phone.webp")
        pic = f"""<figure><picture><source media="(max-width: 40em)" srcset="home-phone.webp" width="{pw}" height="{ph}"><img class="hero" src="home-wide.webp" width="{w}" height="{h}" fetchpriority="high" alt="{html.escape(HERO_ALT)}"></picture><figcaption class="wrap">{html.escape(HERO_CAP)}</figcaption></figure>"""
    if (src / "home.json").is_file():
        hd = json.loads((src / "home.json").read_text(encoding="utf-8")); fold = {k: f for f, k in KEYS.items()}
        for m in hd["maps"]: m["folder"] = fold[m["key"]]
        opts = "".join(f'<option value="{html.escape(t)}">' for t in hd["towns"])
        find_box = f"""<form id="find" hidden>
<label for="place">Type a town or street address</label>
<div class="row"><input id="place" name="place" type="text" list="towns" autocomplete="street-address" enterkeyhint="go" aria-describedby="findnote findmsg" maxlength="120"><button type="submit">Show my water's path</button></div>
<datalist id="towns">{opts}</datalist>
<p id="findmsg" role="status"></p>
<p class="est"><strong>Times are estimates.</strong> Each comes with a range.</p>
<p class="meta" id="findnote">Towns come from these maps. A street address is sent to the US Census geocoder to find it.</p>
</form>
<noscript><p>To start, open a map below and tap your spot.</p></noscript>"""
        find_js = f"""
<script type="application/json" id="homedata">{json.dumps(hd, separators=(",", ":")).replace("<", chr(92) + "u003c")}</script>
<script>{HOME_JS}</script>"""
    else: find_js = ""
    body = f"""{pic}
<div class="wrap start"><div><p class="brand">Rogue Valley watershed leaf simulator</p>
<h1>Where does your water go?</h1>
<p class="lede">Drop a leaf on a 3D map of the Rogue River basin in southern Oregon. It runs downhill to the nearest stream, then floats to the Rogue and the Pacific.</p>
<p class="lede">On the way you see how much water is flowing, how fast it moves and how long the trip takes.</p></div>
{find_box}</div>
<section><div class="wrap"><h2>Open a map</h2>
<ul class="cards">
{lis}
</ul></div></section>
<section><div class="wrap"><h2>Guides and reference</h2>
<ul class="cards refs">
{other}
</ul></div></section>
<section><div class="wrap"><div class="fine"><h2 id="cite">How to cite</h2>
<p><a class="doi" href="https://doi.org/{DOI}" aria-label="DOI {DOI}"><span>DOI</span><span>{DOI}</span></a></p>
<p class="cite">Ben The Builder Inc. (2026). <em>Rogue Valley watershed leaf simulator</em>{f" (Version {html.escape(ver)})" if ver else ""} [Computer software]. Zenodo. <a href="https://doi.org/{DOI}">https://doi.org/{DOI}</a></p>
<p>This DOI always points to the latest version; each version also has its own DOI on the Zenodo record. Please also cite the data you use; the methods page lists every source.</p>
<h2>Licenses</h2>
<ul>
<li>Code: <a href="{REPO}/blob/main/LICENSE">MIT</a>.</li>
<li>Page text and processed data: <a href="{REPO}/blob/main/LICENSE-DATA.md">CC BY 4.0</a>.</li>
<li>three.js r147: MIT. Source data keep their own terms; see <a href="{REPO}/blob/main/THIRD_PARTY_NOTICES.md">third-party notices</a>.</li>
</ul>
<h2>About this tool</h2>
<p><strong>Beta{f", version {html.escape(ver)}" if ver else ""}{f", {html.escape(date)}" if date else ""}.</strong> We are still testing this tool. Travel times are estimates, and we found no timed trip on these rivers to check them against, so please don't use it for flood or safety decisions. For flood safety, follow the National Weather Service and local emergency managers.</p>
<p>Every number on the maps names its source and date. The maps need a current browser with 3D graphics (WebGL). They are large pages (about 1.4 to 3 MB) and load best on Wi-Fi.</p>
<p>Not an official product of USGS, NOAA, EPA, USDA, the US Census Bureau, the State of Oregon or Jackson County; no endorsement is implied. Travel times are model estimates, not forecasts or flood warnings.</p></div></div></section>
<footer class="wrap">Ben The Builder Inc &middot; Ashland, Oregon &middot; <a href="https://benthebuilderinc.com">benthebuilderinc.com</a><br><a href="{REPO}">Source code, data and change log on GitHub</a> &middot; <a href="{REPO}/issues">Report a problem</a></footer>{find_js}"""
    (out / "index.html").write_text(page("Rogue Valley watershed leaf simulator | Ben The Builder Inc", body, css="\n" + HOME_CSS), encoding="utf-8", newline="\n")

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
