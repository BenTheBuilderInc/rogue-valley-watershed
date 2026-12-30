"""Browser checks of round 4, step A: the first view after a leaf (2.10.0), on the BUILT SITE, through Edge. Run it alone (GPU).

    python tests/test_round4_browser.py --site <built site folder> [--only first,sharp,settings,basin,maps,labels,north,trip,late,games]

USGS services are stubbed or blocked, so the maps use typical flow. Sharpness is measured in a picture of the screen, not read from the code."""
import argparse, functools, io, json, os, re, socketserver, sys, threading
from playwright.sync_api import sync_playwright
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from overlay import Overlay
from test_six_fixes_browser import FOLD, PH, DT
ASH, EV = "#at=42.19692,-122.71442", "#at=42.60,-123.10"
SPOTS = {"ashland": ASH, "bear": ASH, "rogue": ASH, "evans": EV, "wagner": "#at=42.2050,-122.7950", "applegate": "#at=42.25,-123.05", "illinois": "#at=42.20,-123.65", "littlebutte": "#at=42.40,-122.60"}
MAPS4 = ("ashland", "bear", "rogue", "evans")
# where the leaf really is (from the stream data): [the creek it is on, the next named stream on its way]. A stretch with no name counts to the one above it
ON = "() => { const W = window.__shed, L = W.state.leaf, nm = (i) => W.D.names[W.S.n[i]] || ''; let own = ''; for (let k = 0; k <= L.pi; k++) own = nm(L.path[k]) || own; return [own, L.path.slice(L.pi).map(nm).find((x) => x && x !== own) || '']; }"
SEEN = "() => { const s = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }; return [...document.querySelectorAll('#labels .lbl')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => ({ k: e.classList[1], t: e.textContent.replace(/\\n/g, ' '), r: s(e), turned: /rotate|matrix/.test(e.style.transform) })); }"
COVER = "() => ['#cardwrap', 'header.top', '#shcolors', '#shfollowleaf', '#shwholetrip', '#shtrip', '#shdock', '#strip'].flatMap((q) => [...document.querySelectorAll(q)]).filter((e) => !e.hidden && e.getBoundingClientRect().height > 0).map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })"
BOX = lambda a, b, m=2: a[0] < b[2] - m and b[0] < a[2] - m and a[1] < b[3] - m and b[1] < a[3] - m
SCREEN = "(p) => { const W = window.__shed, m = document.getElementById('map').getBoundingClientRect(), v = p.clone().project(W.camera); return [m.left + (v.x + 1) / 2 * m.width, m.top + (1 - v.y) / 2 * m.height]; }"
SET = "([k, v]) => { const e = document.getElementById('show' + k); e.checked = v; e.dispatchEvent(new Event('change', { bubbles: true })); }"
NLDI = {"position": {"features": [{"properties": {"comid": "23921000"}}]}, "basin": {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {"type": "Polygon", "coordinates": [[[-122.75, 42.10], [-122.68, 42.10], [-122.68, 42.19], [-122.75, 42.19], [-122.75, 42.10]]]}}]}}

SIZES4 = (("360", (360, 640, True)), ("375", (375, 812, True)), ("768", (768, 1024, True)), ("820", (820, 1180, True)), ("1440", (1440, 900, False)))
UI = "() => { const m = document.getElementById('map').getBoundingClientRect(); return ['#cardwrap', 'header.top > *', '#shcolors', '#shfollow > *', '#shdock', '#strip', '#shground', '#panel', '#gpanel', '#flybar', '#flycap', '#shnorth'].flatMap((q) => [...document.querySelectorAll(q)]).filter((e) => !e.hidden && e.getBoundingClientRect().height > 0).map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.tagName, r.left, r.top, r.right, r.bottom]; }); }"
NORTH = """() => { const e = document.getElementById('shnorth'); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(), W = window.__shed, c = W.controls.target, a = c.clone().project(W.camera), n = c.clone(); n.z -= W.camera.position.distanceTo(c) * .05; n.project(W.camera); const m = document.getElementById('map').getBoundingClientRect();
  const real = Math.atan2((n.x - a.x) * m.width, (n.y - a.y) * m.height) * 180 / Math.PI, drawn = +/rotate\\((-?\\d+)/.exec(e.querySelector('g').getAttribute('transform'))[1]; let off = Math.abs(((real - drawn) % 360 + 540) % 360 - 180);
  return { r: [r.left, r.top, r.right, r.bottom], off, name: e.getAttribute('aria-label'), role: e.getAttribute('role'), leaf: (() => { const p = W.leafSprite, v = p.position.clone().project(W.camera); return p.visible ? [m.left + (v.x + 1) / 2 * m.width, m.top + (1 - v.y) / 2 * m.height] : null; })(), lbl: [...document.querySelectorAll('#labels .lbl')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => { const q = x.getBoundingClientRect(); return [x.textContent, q.left, q.top, q.right, q.bottom]; }) }; }"""
# every point of the drawn path and the start point, on screen, against everything that covers the map
WAY = """() => { const W = window.__shed, L = W.state.leaf, m = document.getElementById('map').getBoundingClientRect(), v = new THREE.Vector3(), uv = [[L.u0, L.v0], ...L.overland, ...W.leafLines().flat()]; return uv.map((q) => { v.set((q[0] - .5) * W.D.wkm, W.heightUV(q[0], q[1]) / 1000 * W.D.vex, (q[1] - .5) * W.D.hkm).project(W.camera); return [m.left + (v.x + 1) / 2 * m.width, m.top + (1 - v.y) / 2 * m.height]; }); }"""
# for each name of a stream on the leaf's way: distance on screen from its box to the path and to the nearest other line, from the page's own lines
NEAREST = """() => { const W = window.__shed, m = document.getElementById('map').getBoundingClientRect(), px = (a, i) => { const v = new THREE.Vector3(a[i], a[i + 1], a[i + 2]).project(W.camera); return v.z < 1 ? [m.left + (v.x + 1) / 2 * m.width, m.top + (1 - v.y) / 2 * m.height] : null; };
  const names = [...document.querySelectorAll('#labels .lbl.n')].filter((e) => e.style.display !== 'none').map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent.replace(/\\n/g, ' '), r: [r.left, r.top, r.right, r.bottom], own: 1e9, other: 1e9 }; }), on = window.__shed.state.leaf.path, S = W.S;
  const gap = (p, r) => Math.hypot(Math.max(r[0] - p[0], 0, p[0] - r[2]), Math.max(r[1] - p[1], 0, p[1] - r[3]));
  const path = W.scene.children.find((o) => o.name === 'line-path'); const pts = []; for (const c of path.children) { const A = c.geometry.attributes.iA.array, B = c.geometry.attributes.iB.array; for (let i = 0; i < A.length; i += 3) { const a = px(A, i), b = px(B, i); if (a && b) for (let k = 0; k <= 8; k++) pts.push([a[0] + (b[0] - a[0]) * k / 8, a[1] + (b[1] - a[1]) * k / 8]); } }
  const near = names.map((n) => pts.filter((p) => gap(p, n.r) < 60)); for (const n of names) for (const p of pts) n.own = Math.min(n.own, gap(p, n.r));
  const put = (a, b, nm) => { if (!a || !b) return; const s = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4) || 1; if (s > 400) return; for (let k = 0; k <= s; k++) { const p = [a[0] + (b[0] - a[0]) * k / s, a[1] + (b[1] - a[1]) * k / s]; names.forEach((n, j) => { if (nm && nm === n.t.replace(/^to /, '')) return; const d = gap(p, n.r); if (d < n.other && d < 60 && !near[j].some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 7)) n.other = d; }); } };
  // streams from the stored data, so each is known by name (more of the same creek is still its own line); the smallest only while they are drawn
  const tiles = W.scene.children.find((o) => o.name === 'line-streams').children, small = tiles.some((c) => c.geometry.small && c.visible), set = new Set(on), at = (q) => px([(q[0] - .5) * W.D.wkm, W.heightUV(q[0], q[1]) / 1000 * W.D.vex, (q[1] - .5) * W.D.hkm], 0);
  for (let i = 0; i < W.NIN; i++) { if (set.has(i) || S.o[i] < 2 && !small) continue; const [a, b] = W.segPts(i); let p = null; for (let k = a; k < b; k++) { const q = at([W.XY[2 * k], W.XY[2 * k + 1]]); if (p) put(p, q, W.D.names[S.n[i]]); p = q; } }
  const G = W.scene.children.find((o) => o.name === 'line-roads'); if (G && G.visible) for (const c of G.children) { const A = c.geometry.attributes.iA.array, B = c.geometry.attributes.iB.array; for (let i = 0; i < A.length; i += 3) put(px(A, i), px(B, i)); }
  return names.map((n) => [n.t, Math.round(n.own * 10) / 10, Math.round(n.other * 10) / 10]); }"""


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--site", required=True); ap.add_argument("--only", default="")
    a = ap.parse_args(); only = set(filter(None, a.only.split(","))); want = lambda g: not only or g in only
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Overlay, directory=a.site)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start(); base = f"http://127.0.0.1:{srv.server_address[1]}/"; fails, n = [], [0]

    def check(name, cond, detail=""):
        n[0] += 1; print((("ok   " if cond else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))[:420], flush=True)
        if not cond: fails.append(name)
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel=os.environ.get("PW_CHANNEL") or "msedge", args=[] if os.environ.get("WS_GPU") else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])

        def ctx_(size, calm=True, saved=None):
            w, h, coarse = size; c = br.new_context(viewport={"width": w, "height": h}, has_touch=coarse, is_mobile=coarse, device_scale_factor=2 if coarse else 1, reduced_motion="reduce" if calm else "no-preference")
            pg = c.new_page(); pg.errs = []; pg.on("pageerror", lambda e: pg.errs.append(str(e)))
            if saved is not None: pg.add_init_script("try { if (!sessionStorage.t4) { sessionStorage.t4 = 1; localStorage.setItem('wsLayers', %s); } } catch (e) {}" % json.dumps(saved))
            js = lambda b: (lambda r: r.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=json.dumps(b)))
            pg.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: r.abort()); pg.route(re.compile(r"epqs\.nationalmap\.gov"), js({"value": 1900}))
            pg.route(re.compile(r"nldi/linked-data/comid/position"), js(NLDI["position"])); pg.route(re.compile(r"nldi/linked-data/comid/.*basin"), js(NLDI["basin"])); return c, pg

        def go(pg, key, hash_=None, wait=2500):
            pg.goto("about:blank"); pg.goto(base + FOLD[key] + "/" + (hash_ or SPOTS[key]), wait_until="load", timeout=120000)
            pg.wait_for_function("() => window.__shed && window.__shed.state.leaf && window.__shell && window.__shell.follow", timeout=90000); pg.wait_for_timeout(wait)
        drawn = lambda pg: pg.evaluate("() => (window.__shed.drawn ? window.__shed.drawn() : {})")
        key = lambda pg: pg.evaluate("() => window.__shed.mapKey().map((x) => x.t)")

        if want("first"):
            for k in MAPS4:
                for size, tag in ((PH, "phone"), (DT, "computer")):
                    c, pg = ctx_(size, calm=False); go(pg, k); t = f"first {k} {tag}"
                    d = drawn(pg); check(f"{t}: the path, streams, highways and the edge are drawn; height lines, canals, city limits and the outline are not", {"path", "pathedge", "streams", "roads", "edge"} <= set(d) and not {"contours", "canals", "cities", "basin"} & set(d), sorted(d))
                    boxes = pg.evaluate("() => Object.fromEntries(['labels','roads','contours','cities','canals','swarm','snow','res'].map((k) => [k, [document.getElementById('show' + k).checked, window.__shed.state[k]]]))")
                    check(f"{t}: Settings shows what is on", all(x[0] == x[1] == (q in ("labels", "roads")) for q, x in boxes.items()), boxes)
                    seen, got, bad, on = set(), set(), [], []
                    for _ in range(10):          # 5 seconds of the moving leaf
                        on.append(pg.evaluate(ON)); L = pg.evaluate(SEEN); cover = pg.evaluate(COVER); leaf = pg.evaluate(f"() => ({SCREEN})(window.__shed.leafSprite.position)"); mid = [leaf[0] - 12, leaf[1] - 12, leaf[0] + 12, leaf[1] + 12]
                        names = [x for x in L if x["k"] == "n" or x["t"] == "I-5"]; seen |= {x["t"] for x in names}; got |= {x["k"] for x in L}
                        for x in names:
                            if x["turned"] or x["r"][0] < 0 or x["r"][2] > size[0]: bad.append((x["t"], "turned or cut off"))
                            if BOX(x["r"], mid): bad.append((x["t"], "on the leaf"))
                            if any(BOX(x["r"], q) for q in cover): bad.append((x["t"], "under the card or a button"))
                            if any(y is not x and BOX(x["r"], y["r"], 3) for y in L): bad.append((x["t"], "on another name"))
                        pg.wait_for_timeout(500)
                    owns, tos = {x[0] for x in on} - {""}, {x[1] for x in on} - {""}
                    check(f"{t}: the creek the leaf is on is named", owns and owns <= seen, (sorted(owns), sorted(seen)))
                    # Bear only (12 29 26): I-5 runs beside Bear Creek, and a name that cannot stand nearer its own line than any other is not shown. There one of the next streams is enough
                    check(f"{t}: the stream it goes to next is named in view", tos and (any if " bear " in t else all)(x in seen or f"to {x}" in seen for x in tos), (sorted(tos), sorted(seen)))
                    check(f"{t}: names are upright, whole, and clear of the leaf, the card, the buttons and each other", not bad, bad[:3])
                    if k in ("bear", "rogue"): check(f"{t}: the freeway is named", "I-5" in seen, sorted(seen))
                    check(f"{t}: no height, canal, gauge, snow or reservoir tags", not got & {"h", "k", "g", "cs", "cr"}, sorted(got))
                    kt = key(pg); check(f"{t}: the Colors key lists only what is drawn, at most six lines", len(kt) <= 6 and any("Pink" in x for x in kt) and not any(re.search("canal|equal height|city limits|drains", x) for x in kt), kt)
                    check(f"{t}: no page errors", not pg.errs, pg.errs[:2]); c.close()

        if want("sharp"):          # over how many pixels the path's color fades into its edge, whatever color the edge has: from the last pink pixel until the color holds still or turns back
            for k in ("bear", "rogue"):
                for size, tag in ((PH, "phone"), (DT, "computer")):
                    c, pg = ctx_(size); go(pg, k); pg.evaluate("() => { window.__shell.follow.stop(); window.__shed.state.speedIdx = 0; }"); pg.add_style_tag(content="body > :not(#app), #labels, header, #cardwrap, #strip, #shfollow, #shcolors { opacity: 0 !important; }"); pg.wait_for_timeout(500)
                    im = Image.open(io.BytesIO(pg.screenshot())).convert("RGB"); w, h = im.size; px = im.load(); s = w / size[0]; pink = lambda q: q[0] > 230 and q[1] < 95 and 150 < q[2] < 215; widths, soft = [], []
                    for y in range(int(h * .12), int(h * .6), 3):
                        x = 0
                        while x < w - 1:
                            if not pink(px[x, y]): x += 1; continue
                            b = x
                            while b < w - 1 and pink(px[b, y]): b += 1
                            e = b
                            up = px[b, y][1] >= px[b - 1, y][1]
                            while e < min(w - 1, b + 40) and max(abs(px[e, y][i] - px[e - 1, y][i]) for i in range(3)) > 8 and (px[e, y][1] >= px[e - 1, y][1]) == up: e += 1
                            widths.append((b - x) / s); soft.append(e - b); x = b + 1
                    widths.sort(); soft.sort(); m = soft[len(soft) // 2] if soft else 99
                    check(f"sharp {k} {tag}: the path's color ends within 3 pixels of the screen", len(soft) > 20 and m <= 3, f"{len(soft)} crossings, middle value {m} px"); c.close()

        if want("settings"):
            c, pg = ctx_(DT); go(pg, "bear"); draws = pg.evaluate("() => window.__shed.state.draws")
            for k, w in (("contours", "equal height"), ("canals", "irrigation canals"), ("cities", "city limits")):
                pg.evaluate(SET, [k, True]); pg.wait_for_timeout(300); check(f"settings: {k} switched on is drawn and in the key", k in drawn(pg) and any(w in x for x in key(pg)), key(pg))
            check("settings: the choice is saved", json.loads(pg.evaluate("() => localStorage.getItem('wsLayers')") or "{}") == {"contours": True, "canals": True, "cities": True}); check("settings: lines are not painted into the ground picture", pg.evaluate("() => window.__shed.state.draws") == draws)
            pg.evaluate(SET, ["canals", False]); pg.wait_for_timeout(200); check("settings: switched off again it is gone", "canals" not in drawn(pg)); c.close()
            c, pg = ctx_(PH, saved='{"contours":true,"roads":false,"canals":"yes","x":1}'); go(pg, "bear"); d = drawn(pg); b = pg.evaluate("() => ['contours','roads','canals'].map((k) => document.getElementById('show' + k).checked)")
            check("settings: a saved choice wins at the next visit, and anything else in storage is ignored", "contours" in d and "roads" not in d and "canals" not in d and b == [True, False, False], (sorted(d), b))
            c.close(); c, pg = ctx_(PH, saved="not json"); go(pg, "ashland"); check("settings: broken storage does no harm", "path" in drawn(pg) and not pg.errs, pg.errs[:1]); c.close()

        if want("basin"):
            c, pg = ctx_(DT); go(pg, "bear", wait=5000); check("basin: the outline is worked out but not drawn at first", bool(pg.evaluate("() => window.__shed.state.basinLine")) and "basin" not in drawn(pg) and pg.evaluate("() => { const e = document.getElementById('showbasin'); return !!e && !e.checked; }"))
            pg.evaluate(SET, ["basin", True]); pg.wait_for_timeout(300); check("basin: its box draws it, and the key says what it is", "basin" in drawn(pg) and any("drains to your spot" in x for x in key(pg)), key(pg)); c.close()

        if want("labels"):          # a stream's name stands nearer its own line than any other line
            for k in FOLD:
                for size, tag in ((PH, "phone"), (DT, "computer")):
                    c, pg = ctx_(size, calm=False); go(pg, k); bad, seen = [], set()
                    for _ in range(6):
                        for x in pg.evaluate(NEAREST): seen.add(x[0]); x[1] > x[2] + 4 and bad.append(x)          # 4 px: the grain of the page's own map of the lines
                        pg.wait_for_timeout(700)
                    check(f"labels {k} {tag}: every stream name is nearest its own line", seen and not bad, (bad[:3], sorted(seen))); c.close()

        if want("north"):
            for k, sizes in (("ashland", (320, 360, 375, 768, 1440)), ("rogue", (320, 360, 375, 768, 1440)), ("illinois", (375, 1440))):
                for w in sizes:
                    c, pg = ctx_((w, 568 if w == 320 else 640 if w == 360 else 812 if w == 375 else 1024 if w == 768 else 900, w < 1000)); pg.goto(base + FOLD[k] + "/", timeout=120000); pg.wait_for_function("() => window.__shell && window.__shell.follow && document.getElementById('shnorth')", timeout=60000); pg.wait_for_timeout(1500)

                    def look(what):
                        n = pg.evaluate(NORTH); ui = [u for u in pg.evaluate(UI) if u[0] != "shnorth"]
                        if not n: return check(f"north {k} {w} {what}: shown", False)
                        hit = [u[0] for u in ui if BOX(n["r"], u[1:], 0)] + [x[0] for x in n["lbl"] if BOX(n["r"], x[1:], 1)] + (["leaf"] if n["leaf"] and n["r"][0] - 8 < n["leaf"][0] < n["r"][2] + 8 and n["r"][1] - 8 < n["leaf"][1] < n["r"][3] + 8 else [])
                        check(f"north {k} {w} {what}: whole, points north, named, clear of everything", not hit and n["r"][0] >= 0 and n["r"][1] >= 0 and n["r"][2] <= pg.viewport_size["width"] and n["r"][3] <= pg.viewport_size["height"] and n["off"] < 6 and n["role"] == "img" and "north is" in n["name"].lower(), (hit, round(n["off"], 1), n["name"]))
                    look("first view"); go(pg, k); look("leaf")
                    pg.evaluate("() => { const W = window.__shed, c = W.controls; window.__shell.follow.stop(); const o = W.camera.position.clone().sub(c.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), 2.2); W.camera.position.copy(c.target).add(o); }"); pg.wait_for_timeout(600); look("turned")
                    pg.evaluate("() => window.__shell.follow.wholeTrip()"); pg.wait_for_timeout(1500); look("whole trip")
                    pg.evaluate("() => window.__play.start()"); pg.wait_for_timeout(2500); look("flythrough"); c.close()

        if want("trip"):          # the whole trip as the visitor check opens it: a leaf on each map, then the button (seven maps go on to the Rogue River map)
            for k in FOLD:
                for tag, size in SIZES4:
                    c, pg = ctx_(size, calm=False); go(pg, k, wait=1200); pg.evaluate("() => [...document.querySelectorAll('button,a')].filter((e) => e.offsetParent && /whole trip/i.test(e.textContent))[0].click()")
                    if k != "rogue": pg.wait_for_url(re.compile("rogue-river"), timeout=30000)
                    pg.wait_for_function("() => window.__shell && window.__shell.follow && window.__shed.state.leaf && window.__shell.follow.state().trip && !window.__shell.follow.state().moving", timeout=60000); pg.wait_for_timeout(2500)
                    way = pg.evaluate(WAY); ui = pg.evaluate(UI); hits = {}
                    for i, p in enumerate(way):
                        r = 10 if i == 0 else 4
                        if not (r <= p[0] <= size[0] - r and r <= p[1] <= size[1] - r): hits["off screen"] = hits.get("off screen", 0) + 1
                        for u in ui:
                            if u[1] - r < p[0] < u[3] + r and u[2] - r < p[1] < u[4] + r: hits[u[0]] = hits.get(u[0], 0) + 1
                    check(f"trip {k} {tag}: the whole path and its start are clear of every button, card and the arrow", not hits, (hits, [round(x) for x in way[0]])); c.close()

        if want("late"):          # shell.js held back until the leaf from the address is on the map (a slow load): it is still taken up. Found 12 29 26: about one opening in 30 stayed zoomed in
            for k in ("rogue", "bear"):
                c, pg = ctx_(PH, calm=False); held = []; pg.route(re.compile(r"/shell\.js"), lambda r: held.append(r)); pg.goto(base + FOLD[k] + "/" + SPOTS[k], wait_until="commit", timeout=120000)
                try: pg.wait_for_function("() => window.__shed && window.__shed.state.leaf", timeout=60000); early = not pg.evaluate("() => !!(window.__shell && window.__shell.follow)")
                except Exception: early = False
                for r in held: r.continue_()
                pg.wait_for_function("() => window.__shell && window.__shell.follow", timeout=60000); pg.wait_for_timeout(2500)
                s = pg.evaluate("() => window.__shell.follow.state()"); check(f"late {k}: the leaf was dropped before shell.js was ready", early, len(held)); check(f"late {k}: and is followed all the same", s["on"], s); check(f"late {k}: no page errors", not pg.errs, pg.errs[:1]); c.close()

        if want("games"):
            for calm in (False, True):
                c, pg = ctx_(PH, calm=calm); pg.goto(base + "bear-creek/#mode=play", timeout=120000); pg.wait_for_function("() => document.querySelectorAll('#gpanel summary').length > 5", timeout=60000); pg.wait_for_timeout(1200)
                pg.evaluate("() => { window.__how = []; const o = Element.prototype.scrollTo; Element.prototype.scrollTo = function (x) { window.__how.push(x && x.behavior); return o.apply(this, arguments); }; }"); ids = pg.evaluate("() => [...document.querySelectorAll('#gpanel details')].filter((d) => !d.parentElement.closest('details')).map((d) => d.id)"); check(f"games {'calm' if calm else 'moving'}: eight are listed", len(ids) == 8, ids)
                for g in ids:
                    pg.locator(f"#{g} > summary").click(); pg.wait_for_timeout(2000)
                    s = pg.evaluate("""(g) => { const d = document.getElementById(g), p = document.getElementById('gpanel'), h = p.querySelector('.panelhead').getBoundingClientRect(), r = d.querySelector('summary').getBoundingClientRect(), b = d.children[1].getBoundingClientRect(), q = p.getBoundingClientRect(), t = document.elementFromPoint(r.left + 30, r.top + r.height / 2); return { open: d.open, top: r.top - (h.left > r.left + 100 && h.top < r.bottom ? q.top : Math.max(q.top, h.bottom)), end: p.scrollTop + p.clientHeight >= p.scrollHeight - 2, seen: d.contains(t), body: Math.min(b.bottom, q.bottom) - b.top, tall: b.height }; }""", g)
                    check(f"games {'calm' if calm else 'moving'} {g}: opened, at the top of the panel (or, where the panel ends first, all of it in view)", s["open"] and s["seen"] and (-2 <= s["top"] <= 14 and s["body"] >= min(s["tall"], 120) - 1 or s["end"] and s["top"] >= -2 and s["body"] >= s["tall"] - 1), s)
                    pg.locator(f"#{g} > summary").click(); pg.wait_for_timeout(300)
                how = pg.evaluate("() => window.__how"); check(f"games: the panel jumps, no sliding ({'reduced motion' if calm else 'normal motion'})", how and all(x == "auto" for x in how), how[:3]); check("games: no page errors", not pg.errs, pg.errs[:1]); c.close()

        if want("maps"):
            for k in FOLD:
                c, pg = ctx_(DT); go(pg, k, wait=1500); r = pg.evaluate("() => { const W = window.__shed, o = W.drawn ? W.drawn() : {}, L = W.state.leaf, uv = W.leafLines(), m = W.scene.children.find((x) => x.name === 'line-path'); if (!m) return null; const a = m.children[0].geometry.attributes.iA.array, p = uv.flat().map((q) => [(q[0] - .5) * W.D.wkm, (q[1] - .5) * W.D.hkm]); let far = 0; for (let i = 0; i < a.length; i += 3) { let d = 1e9; for (let j = 1; j < p.length; j++) { const [x1, z1] = p[j - 1], dx = p[j][0] - x1, dz = p[j][1] - z1, t = Math.max(0, Math.min(1, ((a[i] - x1) * dx + (a[i + 2] - z1) * dz) / Math.max(dx * dx + dz * dz, 1e-12))); d = Math.min(d, Math.hypot(a[i] - x1 - t * dx, a[i + 2] - z1 - t * dz)); } far = Math.max(far, d); } return { far, limit: W.D.wkm / 1600 * 5 / 2.8, n: o.path }; }")
                check(f"maps {k}: the drawn path stays within its rounding of the stored stream, no page errors", bool(r) and r["far"] <= r["limit"] * 1.01 and not pg.errs, (r, pg.errs[:1])); c.close()
        br.close()
    srv.shutdown(); print(f"{n[0] - len(fails)} of {n[0]} ok"); [print("  failed:", f) for f in fails]; sys.exit(1 if fails else 0)


if __name__ == "__main__": main()
