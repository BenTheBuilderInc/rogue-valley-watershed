"""Browser checks of the round 3 fixes (2.10.0), on the BUILT SITE, through Edge. Run it alone (GPU).

    python tests/test_round3_browser.py --site <built site folder> [--shots <folder>] [--only trip,way,edge,why,card,fly,turn]

USGS heights are answered here (1,900 ft); live gauges are blocked, so the maps use typical flow."""
import argparse, functools, os, re, socketserver, sys, threading
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from overlay import Overlay
from test_six_fixes_browser import FOLD, PH, DT
SMALL = (320, 568, True); ASH = "#at=42.19692,-122.71442"; LONG = "#at=42.15712,-123.35641"          # LONG: the longest line of stream names on any map
# round 4: lines are shapes on the terrain, not paint, and height lines, canals and city limits are off at first. The checks below switch them on in
# Settings first, then ask the map what it is drawing (window.__shed.drawn) where they used to read the colors painted into the ground picture.
DRAWN = "() => Object.keys(window.__shed.drawn())"
ALLON = "() => { for (const k of ['contours', 'cities', 'canals', 'snow', 'res']) { const e = document.getElementById('show' + k); if (!e.checked) { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); } } }"
TAN, VIOLET, GOLD = ("contours",), ("canals",), ("roads",)
LABELS = "() => [...document.querySelectorAll('#labels .lbl')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => [e.classList[1], e.textContent])"
SETS = "() => JSON.stringify([['contours','cities','roads','canals','labels','snow','res','swarm'].map((k) => window.__shed.state[k]), [...document.querySelectorAll('#panel input[type=checkbox]')].map((e) => e.checked), {...localStorage}])"
KEY = "() => window.__shed.mapKey().map((x) => x.t).join(' | ')"


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--site", required=True); ap.add_argument("--shots", default=None); ap.add_argument("--only", default="")
    a = ap.parse_args(); only = set(filter(None, a.only.split(","))); want = lambda g: not only or g in only
    if a.shots: os.makedirs(a.shots, exist_ok=True)
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Overlay, directory=a.site)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start(); base = f"http://127.0.0.1:{srv.server_address[1]}/"; fails, n = [], [0]

    def check(name, cond, detail=""):
        n[0] += 1; print((("ok   " if cond else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))[:460], flush=True)
        if not cond: fails.append(name)
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel="msedge", args=[] if os.environ.get("WS_GPU") else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])

        def ctx_(size, calm=True):
            w, h, coarse = size; c = br.new_context(viewport={"width": w, "height": h}, has_touch=coarse, is_mobile=coarse, device_scale_factor=2 if coarse else 1, reduced_motion="reduce" if calm else "no-preference")
            pg = c.new_page(); pg.errs = []; pg.on("pageerror", lambda e: pg.errs.append(str(e)));
            pg.route(re.compile(r"epqs\.nationalmap\.gov"), lambda r: r.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body='{"value": 1900}'))
            pg.route(re.compile(r"api\.waterdata\.usgs\.gov"), lambda r: r.abort()); return c, pg

        def go(pg, key, hash_=ASH):
            pg.goto("about:blank"); pg.goto(base + FOLD[key] + "/" + hash_, wait_until="load", timeout=120000); pg.wait_for_function("() => window.__shed && window.__shell && window.__shell.shell && window.__shell.follow", timeout=90000)
            pg.wait_for_function("() => window.__shed.state.leaf", timeout=30000); pg.wait_for_timeout(1500)
        shot = lambda pg, name: a.shots and pg.screenshot(path=os.path.join(a.shots, "round 3 " + name + ".png"))
        flow = lambda pg, m: (pg.evaluate("(m) => { const f = document.getElementById('flowmode'); f.value = m; f.dispatchEvent(new Event('change')); }", m), pg.wait_for_timeout(600))
        whole = lambda pg: (pg.evaluate("() => { window.__d0 = window.__shed.state.draws; }"), pg.locator("#shwholetrip").click(), pg.wait_for_timeout(1800))
        ink = lambda pg: set(pg.evaluate(DRAWN)); has = lambda s, c: any(x in s for x in c)
        inview = """(q) => { const W = window.__shed, m = document.getElementById('map').getBoundingClientRect(), a = window.__shell.follow.state().area, v = new THREE.Vector3((q[0] - .5) * W.D.wkm, W.heightUV(q[0], q[1]) / 1000 * W.D.vex, (q[1] - .5) * W.D.hkm).project(W.camera), x = m.left + (v.x + 1) / 2 * m.width, y = m.top + (1 - v.y) / 2 * m.height; return x >= a.l && x <= a.r && y >= a.t && y <= a.b; }"""

        if want("trip"):
            for size, tag in ((PH, "phone"), (DT, "computer")):
                c, pg = ctx_(size); go(pg, "rogue"); pg.evaluate(ALLON); s0 = pg.evaluate(SETS); full = ink(pg); key0 = pg.evaluate(KEY)
                whole(pg); i = ink(pg); lb = pg.evaluate(LABELS); shot(pg, f"whole trip {tag}")
                check(f"trip {tag}: with those layers on, the map draws height lines, canals and highways", has(full, TAN) and has(full, VIOLET) and has(full, GOLD))
                check(f"trip {tag}: the whole-trip picture has none of them", bool(i) and not has(i, TAN + VIOLET + GOLD), sorted(i)[:8])
                check(f"trip {tag}: labels are only towns and streams of the path and the ocean", {x[0] for x in lb} <= {"t", "s", "o"}, sorted({x[0] for x in lb}))
                names = [x[1] for x in lb]; check(f"trip {tag}: towns along the way and the ocean end are named", "Pacific Ocean" in names and sum(t in names for t in ("Ashland", "Talent", "Medford", "Gold Hill", "Grants Pass", "Agness")) >= 5, names)
                over = pg.evaluate("() => { const b = [...document.querySelectorAll('#labels .lbl')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.getBoundingClientRect()); let k = 0; for (let i = 0; i < b.length; i++) { if (b[i].left < -1 || b[i].right > innerWidth + 1) k++; for (let j = i + 1; j < b.length; j++) if (b[i].left < b[j].right - 4 && b[j].left < b[i].right - 4 && b[i].top < b[j].bottom - 4 && b[j].top < b[i].bottom - 4) k++; } return k; }")
                check(f"trip {tag}: no label cut off or on another", over == 0, over)
                d = pg.evaluate("() => window.__shed.state.draws - window.__d0"); pg.wait_for_timeout(1500); d2 = pg.evaluate("() => window.__shed.state.draws - window.__d0"); check(f"trip {tag}: the ground picture is not painted for the view, nor while the leaf moves", d == 0 and d2 == 0, (d, d2))
                k = pg.evaluate(KEY); check(f"trip {tag}: the Colors key lists only what is drawn", "Pink" in k and not re.search(r"canal|contour|equal height|highway|freeway|city limits", k), k)
                check(f"trip {tag}: the visitor's settings and stored choices are untouched", pg.evaluate(SETS) == s0)
                back = lambda why: check(f"trip {tag}: {why} brings the full map back", has(ink(pg), TAN) and has(ink(pg), VIOLET) and {"r"} <= {x[0] for x in pg.evaluate(LABELS)} | ({"r"} if size[2] else set()) and pg.evaluate(KEY) == key0 and pg.evaluate("() => !window.__shed.state.tv") and pg.evaluate(SETS) == s0)
                pg.locator("#shfollowleaf").click(); pg.wait_for_timeout(900); back("Follow the leaf")
                whole(pg); pg.evaluate("() => { const W = window.__shed, c = W.controls; W.camera.position.sub(c.target).multiplyScalar(.6).add(c.target); }"); pg.wait_for_timeout(900); back("zooming in")
                whole(pg); pg.evaluate("() => { const W = window.__shed, c = W.controls, d = W.camera.position.distanceTo(c.target) * .5; c.target.x += d; W.camera.position.x += d; }"); pg.wait_for_timeout(900); check(f"trip {tag}: moving off ends the view", has(ink(pg), TAN) and pg.evaluate("() => !window.__shed.state.tv"))
                whole(pg); pg.evaluate("() => { window.__shed.dropLeaf(.6, .55); }"); pg.wait_for_timeout(900); check(f"trip {tag}: a new leaf starts with the full map", has(ink(pg), TAN) and pg.evaluate("() => !window.__shed.state.tv"))
                pg.evaluate("() => { const e = document.getElementById('showcanals'); e.checked = false; e.dispatchEvent(new Event('change', { bubbles: true })); }"); whole(pg); check(f"trip {tag}: the view starts again", bool(pg.evaluate("() => window.__shed.state.tv")))
                pg.evaluate("() => { const e = document.getElementById('showcities'); e.checked = false; e.dispatchEvent(new Event('change', { bubbles: true })); }"); pg.wait_for_timeout(700); i = ink(pg)
                check(f"trip {tag}: a map setting changed in the view shows at once; canals the visitor turned off stay off", has(i, TAN) and not has(i, VIOLET) and pg.evaluate("() => window.__shed.state.canals === false && !document.getElementById('showcanals').checked")); check(f"trip {tag}: no page errors", not pg.errs, pg.errs[:2]); c.close()

            c, pg = ctx_(PH, False); go(pg, "bear"); pg.locator("#shtrip").click(); pg.wait_for_url(re.compile("rogue-river"), timeout=60000); pg.wait_for_function("() => window.__shed && window.__shed.state.leaf && window.__shell.follow", timeout=60000)
            pg.wait_for_timeout(300); pg.evaluate("() => { window.__shed.controls.enabled = false; }"); pg.wait_for_timeout(900); pg.evaluate("() => { window.__shed.controls.enabled = true; }"); pg.wait_for_timeout(2600)
            check("trip: arriving from a smaller map, a first try that did not take is made again", pg.evaluate("() => !!window.__shell.follow.state().trip && window.__shell.follow.state().moving === false")); c.close()

        if want("way"):
            for key, h, exp in (("ashland", ASH, "Ashland Creek, Bear Creek, Rogue River, Pacific"), ("rogue", ASH, "Ashland Creek, Bear Creek, Rogue River, Pacific"), ("evans", "#at=42.60,-123.10", "May Creek, Evans Creek, Rogue River, Pacific"), ("applegate", LONG, None)):
                for size, tag in ((SMALL, "320"), (PH, "375"), (DT, "1440")):
                    c, pg = ctx_(size); go(pg, key, h); r = pg.evaluate("() => { const e = document.querySelector('#card .leadn'), c = document.getElementById('cardwrap').getBoundingClientRect(); if (!e) return null; const b = e.getBoundingClientRect(), d = document.elementFromPoint(b.left + 4, b.bottom - 4); return { t: e.textContent, in: b.height > 0 && b.top >= c.top && b.bottom <= c.bottom + 1 && b.bottom <= innerHeight && e.contains(d), n: [...new Set(window.__shed.state.leaf.path.map((i) => window.__shed.D.names[window.__shed.S.n[i]]).filter(Boolean))] }; }")
                    check(f"way {key} {tag}: the streams of the path in order, each once", bool(r) and r["t"].endswith(", Pacific") and (r["t"] == exp if exp else r["t"].startswith(r["n"][0]) and "Applegate River, Rogue River" in r["t"]), r and r["t"]); check(f"way {key} {tag}: seen without opening the card", bool(r) and r["in"]); c.close()

        if want("edge"):
            for key, h, exp in (("ashland", ASH, "Bear Creek"), ("bear", "#at=42.32654,-122.87562", "the Rogue River"), ("evans", "#at=42.60,-123.10", "the Rogue River")):
                for size, tag in ((PH, "phone"), (DT, "computer")):
                    c, pg = ctx_(size); go(pg, key, h); pg.evaluate("() => { window.__shell.follow.start(); window.__shed.state.speedIdx = 4; }")
                    pg.wait_for_function("() => window.__shed.state.leaf.left || window.__shed.state.leaf.done", timeout=60000); pg.wait_for_timeout(3000)
                    r = pg.evaluate("(f) => { const W = window.__shed, L = W.state.leaf, inn = eval(f), P = W.leafLines().flat(), e = document.getElementById('shjoin'), t = document.getElementById('shtrip'), b = (x) => !!x && !x.hidden && x.getBoundingClientRect().height > 0, p = W.leafSprite.position; return { say: b(e) ? e.textContent : '', link: b(t) ? t.textContent : '', leaf: W.leafSprite.visible && inn([p.x / W.D.wkm + .5, p.z / W.D.hkm + .5]), out: P.filter((q) => !inn(q)).length, n: P.length, start: inn([L.u0, L.v0]), dead: document.getElementById('shfollowleaf').offsetParent !== null }; }", inview)
                    shot(pg, f"edge {key} {tag}")
                    check(f"edge {key} {tag}: says what the creek joins", r["say"].startswith(f"Joins {exp}"), r["say"]); check(f"edge {key} {tag}: offers the whole trip", "whole trip" in r["link"], r["link"])
                    check(f"edge {key} {tag}: the leaf and its whole path are on screen", r["leaf"] and r["start"] and r["out"] == 0, r); check(f"edge {key} {tag}: no dead Follow button", not r["dead"]); check(f"edge {key} {tag}: no page errors", not pg.errs, pg.errs[:1]); c.close()
            c, pg = ctx_(DT); go(pg, "ashland"); pg.evaluate("() => { window.__shell.follow.stop(); window.__shed.state.speedIdx = 4; window.__c0 = window.__shed.camera.position.toArray(); }"); pg.wait_for_function("() => window.__shed.state.leaf.left", timeout=60000); pg.wait_for_timeout(1200)
            check("edge: a visitor who is not following keeps the view and still gets the line", pg.evaluate("() => { const p = window.__shed.camera.position.toArray(), e = document.getElementById('shjoin'); return !!e && !e.hidden && p.every((x, i) => Math.abs(x - window.__c0[i]) < .01); }")); pg.evaluate("() => window.__shed.dropLeaf(.5, .5)"); pg.wait_for_timeout(600)
            check("edge: a new leaf clears it and brings Follow back", pg.evaluate("() => { const e = document.getElementById('shjoin'); return !!e && e.hidden && !document.getElementById('shfollowleaf').hidden; }")); c.close()

        if want("why"):
            for key, h, mon, exp in (("evans", "#at=42.60,-123.10", "8", True), ("evans", "#at=42.60,-123.10", "12", False), ("ashland", ASH, "12", False), ("littlebutte", "#at=42.4200,-122.6000", "8", True)):
                for size, tag in ((SMALL, "320"), (PH, "phone"), (DT, "computer")):
                    c, pg = ctx_(size); go(pg, key, h); flow(pg, mon); t0 = pg.evaluate("() => [document.querySelector('.lead b').textContent, document.querySelector('.leadr').textContent]"); pg.locator("#shtrip").click(); pg.wait_for_url(re.compile("rogue-river"), timeout=60000); pg.wait_for_function("() => window.__shed && window.__shed.state.leaf", timeout=60000); pg.wait_for_timeout(2600)
                    r = pg.evaluate("() => { const e = document.querySelector('#card .leadw'), c = document.getElementById('cardwrap').getBoundingClientRect(), b = e && e.getBoundingClientRect(); return { t: [document.querySelector('.lead b').textContent, document.querySelector('.leadr').textContent], w: e ? e.textContent : '', in: !!e && b.height > 0 && b.bottom <= c.bottom + 1 }; }")
                    same = r["t"] == t0; check(f"why {key} month {mon} {tag}: a line exactly when the two maps read differently", bool(r["w"]) == (not same) and (same is not exp), (t0, r)); shot(pg, f"why {key} {mon} {tag}") if exp else None
                    if r["w"]: check(f"why {key} month {mon} {tag}: it names the other map and its time, and shows without opening the card", FOLD[key].split("-")[0].capitalize() in r["w"] and t0[0] in r["w"] and r["in"], r["w"])
                    c.close()

            for size in (SMALL, (360, 640, True), PH):          # the longest way and the line under it together: another time is put in the link, so both show
                c, pg = ctx_(size); go(pg, "applegate", LONG); h = pg.evaluate("() => { const a = document.getElementById('shtrip'); a.dispatchEvent(new Event('focus')); return a.href; }"); h = re.sub(r"&(tot|lo|hi)=(\d+)", lambda m: f"&{m[1]}={2 * int(m[2])}", h)
                pg.goto("about:blank"); pg.goto(h); pg.wait_for_function("() => window.__shed && window.__shed.state.leaf", timeout=60000); pg.wait_for_timeout(2600)
                r = pg.evaluate("() => { const c = document.getElementById('cardwrap').getBoundingClientRect(), g = (s) => { const e = document.querySelector('#card ' + s); return e ? [e.textContent, Math.round(c.bottom - e.getBoundingClientRect().bottom)] : null; }; return [g('.leadn'), g('.leadw')]; }"); check(f"why {size[0]}x{size[1]}: the longest way and the line under it both fit the low card", bool(r[0] and r[1]) and r[0][1] >= 0 and r[1][1] >= 0, r); shot(pg, f"longest way {size[0]}x{size[1]}"); c.close()

        if want("card"):
            for key, h, mon in (("evans", "#at=42.60,-123.10", "8"), ("bear", ASH, "12"), ("rogue", ASH, "8")):
                c, pg = ctx_(DT); go(pg, key, h); flow(pg, mon); pg.evaluate("() => { const b = document.getElementById('cardmore'); if (b && b.getAttribute('aria-expanded') !== 'true') b.click(); }"); pg.wait_for_timeout(400); T = "() => document.querySelector('#card dl').innerText + ' ' + [...document.querySelectorAll('#card .note')].map((e) => e.innerText).join(' ')"
                s = pg.evaluate(T); fine = re.findall(r"\d+ (?:d \d+ h|h \d+ min)", s); check(f"card {key}: Standard has no times to the minute", not fine and "about" in s, fine[:3])
                w = re.findall(r"about ([\d.]+) (minute|hour|day)s? \(([\d.]+)(?: (minute|hour|day)s?)? to ([\d.]+) (minute|hour|day)", s); U = {"minute": 1, "hour": 60, "day": 1440}; q = pg.evaluate("() => { const L = window.__shed.state.leaf; return window.__shed.travel(L.start, L.startF).ms.map((x) => x.tl < x.t && x.t < x.th); }")
                ok = [float(x[2]) * U[x[3] or x[5]] < float(x[0]) * U[x[1]] < float(x[4]) * U[x[5]] for x in w]; check(f"card {key}: each estimate is inside its range where the calculated one is", len(w) >= len(q) and all(o or not r for o, r in zip(ok, q)), (w, q)); shot(pg, f"card open {key}")
                pg.evaluate("() => window.__shell.setMode ? window.__shell.setMode('science') : document.querySelector('#shdock button:nth-child(2)').click()"); pg.wait_for_timeout(700); s = pg.evaluate("() => document.querySelector('#card dl').innerText"); check(f"card {key}: Science keeps the finer times", len(re.findall(r"\d+ (?:d \d+ h|h \d+ min)", s)) >= 3); c.close()

        if want("fly"):
            for key, size, tag in (("bear", PH, "phone"), ("bear", DT, "computer"), ("rogue", DT, "computer")):
                c, pg = ctx_(size, False); go(pg, key); pg.evaluate("() => { window.__play.start(); }"); pg.wait_for_timeout(1500); worst, rep, said, nm = 0, [], [], 0
                m = pg.evaluate("() => { const F = window.__play.F || window.__play.flight; const f = typeof F === 'function' ? F() : F; return f ? f.R.marks.map((x) => [x.g / f.R.Lg, window.__play.title(x), (x.also || []).map(window.__play.title)]) : null; }")
                check(f"fly {key} {tag}: the flight runs", bool(m), len(m or []))
                for g, t, al in m or []:
                    pg.evaluate("(v) => { const s = document.getElementById('flyscrub'); s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); }", round(1000 * g + .5)); pg.wait_for_timeout(420)
                    s = pg.evaluate("() => document.getElementById('flycap').innerText + '\\n' + document.getElementById('flyhud').innerText"); nt = len(re.findall(r"\b\d+ (?:d \d+ h|h \d+ min|min)\b", s)); nd = len(re.findall(r"[\d.,]+ (?:mi|km|ft|m)\b", s)); nm += 1
                    if nt != 1 or nd != 1: worst += 1; said.append(s.replace("\n", " / "))
                    rd = re.findall(r"Under [A-Z0-9 -]+", s); rep += [x for x in set(rd) if rd.count(x) > 1]
                    if nm == 3: shot(pg, f"flythrough {key} {tag}")
                check(f"fly {key} {tag}: one time and one distance on screen at every landmark", bool(m) and worst == 0, (nm, said[:2])); r = [x for q in (m or []) for x in [q[1], *q[2]] if x.startswith("Under")]
                check(f"fly {key} {tag}: a highway is named once", not rep and len(r) == len(set(r)), r); check(f"fly {key} {tag}: no page errors", not pg.errs, pg.errs[:1]); c.close()

        if want("turn"):
            # round 4: the height labels are names on the map, so they are upright at every turn and nothing is painted again
            c, pg = ctx_(DT); go(pg, "bear"); pg.evaluate("() => window.__shell.follow.stop()"); pg.evaluate(ALLON); pg.wait_for_timeout(500); d0 = pg.evaluate("() => window.__shed.state.draws")
            for deg in (180, 90, 180):
                pg.evaluate("(d) => { const W = window.__shed, c = W.controls, o = W.camera.position.clone().sub(c.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), d * Math.PI / 180); c.dispatchEvent({ type: 'start' }); W.camera.position.copy(c.target).add(o); c.dispatchEvent({ type: 'end' }); }", deg); pg.wait_for_timeout(900)
                k = pg.evaluate("() => { const l = [...document.querySelectorAll('#labels .lbl.h')].filter((e) => e.style.display !== 'none'); return [l.length, l.filter((e) => /rotate|matrix/.test(e.style.transform)).length, window.__shed.state.draws]; }"); check(f"turn: height labels are upright after turning the map {deg} degrees, with no repaint", k[0] >= 3 and k[1] == 0 and k[2] == d0, (k, d0)); shot(pg, f"height labels turned {deg}")
            c.close()
        br.close()
    srv.shutdown(); print(f"{n[0] - len(fails)} of {n[0]} ok"); [print("  failed:", f) for f in fails]; sys.exit(1 if fails else 0)


if __name__ == "__main__": main()
