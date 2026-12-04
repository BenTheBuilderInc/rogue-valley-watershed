"""Build the shared reference page (Watershed reference 12 1 26.html) from the ref_*.json files that ref_*.py write.
One page for all watersheds: a stream lookup (every NHDPlus V2 reach in the Rogue basin, with NorWeST August stream
temperature and EPA StreamCat watershed figures), gauge flow statistics, public drinking-water intakes, a glossary and
further reading. Run after the ref_*.py scripts and build_pages.py:  python build_reference.py"""
import json, urllib.parse
from common import ROOT, DATA, load_json
from build_pages import PAGES, fname, VERSION, REF_NAME, METHODS_NAME, GUIDES_NAME, GUIDES_ES_NAME

SRC = ROOT / "src"
# A reach belongs to the most specific page whose main stream it flows down (Ashland Creek before Bear Creek, etc.).
PAGE_STREAM = [("ashland", "Ashland Creek"), ("wagner", "Wagner Creek"), ("bear", "Bear Creek"), ("applegate", "Applegate River"),
               ("illinois", "Illinois River"), ("littlebutte", "Little Butte Creek"), ("evans", "Evans Creek")]
NESTED = {"ashland": "bear", "wagner": "bear"}          # page -> the page it drains to (when not the Rogue)

def main():
    fl = load_json("flowlines_171003.geojson")["features"]
    mouth = [f for f in fl if f["properties"]["gnis_name"] == "Rogue River" and f["properties"]["terminalfl"] == 1]
    term = mouth[0]["properties"]["terminalpa"]
    P = {f["properties"]["hydroseq"]: f["properties"] for f in fl if f["properties"]["terminalpa"] == term}
    nw = load_json("ref_norwest.json"); sc = load_json("ref_streamcat.json")
    gs = load_json("ref_gauge_stats.json"); it = load_json("ref_intakes.json"); gl = load_json("ref_glossary.json")
    floods = load_json("floods.json") if (DATA / "floods.json").exists() else {}
    names, ni = [], {}
    def nidx(s):
        if s not in ni: ni[s] = len(names); names.append(s)
        return ni[s]
    # each page's outlet: the largest reach with the page's stream name that flows into the stream it drains to
    # (there are other "Bear Creek"s in the basin; only the one that joins the Rogue with the largest area counts)
    nm_ = lambda h: (P[h]["gnis_name"] or "").strip() if h in P else ""
    parent = {k: ("Bear Creek" if k in NESTED else "Rogue River") for k, _ in PAGE_STREAM}
    outlet = {}
    for k, s in PAGE_STREAM:
        cand = [h for h, p in P.items() if nm_(h) == s and nm_(p["dnhydroseq"]) == parent[k]]
        if cand: outlet[max(cand, key=lambda h: P[h]["totdasqkm"] or 0)] = k
    # page for each reach: the first outlet met walking downstream (Wagner Creek reaches -> wagner, not bear); else rogue
    memo = {}
    def page_of(h):
        chain = []
        while h in P and h not in memo:
            chain.append(h); h = P[h]["dnhydroseq"]
        key = memo.get(h, "rogue")
        for x in reversed(chain):        # from downstream up: an outlet sets the page for everything above it
            if x in outlet and (key == "rogue" or NESTED.get(outlet[x]) == key): key = outlet[x]
            memo[x] = key
        return memo[chain[0]] if chain else key
    rows = []
    for h, p in sorted(P.items()):
        c = str(p["comid"])
        t = nw["t"].get(c); m = sc["m"].get(c)
        rows.append([p["comid"], nidx((p["gnis_name"] or "").strip()), page_of(h), round((p["pathlength"] or 0) * 0.621371, 1),
                     round(p["totdasqkm"] or 0, 1), p["streamorde"], t or None, m or None])
    pk = sorted({r[2] for r in rows}); pki = {k: i for i, k in enumerate(pk)}
    for r in rows: r[2] = pki[r[2]]
    gauges = {g["id"]: g for g in load_json("gauges.json")}
    data = {
        "version": VERSION, "names": names, "pages": [[k, PAGES[k][0], fname(PAGES[k][0])] for k in pk], "rows": rows,
        "norwest": nw["meta"], "streamcat": sc["meta"],
        "gstats": {"meta": gs["meta"], "g": {k: dict(v, da=gauges.get(k, {}).get("da_sqmi"), fl=(floods.get(k, {}).get("top") or [None])[0], flyrs=floods.get(k, {}).get("years")) for k, v in gs["g"].items()}},
        "intakes": it, "glossary": gl,
    }
    blob = json.dumps(data, separators=(",", ":")).replace("</", "<\\/")
    nav = " ".join(f'<a href="{urllib.parse.quote(fname(v[0]))}">{v[0]}</a>' for v in PAGES.values())
    html = (SRC / "reference.html").read_text(encoding="utf-8")
    html = (html.replace("{{NAV}}", nav).replace("{{METHODS}}", urllib.parse.quote(METHODS_NAME))
                .replace("{{GUIDES}}", urllib.parse.quote(GUIDES_NAME)).replace("{{GUIDES_ES}}", urllib.parse.quote(GUIDES_ES_NAME))
                .replace("{{VERSION}}", VERSION))
    i = html.index("{{DATA}}"); html = html[:i] + blob + html[i + len("{{DATA}}"):]
    out = ROOT / REF_NAME
    out.write_text(html, encoding="utf-8")
    for k in pk: print(f"  {k}: {sum(1 for r in rows if r[2] == pki[k])} reaches, outlet area "
                       f"{next((P[h]['totdasqkm'] for h, v in outlet.items() if v == k), 'n/a')} km2")
    nt = sum(1 for r in rows if r[6]); ns = sum(1 for r in rows if r[7])
    print(f"wrote {out.name} {out.stat().st_size/1e3:.0f} KB: {len(rows)} reaches, {nt} with NorWeST, {ns} with StreamCat, "
          f"{len(gs['g'])} gauges, {len(it['intakes'])} intakes, {len(gl['terms'])} terms")

if __name__ == "__main__":
    main()
