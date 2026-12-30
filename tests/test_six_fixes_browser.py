"""Browser checks of the six visitor fixes (2.10.0), on the BUILT SITE, through Edge.

    python tests/test_six_fixes_browser.py --site <built site folder> [--shots <folder>] [--only time,follow,...]

Groups: time, follow, calm, nomatch, home, path, ground, all8, keep. USGS height requests are answered here (1,900 ft) and counted. The
US Census geocoder is asked live, for city halls only (public buildings). The expected map of each address is worked out here
from the released build data with a winding-number test, not with the page's own code. Run it alone (GPU)."""
import argparse, functools, io, json, math, os, re, socketserver, sys, threading, urllib.parse
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from overlay import Overlay, RELEASED

FOLD = {"rogue": "rogue-river", "illinois": "illinois-river", "applegate": "applegate-river", "littlebutte": "little-butte-creek", "bear": "bear-creek", "evans": "evans-creek", "ashland": "ashland-creek", "wagner": "wagner-creek"}
PH, DT = (375, 812, True), (1440, 900, False)
HALLS = [("Ashland", "20 E Main St, Ashland, OR 97520"), ("Medford", "411 W 8th St, Medford, OR 97501"), ("Grants Pass", "101 NW A St, Grants Pass, OR 97526")]
OUTSIDE = "500 Klamath Ave, Klamath Falls, OR 97601"
LEAF = """() => { const W = window.__shed, L = W.state.leaf; if (!L) return null; const v = W.leafSprite.position.clone().project(W.camera), m = document.getElementById('map').getBoundingClientRect(), s = window.__shell.follow.state();
  return { x: m.left + (v.x + 1) / 2 * m.width, y: m.top + (1 - v.y) / 2 * m.height, vis: W.leafSprite.visible, done: !!L.done, left: !!L.left, on: s.on, area: s.area, moving: s.moving, t: W.controls.target.toArray(), c: W.camera.position.toArray(), p: W.leafSprite.position.toArray(), hx: W.D.wkm / 2, hz: W.D.hkm / 2 }; }"""
LEAD = """() => { const c = document.getElementById('card'), l = c.querySelector('.lead'), r = c.querySelector('.leadr'), w = document.getElementById('cardwrap').getBoundingClientRect(), box = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; };
  if (!l) return null; const W = window.__shed, f = W.state.leaf; const dts = [...c.querySelectorAll('dt')].map((e) => e.textContent), last = [...c.querySelectorAll('dl > *')].map((e) => e.textContent);
  const dock = document.getElementById('shdock'), clip = Math.min(w.bottom, innerHeight, dock && dock.getBoundingClientRect().height && document.documentElement.dataset.lay === 'sheet' ? dock.getBoundingClientRect().top : 1e9);
  return { first: c.firstElementChild === l, text: l.textContent, range: r.textContent, h2: c.querySelector('h2').textContent, t: +l.dataset.t, lo: +l.dataset.lo, hi: +l.dataset.hi, lead: box(l), rng: box(r), wrap: [w.left, w.top, w.right, w.bottom], clip, dts, own: ([...c.querySelectorAll('dt')].filter((e) => /the Pacific/.test(e.textContent)).pop() || { nextElementSibling: {} }).nextElementSibling.textContent, snap: window.__shell.snap, sub: c.querySelector('.sub').textContent }; }"""


def lead_ok(s):
    # round 2: the estimate may be shown to the half or tenth where whole days would put it on an end of its range
    m = re.fullmatch(r"Your water reaches the Pacific in about ([\d.]+) (minute|hour|day)s?", s["text"])
    r = re.match(r"Estimate range: ([\d.]+)(?: (minute|hour|day)s?)? to ([\d.]+) (minute|hour|day)", s["range"]); U = {"minute": 60, "hour": 3600, "day": 86400}
    if not m or not r: return False
    a, lo, hi = float(m[1]) * U[m[2]], float(r[1]) * U[r[2] or r[4]], float(r[3]) * U[r[4]]
    return abs(a - s["t"]) <= U[m[2]] * .5 + 60 and lo <= s["lo"] + 1 and hi >= s["hi"] - 1 and (lo < a < hi or not s["lo"] < s["t"] < s["hi"])


def about(s):
    h = s / 3600; w = lambda n, u: f"{n} {u}" + ("" if n == 1 else "s")
    r = lambda x: math.floor(x + .5)
    return w(max(1, r(s / 60)), "minute") if h < 1 else w(r(h), "hour") if r(h) < 48 else w(r(h / 24), "day")


def expected():
    out = []
    for p in Path(RELEASED, "build").glob("data_*.json"):
        d = json.loads(p.read_text(encoding="utf-8")); b = d["bbox"]
        out.append((d["areaKm2"], d["key"], [[(b[0] + r[i] * (b[2] - b[0]), b[3] - r[i + 1] * (b[3] - b[1])) for i in range(0, len(r), 2)] for r in d["boundary"]]))
    out.sort()

    def inside(ring, x, y):
        n = 0
        for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
            c = (x2 - x1) * (y - y1) - (x - x1) * (y2 - y1)
            if y1 <= y < y2 and c > 0: n += 1
            elif y2 <= y < y1 and c < 0: n -= 1
        return n != 0
    return lambda lon, lat: next((k for _, k, rs in out if any(inside(r, lon, lat) for r in rs)), None)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--site", required=True); ap.add_argument("--shots", default=None); ap.add_argument("--only", default="")
    a = ap.parse_args(); only = set(filter(None, a.only.split(",")))
    shots = a.shots or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "screenshots"); os.makedirs(shots, exist_ok=True)
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Overlay, directory=a.site)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start(); base = f"http://127.0.0.1:{srv.server_address[1]}/"
    fails, n, where = [], [0], expected()

    def check(name, cond, detail=""):
        n[0] += 1; print((("ok   " if cond else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))[:520], flush=True)
        if not cond: fails.append(name)
    want = lambda g: not only or g in only

    with sync_playwright() as pw:
        br = pw.chromium.launch(channel="msedge", args=[] if os.environ.get("WS_GPU") else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])

        def ctx_(size, calm=False):
            w, h, coarse = size
            c = br.new_context(viewport={"width": w, "height": h}, has_touch=coarse, is_mobile=coarse, device_scale_factor=2 if coarse else 1, reduced_motion="reduce" if calm else "no-preference")
            c.add_init_script("try { localStorage.clear(); } catch (e) {}")
            pg = c.new_page(); pg.errs, pg.epqs = [], []
            pg.on("pageerror", lambda e: pg.errs.append(str(e)))
            def usgs(r): pg.epqs.append(r.request.url); r.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body='{"value": 1900}')
            pg.route(re.compile(r"epqs\.nationalmap\.gov"), usgs)
            return c, pg

        def ready(pg):
            pg.wait_for_function("() => window.__shed && window.__shell && window.__shell.shell && window.__shell.follow", timeout=90000); pg.wait_for_timeout(1500)

        def open_map(key, size, hash_="", calm=False):
            c, pg = ctx_(size, calm); pg.goto(base + FOLD[key] + "/" + hash_, wait_until="load", timeout=120000); ready(pg); return c, pg

        def tap(pg, x, y, size):
            (pg.touchscreen.tap if size[2] else pg.mouse.click)(x, y); pg.wait_for_timeout(900)
        # a clear spot on the map (nothing over it) that is inside or outside the red line, as page px
        SPOT = """(inside) => { const W = window.__shed, m = document.getElementById('map'), r = m.getBoundingClientRect(), v = new THREE.Vector3(); let best = null, bd = 1e9;
          for (let i = 1; i < 60; i++) for (let j = 1; j < 60; j++) { const u = i / 60, w = j / 60; if (W.insideBoundary(u, w) !== inside) continue;
            v.set((u - .5) * W.D.wkm, W.heightUV(u, w) / 1000 * W.D.vex, (w - .5) * W.D.hkm).project(W.camera); const x = r.left + (v.x + 1) / 2 * r.width, y = r.top + (1 - v.y) / 2 * r.height;
            if (x < 12 || y < 12 || x > innerWidth - 12 || y > innerHeight - 12 || (document.elementFromPoint(x, y) || {}).tagName !== 'CANVAS') continue;
            if (!inside && [[-1, 0], [1, 0], [0, 1], [0, -1]].some(([a, b]) => W.insideBoundary(u + a / 30, w + b / 30))) continue;
            const d = Math.hypot(x - innerWidth / 2, y - innerHeight / 2); if (d < bd) { bd = d; best = [x, y]; } } return best; }"""

        def drag(pg, x, y, dx, dy):
            pg.mouse.move(x, y); pg.mouse.down()
            for k in range(1, 11): pg.mouse.move(x + dx * k / 10, y + dy * k / 10); pg.wait_for_timeout(16)
            pg.mouse.up(); pg.wait_for_timeout(300)
        # round 2: on the smaller maps the button is now a link to the Rogue map (test_round2_browser.py); the framing of this map's own path is still checked
        trip = lambda pg: pg.click("#shwholetrip") if pg.is_visible("#shwholetrip") else pg.evaluate("() => window.__shell.follow.wholeTrip()")
        shot = lambda pg, name: pg.screenshot(path=os.path.join(shots, name + ".png"))
        inarea = lambda s, pad=0: s["area"]["l"] - pad <= s["x"] <= s["area"]["r"] + pad and s["area"]["t"] - pad <= s["y"] <= s["area"]["b"] + pad

        if want("time"):
            for key, at in (("bear", "42.32654,-122.87562"), ("ashland", "42.17500,-122.71500"), ("rogue", "42.75100,-122.48895")):
                for size in (PH, DT):
                    tag = f"time {key} {size[0]}x{size[1]}"; c, pg = open_map(key, size, f"#at={at}"); pg.wait_for_function("() => window.__shed.state.leaf", timeout=20000); pg.wait_for_timeout(1800)
                    s = pg.evaluate(LEAD); check(f"{tag}: the card's first line says when the water reaches the Pacific", bool(s) and s["first"] and lead_ok(s), s and s["text"] + " | " + s["range"])
                    check(f"{tag}: the range is on the next line and holds the time", s["range"].startswith("Estimate range: ") and s["lo"] <= s["t"] <= s["hi"] and s["rng"][1] >= s["lead"][3] - 1, s["range"])
                    row = pg.evaluate("() => { const W = window.__shed, f = W.state.leaf, tr = W.travel(f.start, f.startF), x = tr.ms[tr.ms.length - 1], c = document.getElementById('card').textContent; return [W.fmtT ? W.fmtT(x.t) : null, x.label, tr.lakes.length, c.includes(x.label), x.t]; }")
                    unit = {"d": 86400, "h": 3600, "m": 60}; m = re.findall(r"(\d+) (d|h|m)", (s["own"] or "").split("(")[0])
                    check(f"{tag}: the card has its own row for the same place", row[3] and bool(m), s["own"])
                    own = sum(int(x) * unit[u] for x, u in m)
                    check(f"{tag}: the line agrees with that row", bool(m) and abs(own - s["t"]) <= 0.51 * unit[m[-1][1]] + 1, f"row {s['own']}, line {s['t']} s")
                    check(f"{tag}: lake time is named when a lake is on the way", ("lake time not counted" in s["range"]) == (row[2] > 0), f"{row[2]} lakes, {s['range']}")
                    if size is PH: check(f"{tag}: at peek, both lines are fully visible", s["snap"] == "peek" and all(b[1] >= s["wrap"][1] - .5 and b[3] <= s["clip"] + .5 and b[2] <= size[0] for b in (s["lead"], s["rng"])), json.dumps([s["snap"], s["lead"], s["rng"], s["clip"]]))
                    check(f"{tag}: Stream order is a row, not in the heading", any("Stream order" in x for x in s["dts"]) and "Stream order" not in s["sub"], s["sub"])
                    shot(pg, f"fix 1 time {key} {size[0]}x{size[1]}")
                    if key == "bear":
                        v0 = s["t"]
                        for what, js in (("flow month", "() => { const m = document.getElementById('flowmode'), o = [...m.options].find((x) => x.value === '8'); if (!o) return 0; m.value = '8'; m.dispatchEvent(new Event('change', { bubbles: true })); return 1; }"),
                                         ("units", "() => { const b = document.getElementById('units'); b.value = b.value === 'us' ? 'metric' : 'us'; b.dispatchEvent(new Event('change', { bubbles: true })); return 1; }")):
                            k0 = len(pg.epqs); did = pg.evaluate(js); pg.wait_for_timeout(1200); q = pg.evaluate(LEAD); r2 = pg.evaluate("() => { const W = window.__shed, f = W.state.leaf, tr = W.travel(f.start, f.startF); return tr.ms[tr.ms.length - 1].t; }")
                            # the run downhill to the stream, worked out here from its length and the page's flow ratio at this moment: its speed follows the gauge, so it changes when live flow gives way to a typical month
                            ovx = pg.evaluate("() => { const W = window.__shed, f = W.state.leaf, v = Math.min(Math.max(0.5 * Math.pow(W.gaugeRatio(W.S.g[f.start]) * W.state.mult, 0.34), 0.15), 2); return f.ovKm > 0.05 ? f.ovKm * 1000 / (v * 0.3048) : 0; }")
                            ov = q["t"] - r2
                            check(f"{tag}: right after a change of {what}", bool(did) and abs(ov - ovx) <= 2 and lead_ok(q), f"changed {did}, {v0} -> {q['t']} s, downhill {ov:.0f} against {ovx:.0f} s")
                            check(f"{tag}: a change of {what} asks USGS nothing", len(pg.epqs) == k0)
                        oth = pg.evaluate("() => { const W = window.__shed, f = W.state.leaf; W.showCard(f.path[Math.min(3, f.path.length - 1)], .5, false); return !!document.querySelector('#card .lead'); }")
                        check(f"{tag}: a stream only pointed at does not say \"your water\"", not oth)
                    check(f"{tag}: no page errors", not pg.errs, "; ".join(pg.errs)[:300]); c.close()

        if want("follow"):
            for key, at, size in (("bear", "42.10500,-122.60000", PH), ("bear", "42.10500,-122.60000", DT), ("rogue", "42.75100,-122.48895", PH), ("ashland", "42.09500,-122.71500", (768, 1024, True))):
                tag = f"follow {key} {size[0]}x{size[1]}"; c, pg = open_map(key, size, f"#at={at}"); pg.wait_for_function("() => window.__shed.state.leaf", timeout=20000)
                pg.evaluate("() => { const b = document.querySelectorAll('#speeds button'), k = [...b].findIndex((x) => x.getAttribute('aria-pressed') === 'true'); if (k > 0) b[k - 1].click(); }")          # one step slower than the page starts, so the trip lasts past 30 s
                seen, mid, t0 = [], [], None
                for k in range(35):
                    pg.wait_for_timeout(1000); s = pg.evaluate(LEAF); t0 = t0 or s
                    if s["done"] or s["left"]: break
                    if k >= 3: seen.append(inarea(s, 2)); mid.append(max(abs(s["x"] - s["area"]["x"]) / (s["area"]["r"] - s["area"]["l"]), abs(s["y"] - s["area"]["y"]) / (s["area"]["b"] - s["area"]["t"])))
                    if k == 32: shot(pg, f"fix 2 follow {key} {size[0]}x{size[1]} after 32 s")
                moved = math.dist(t0["p"], s["p"])
                check(f"{tag}: the leaf stays in the free part of the map for {len(seen) + 3} s with no touch", len(seen) >= 27 and all(seen), f"{sum(seen)}/{len(seen)} in view, farthest {max(mid):.2f} of the free part from its middle, leaf moved {moved:.2f} km")
                check(f"{tag}: following is on and the card is still open", s["on"] and pg.evaluate("() => !document.getElementById('cardwrap').hidden && document.documentElement.dataset.shpan === undefined"))
                b = pg.evaluate("""() => { const r = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }, f = document.getElementById('shfollow'), hit = (x, y) => x[0] < y[2] && x[2] > y[0] && x[1] < y[3] && x[3] > y[1];
                  const bs = [...f.querySelectorAll('button, a')].filter((e) => !e.hidden).map(r), over = []; for (const id of ['cardwrap', 'strip', 'shdock', 'shstripshow', 'xbtn', 'addrpill', 'panel']) { const e = document.getElementById(id); if (!e || e.hidden || !e.getBoundingClientRect().height || getComputedStyle(e).display === 'none') continue; if (bs.some((x) => hit(x, r(e)))) over.push(id); }
                  return { bs, over, tab: [...f.querySelectorAll('button, a')].filter((e) => !e.hidden).every((e) => e.tabIndex >= 0 && !e.disabled), top: bs.every((x) => (document.elementFromPoint((x[0] + x[2]) / 2, (x[1] + x[3]) / 2) || {}).closest?.('#shfollow')) }; }""")
                check(f"{tag}: buttons are 44 px, on screen, on top, reachable by keyboard and over nothing", b["tab"] and b["top"] and not b["over"] and all(x[3] - x[1] >= 43.9 and x[0] >= 0 and x[2] <= size[0] and x[3] <= size[1] for x in b["bs"]), json.dumps(b))
                if not (s["done"] or s["left"]):
                    p = pg.evaluate(SPOT, True); drag(pg, p[0], p[1], 60, 25); s1 = pg.evaluate(LEAF); pg.wait_for_timeout(2500); s2 = pg.evaluate(LEAF)
                    check(f"{tag}: a drag stops following", not s1["on"] and not s2["on"] and math.dist(s1["t"], s2["t"]) < .02 * s["hx"], f"target moved {math.dist(s1['t'], s2['t']):.3f} km in 2.5 s")
                    pg.click("#shfollowleaf"); pg.wait_for_timeout(2500); s3 = pg.evaluate(LEAF)
                    check(f"{tag}: \"Follow the leaf\" follows again", s3["on"] and inarea(s3) and pg.get_attribute("#shfollowleaf", "aria-pressed") == "true")
                    pg.focus("#map" if pg.evaluate("() => document.getElementById('map').tabIndex >= 0") else "#map canvas"); pg.keyboard.press("ArrowLeft"); pg.wait_for_timeout(300)
                    check(f"{tag}: a map key stops following", not pg.evaluate(LEAF)["on"]); pg.click("#shfollowleaf"); pg.wait_for_timeout(300)
                trip(pg); pg.wait_for_timeout(2600)
                t = pg.evaluate("""() => { const W = window.__shed, m = document.getElementById('map').getBoundingClientRect(), a = window.__shell.follow.state().area, v = new THREE.Vector3(); let n = 0, k = 0;
                  for (const l of W.leafLines()) for (const q of l) { v.set((q[0] - .5) * W.D.wkm, W.heightUV(q[0], q[1]) / 1000 * W.D.vex, (q[1] - .5) * W.D.hkm).project(W.camera); const x = m.left + (v.x + 1) / 2 * m.width, y = m.top + (1 - v.y) / 2 * m.height; n++; if (x >= a.l && x <= a.r && y >= a.t && y <= a.b) k++; } return [k, n, window.__shell.follow.state().on]; }""")
                check(f"{tag}: \"See the whole trip\" shows the whole path in the free part", t[1] > 0 and t[0] == t[1] and not t[2], f"{t[0]} of {t[1]} path points")
                shot(pg, f"fix 2 whole trip {key} {size[0]}x{size[1]}"); check(f"{tag}: no page errors", not pg.errs, "; ".join(pg.errs)[:300]); c.close()

        if want("calm"):
            c, pg = open_map("bear", PH, "#at=42.32654,-122.87562", calm=True); pg.wait_for_function("() => window.__shed.state.leaf", timeout=20000); pg.wait_for_timeout(3000)
            pos, ok = [], []
            for k in range(60): pg.wait_for_timeout(250); s = pg.evaluate(LEAF); pos.append(s["t"]); ok.append(inarea(s, 2))
            moves = sum(math.dist(x, y) > 1e-4 for x, y in zip(pos, pos[1:]))
            check("calm: with reduced motion the map steps now and then instead of gliding, and keeps the leaf in view", moves <= 15 and all(ok), f"{moves} moves in 59 samples over 15 s, in view {sum(ok)}/60")
            pg.reload(); pg.wait_for_function("() => window.__shed && window.__shed.state.leaf && window.__shell.follow", timeout=60000); pg.wait_for_timeout(3000)          # round 3: at the edge of the map the path is framed by itself (15 s in, here), so the press is tried on a leaf still on its way
            check("calm: before the press the map is following, not on the whole trip", pg.evaluate("() => { const s = window.__shell.follow.state(); return s.on && !s.trip; }"))
            a0 = pg.evaluate(LEAF); trip(pg); pg.wait_for_timeout(120); a1 = pg.evaluate(LEAF); pg.wait_for_timeout(700); a2 = pg.evaluate(LEAF)
            check("calm: the whole trip appears at once", math.dist(a0["c"], a1["c"]) > .1 and math.dist(a1["c"], a2["c"]) < .02 * math.dist(a0["c"], a1["c"]) + .01 and not a1["moving"]); c.close()

        def search(pg, text):
            pg.evaluate("(t) => { const s = window.__shell; if (s.openAddr) s.openAddr(); else { const p = document.getElementById('addrpill'); if (p && p.getBoundingClientRect().height) p.click(); } const q = document.getElementById('q'); q.value = t; q.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('searchform').requestSubmit(); }", text); pg.wait_for_timeout(700)
        LINK = "() => { const m = document.getElementById('searchmsg'), a = m.querySelector('a'), b = a && a.getBoundingClientRect(); return { text: m.textContent, href: a && a.getAttribute('href'), h: b && b.height, w: b && b.right, kids: m.querySelectorAll('*').length }; }"

        if want("nomatch"):
            for size in (PH, DT):
                tag = f"nomatch {size[0]}x{size[1]}"; c, pg = open_map("bear", size); search(pg, "Grants Pass"); s = pg.evaluate(LINK)
                check(f"{tag}: \"Grants Pass\" on Bear Creek offers the Rogue River map", s["text"].startswith("No match") and s["href"] == "../rogue-river/#q=Grants%20Pass", json.dumps(s)); check(f"{tag}: the link is at least 44 px tall and on screen", s["h"] and s["h"] >= 43.9 and s["w"] <= size[0], f"{s['h']}")
                shot(pg, f"fix 4 no match {size[0]}x{size[1]}")
                pg.evaluate("() => document.querySelector('#searchmsg a').click()"); pg.wait_for_url("**/rogue-river/**", timeout=60000); ready(pg)
                try: pg.wait_for_function("() => window.__shed.state.leaf", timeout=15000)
                except Exception: pass
                r = pg.evaluate("() => { const L = window.__shed.state.leaf; return { key: window.__shed.D.key, lon: L && L.lon, lat: L && L.lat, label: L && L.label, msg: document.getElementById('searchmsg').textContent }; }")
                check(f"{tag}: the link runs the search there and drops the leaf at Grants Pass", r["key"] == "rogue" and r["lon"] and abs(r["lon"] + 123.3285) < .03 and abs(r["lat"] - 42.439) < .03, json.dumps(r)); shot(pg, f"fix 4 on the Rogue map {size[0]}x{size[1]}")
                check(f"{tag}: no page errors", not pg.errs, "; ".join(pg.errs)[:300]); c.close()
            c, pg = open_map("bear", DT); bad = "<img src=x onerror=window.__xss=true>zz"; search(pg, bad); s = pg.evaluate(LINK)
            check("nomatch: typed markup stays text", s["kids"] == 1 and bad[:20] in s["text"] and pg.evaluate("() => window.__xss === undefined"), s["text"])
            search(pg, HALLS[2][1])
            try: pg.wait_for_function("() => /outside|No match in Oregon|could not/.test(document.getElementById('searchmsg').textContent)", timeout=50000)
            except Exception: pass
            s = pg.evaluate(LINK); m = re.match(r"\.\./rogue-river/#at=([\d.]+),(-[\d.]+)&q=", s["href"] or "")
            check("nomatch: an address outside Bear Creek carries the found spot to the Rogue map", bool(m) and "outside the Bear Creek" in s["text"] and where(float(m[2]), float(m[1])) == "rogue", json.dumps(s))
            search(pg, OUTSIDE)
            try: pg.wait_for_function("() => /outside|No match in Oregon|could not/.test(document.getElementById('searchmsg').textContent)", timeout=50000)
            except Exception: pass
            s = pg.evaluate(LINK); check("nomatch: an address outside the basin offers no link", s["href"] is None and "Rogue River basin only" in s["text"], s["text"]); c.close()
            c, pg = open_map("rogue", DT, "#q=" + urllib.parse.quote(bad)); pg.wait_for_timeout(1800); s = pg.evaluate(LINK)
            check("nomatch: the Rogue page does not link to itself, and markup in the link's q stays text", s["text"].startswith("No match") and s["href"] is None and pg.evaluate("() => window.__xss === undefined && document.getElementById('q').value.startsWith('<img')"), json.dumps(s)); c.close()

        if want("home"):
            for size in (PH, DT):
                tag = f"home {size[0]}x{size[1]}"; c, pg = ctx_(size); pg.goto(base, wait_until="load"); pg.wait_for_timeout(400)
                s = pg.evaluate("() => { const r = (e) => { const b = e.getBoundingClientRect(); return [b.top, b.bottom, b.height, b.right]; }, i = document.querySelector('img.hero'); return { img: r(i), alt: i.alt, nat: i.naturalWidth, wh: [i.getAttribute('width'), i.getAttribute('height')], box: r(document.getElementById('place')), btn: r(document.querySelector('#find button')), side: document.documentElement.scrollWidth, text: document.body.innerText }; }")
                check(f"{tag}: the picture and the address box are on the first screen", s["nat"] > 0 and s["img"][0] >= 0 and s["img"][1] <= size[1] and s["btn"][1] <= size[1] and s["box"][2] >= 43.9 and s["btn"][2] >= 43.9 and s["box"][0] <= .6 * size[1] and s["side"] <= size[0], json.dumps({k: s[k] for k in ("img", "box", "btn", "side")}))
                check(f"{tag}: alt text, a fixed size, under 200 KB (phones 150 KB)", len(s["alt"]) > 30 and all(s["wh"]) and os.path.getsize(os.path.join(a.site, "home-phone.webp" if size[2] else "home-wide.webp")) < (150_000 if size[2] else 200_000))
                check(f"{tag}: Beta and the flood and safety text are still there, and the geocoder is named", "Beta, version" in s["text"] and "don't use it for flood or safety decisions" in s["text"] and "sent to the US Census geocoder" in s["text"])
                shot(pg, f"fix 3 home {size[0]}x{size[1]}"); check(f"{tag}: no page errors", not pg.errs, "; ".join(pg.errs)); c.close()

            def ask(text):
                c, pg = ctx_(DT); pg.goto(base, wait_until="load"); pg.fill("#place", text); pg.click("#find button")
                try: pg.wait_for_function("(b) => location.href !== b && location.hash || /outside|no match|could not|No town|Type a/.test(document.getElementById('findmsg')?.textContent || '')", arg=base, timeout=60000)
                except Exception: pass
                pg.wait_for_timeout(300); return c, pg
            for name, addr in HALLS:
                c, pg = ask(addr); m = re.search(r"/([a-z-]+)/#at=([\d.]+),(-[\d.]+)", pg.url); k = m and where(float(m[3]), float(m[2]))
                check(f"home: {name} City Hall opens the smallest map that holds it", bool(m) and k and m[1] == FOLD[k], f"{pg.url[len(base) - 1:][:90]}; worked out here: {k}")
                if m:
                    ready(pg); pg.wait_for_timeout(1500); r = pg.evaluate("() => { const L = window.__shed.state.leaf; return L && [L.lon, L.lat, L.label]; }")
                    check(f"home: {name}: the leaf drops at that spot", bool(r) and abs(r[0] - float(m[3])) < 2e-4 and abs(r[1] - float(m[2])) < 2e-4, json.dumps(r))
                    if name == "Ashland": shot(pg, "fix 3 opened from the address box 1440x900")
                c.close()
            c, pg = ask(OUTSIDE); t = pg.inner_text("#findmsg"); check("home: an address outside the basin says so and stays", pg.url == base and "outside the Rogue River basin" in t, t); shot(pg, "fix 3 outside the basin 1440x900"); c.close()
            c, pg = ask("99999 Nosuch Qwx St, Ashland, OR"); t = pg.inner_text("#findmsg"); check("home: no match says so", pg.url == base and "no match" in t, t); c.close()
            c, pg = ask("Gold Beach"); t = pg.inner_text("#findmsg"); check("home: a town outside the red line says so", pg.url == base and "just outside the watershed line" in t, t); c.close()
            c, pg = ask("<b>x</b>"); t = pg.inner_text("#findmsg"); check("home: an unknown town says so, as text", "No town called" in t and "<b>x</b>" in t, t); c.close()
            c, pg = ctx_(DT); pg.goto(base, wait_until="load"); hs = pg.evaluate("() => Object.entries(window.__home.H.towns).map(([k, p]) => { const m = window.__home.pick(p[0], p[1]); return [k, p[0], p[1], m && m.key]; })")
            wrong = [h for h in hs if where(h[1], h[2]) != h[3]]; check(f"home: all {len(hs)} towns pick the map worked out here", len(hs) > 20 and not wrong, str(wrong)); c.close()
            c, pg = ask("Medford"); check("home: a town name opens its map", "/bear-creek/#at=42.32654,-122.87562&q=Medford" in pg.url, pg.url); c.close()
            c = br.new_context(java_script_enabled=False, viewport={"width": 375, "height": 812}); pg = c.new_page(); pg.goto(base); check("home: with scripts off the box is not shown and the maps are listed", not pg.is_visible("#find") and pg.is_visible("a[href='bear-creek/']") and "tap your spot" in pg.inner_text("main")); c.close()

        if want("path"):
            for size in (PH, DT):
                tag = f"path {size[0]}x{size[1]}"; c, pg = open_map("bear", size, "#at=42.32654,-122.87562"); pg.wait_for_function("() => window.__shed.state.leaf", timeout=20000); pg.wait_for_timeout(2500)
                s = pg.evaluate("() => { const W = window.__shed, L = W.state.leaf, l = W.leafLines(), p = W.pointOnSeg ? W.pointOnSeg(L.start, L.startF) : null, o = L.overland; return { n: l.length, a: l[0][0], p, o: o[o.length - 1], f: L.startF, start: L.start, pts: l[0].length }; }")
                check(f"{tag}: the line starts where the leaf enters the stream, not at the segment's top", s["p"] is not None and math.dist(s["a"], s["p"]) < 1e-9 and 0 <= s["f"] <= 1, json.dumps(s))
                check(f"{tag}: the dashed downhill run ends at that same point", math.dist(s["a"], s["o"]) < 2e-3, f"{math.dist(s['a'], s['o']):.5f} of the map's width")
                trip(pg); pg.wait_for_timeout(2600); png = pg.screenshot(); shot(pg, f"fix 5 path {size[0]}x{size[1]}")
                pts = pg.evaluate("""() => { const W = window.__shed, m = document.getElementById('map').getBoundingClientRect(), v = new THREE.Vector3(), out = [];
                  for (const l of W.leafLines()) for (const q of l) { v.set((q[0] - .5) * W.D.wkm, W.heightUV(q[0], q[1]) / 1000 * W.D.vex, (q[1] - .5) * W.D.hkm).project(W.camera); out.push([m.left + (v.x + 1) / 2 * m.width, m.top + (1 - v.y) / 2 * m.height]); } return out; }""")
                im = Image.open(io.BytesIO(png)).convert("RGB"); k = im.width / size[0]; pink = 0
                for x, y in pts: pink += any(p[0] > 170 and p[0] - p[1] > 70 and p[2] - p[1] > 40 for p in (im.getpixel((min(im.width - 1, max(0, int(x * k) + dx)), min(im.height - 1, max(0, int(y * k) + dy)))) for dx in range(-4, 5, 2) for dy in range(-4, 5, 2)))
                check(f"{tag}: the path shows in its own pink along its length", len(pts) > 20 and pink >= .8 * len(pts), f"{pink} of {len(pts)} points along it"); c.close()
            c, pg = open_map("bear", DT)
            r = pg.evaluate("""() => { const W = window.__shed, S = W.S || W.D.segs, out = []; let bad = 0, n = 0; for (let k = 0; k < 40; k++) { const u = .25 + .5 * ((k * 7919) % 97) / 97, v = .25 + .5 * ((k * 104729) % 89) / 89; if (!W.insideBoundary(u, v)) continue; W.dropLeaf(u, v, 'x'); const L = W.state.leaf; if (!L) continue; const l = W.leafLines(); if (!l.length || !W.pointOnSeg) continue; n++; const p = W.pointOnSeg(L.start, L.startF); if (Math.hypot(l[0][0][0] - p[0], l[0][0][1] - p[1]) > 1e-9) bad++; } return [n, bad]; }""")
            check("path: the same for leaves dropped across the map", r[0] >= 10 and r[1] == 0, f"{r[0]} drops, {r[1]} wrong"); c.close()

        if want("ground"):
            for size in (PH, DT):
                tag = f"ground {size[0]}x{size[1]}"; c, pg = open_map("bear", size); p = pg.evaluate(SPOT, True); tap(pg, *p, size); pg.wait_for_timeout(1500)
                s = pg.evaluate("() => { const g = document.getElementById('shground'), l = document.getElementById('groundline'); return { box: !!g && !g.hidden && g.getBoundingClientRect().height > 0, line: l && l.textContent, inCard: !!l && !!l.closest('#card'), leaf: !!window.__shed.state.leaf }; }")
                check(f"{tag}: one USGS height request for a tap", len(pg.epqs) == 1 and s["leaf"], str(len(pg.epqs))); check(f"{tag}: the height is a line in the card and no box is over it", not s["box"] and s["inCard"] and "1,900 ft" in s["line"] and "579 m" in s["line"], json.dumps(s))
                if size is PH: pg.evaluate("() => window.__shell.setSnap && window.__shell.setSnap('half')"); pg.wait_for_timeout(600)
                shot(pg, f"fix 6 height on the card {size[0]}x{size[1]}"); c.close()
                c, pg = open_map("bear", size); p = pg.evaluate(SPOT, False); check(f"{tag}: found a spot outside the red line", bool(p), str(p))
                if p:
                    tap(pg, *p, size); pg.wait_for_timeout(1500); s = pg.evaluate("() => { const g = document.getElementById('shground'); return { box: !!g && !g.hidden && g.getBoundingClientRect().height > 0, text: g && g.textContent, leaf: !!window.__shed.state.leaf, card: !document.getElementById('cardwrap').hidden }; }")
                    check(f"{tag}: a tap outside the red line shows the box, no leaf, one request", s["box"] and " ft)" in s["text"] and not s["leaf"] and len(pg.epqs) == 1, json.dumps(s)[:260]); shot(pg, f"fix 6 outside the red line {size[0]}x{size[1]}")
                check(f"{tag}: no page errors", not pg.errs, "; ".join(pg.errs)[:300]); c.close()
            c, pg = open_map("rogue", DT, "#at=42.44440,-122.31560"); pg.wait_for_function("() => window.__shed.state.leaf", timeout=20000); pg.wait_for_timeout(1500); t = pg.inner_text("#groundline")
            check("ground: near Mt. McLoughlin the card line names the summit and its published height", "McLoughlin" in t and "9,493 ft" in t, t); c.close()

        if want("keep"):
            c, pg = open_map("rogue", PH, "#mode=play"); pg.evaluate("() => { for (const i of ['xpanel', 'gpanel']) { const x = document.getElementById(i); if (x) x.hidden = true; } }"); p = pg.evaluate(SPOT, True); tap(pg, *p, PH); pg.wait_for_timeout(1200)
            check("keep: in Play the map does not follow and the buttons are not shown", not pg.evaluate("() => window.__shell.follow.state().on") and not pg.is_visible("#shfollow")); c.close()
            c, pg = open_map("bear", DT, "#at=42.32654,-122.87562"); pg.wait_for_function("() => window.__shed.state.leaf", timeout=20000); pg.wait_for_timeout(1500); pg.evaluate("() => window.__shed.flyTo([.6, .6])"); pg.wait_for_timeout(300)
            check("keep: a jump to another place stops following", not pg.evaluate("() => window.__shell.follow.state().on")); pg.wait_for_timeout(2500)
            k = pg.evaluate("() => { const W = window.__shed, s = window.__shell.follow.state(); return [W.controls.target.x, W.controls.target.z, (.6 - .5) * W.D.wkm, (.6 - .5) * W.D.hkm]; }"); check("keep: and the jump arrives", math.hypot(k[0] - k[2], k[1] - k[3]) < 1.5, str(k)); c.close()

        if want("pass"):            # finishing pass: the Colors button, plain words, the map's share of a phone after a tap
            COL = """() => { const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0, b = document.getElementById('shcolors'); if (!vis(b)) return null; const r = b.getBoundingClientRect(), hit = [];
              const over = (e) => { const q = e.getBoundingClientRect(); return q.left < r.right - .5 && q.right > r.left + .5 && q.top < r.bottom - .5 && q.bottom > r.top + .5; };
              for (const e of [...document.querySelectorAll('#shfollow button, #shfollow a, #cardwrap, #addrcard, #addrpill, header.top > *, #shdock, #strip, #shtaphint, #labels .lbl')]) if (vis(e) && over(e)) hit.push(e.id || e.className + ' ' + e.textContent.slice(0, 20));
              const lb = [...document.querySelectorAll('#labels .lbl')].filter(vis), fb = [...document.querySelectorAll('#shfollow button, #shfollow a')].filter(vis).map((e) => e.getBoundingClientRect());
              const under = lb.filter((e) => { const q = e.getBoundingClientRect(); return fb.some((f) => q.left < f.right - 3 && q.right > f.left + 3 && q.top < f.bottom - 3 && q.bottom > f.top + 3); }).map((e) => e.textContent);
              const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { w: r.width, h: r.height, inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, top: t === b, hit, under }; }"""
            WORDS = """() => { const o = (e) => e && e.getClientRects().length ? e.innerText : ''; return o(document.getElementById('arealine')) + ' | ' + [...document.querySelectorAll('#card dt')].map(o).join(' | '); }"""
            for key in ("bear", "rogue"):
                for size in (PH, (768, 1024, True), (1024, 768, True), DT):
                    tag = f"pass {key} {size[0]}x{size[1]}"; c, pg = open_map(key, size); a = pg.evaluate(COL)
                    good = lambda k: bool(k) and k["h"] >= 43.9 and k["w"] >= 43.9 and k["inside"] and k["top"] and not k["hit"] and not k["under"]
                    check(f"{tag}: Colors button on the first screen, 44 px, over nothing else", good(a), json.dumps(a))
                    if size[2]: pg.tap("#shcolors")
                    else: pg.click("#shcolors")
                    pg.wait_for_timeout(300); check(f"{tag}: it opens the color key", pg.evaluate("() => document.getElementById('shhelp').open && document.querySelectorAll('#shhelp .shkey li').length > 4"))
                    pg.click("#shhelpx"); pg.wait_for_timeout(200); check(f"{tag}: closing the key drops no leaf", pg.evaluate("() => !document.getElementById('shhelp').open && !window.__shed.state.leaf"))
                    p = pg.evaluate(SPOT, True); tap(pg, *p, size); pg.wait_for_timeout(2500); b = pg.evaluate(COL)
                    check(f"{tag}: and with a leaf, clear of the leaf buttons, card and labels", good(b), json.dumps(b))
                    fold = pg.evaluate("() => document.getElementById('addrbar').classList.contains('folded')"); check(f"{tag}: a map tap folds the search card on a phone only", fold == (size is PH), str(fold))
                    if size is PH:
                        share = pg.evaluate("() => { let on = 0, n = 0; for (let i = 0; i < 20; i++) for (let j = 0; j < 40; j++) { const t = document.elementFromPoint((i + .5) / 20 * innerWidth, (j + .5) / 40 * innerHeight); n++; if (t && (t.id === 'map' || t.closest('#labels'))) on++; } return on / n; }")
                        check(f"{tag}: at least 45% of the screen is map after a tap", share >= .45, f"{share:.0%}")
                    shot(pg, f"pass Colors button {key} {size[0]}x{size[1]}")
                    std = pg.evaluate(WORDS); pg.evaluate("() => window.__shell.setMode('science')"); pg.wait_for_timeout(500); sci = pg.evaluate(WORDS)
                    check(f"{tag}: Standard says it in plain words", not re.search(r"NHDPlus|Stream order|EROM", std) and "stream network" not in std, std[:400])
                    check(f"{tag}: Science keeps the source's words", "Stream order" in sci and "headwater creek" not in sci, sci[:400])
                    check(f"{tag}: no page errors", not pg.errs, "; ".join(pg.errs)[:300]); c.close()

        if want("second"):          # plan items 7 to 12
            for size in (PH, DT):
                tag = f"second {size[0]}x{size[1]}"; c, pg = open_map("bear", size)
                h = pg.evaluate("() => { const e = document.getElementById('shtaphint'); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0; }")
                check(f"{tag}: the \"tap the map\" hint shows on phones only", h == size[2]); shot(pg, f"item 11 hint {size[0]}x{size[1]}") if size[2] else None
                p = pg.evaluate(SPOT, True); tap(pg, *p, size); check(f"{tag}: the hint is gone after the first leaf", pg.evaluate("() => !document.getElementById('shtaphint') && !!window.__shed.state.leaf"))
                r = pg.evaluate("() => [...document.querySelectorAll('#card dt')].map((e) => [e.textContent, e.nextElementSibling.textContent]).find((x) => x[0].includes('Discharge'))")
                q = pg.evaluate("() => { const W = window.__shed; return W.UN.q(W.state.Q[W.state.cardSeg]); }"); check(f"{tag}: cfs is explained and its value is unchanged", "cubic feet of water per second" in r[0] and r[1] == q, str(r))
                pg.click("#shhelpbtn"); pg.wait_for_timeout(400)
                k = pg.evaluate("() => { const h = document.getElementById('shhelp'), l = [...h.querySelectorAll('.shkey li')], b = h.querySelector('.shkey').getBoundingClientRect(); return { t: l.map((e) => e.textContent), sw: l.every((e) => e.querySelector('.sw').getBoundingClientRect().width > 20), top: b.top, keys: !!h.querySelector('kbd'), wide: h.scrollWidth <= h.clientWidth + 1 }; }")
                check(f"{tag}: \"?\" opens the color key first, with streams, path, edge and freeways, and names what is off (round 4)", k["sw"] and k["wide"] and k["keys"] and k["top"] < size[1] / 2 and all(any(w in t for t in k["t"]) for w in ("Blue: streams", "Pink: your leaf's path", "Red: edge of the", "Gold: freeways", "lakes")) and not any("Violet" in t for t in k["t"]) and "irrigation canals (violet)" in pg.locator("#shhelp").inner_text(), json.dumps(k)[:420]); shot(pg, f"item 7 color key {size[0]}x{size[1]}")
                pg.click("#shhelpx"); check(f"{tag}: no page errors", not pg.errs, "; ".join(pg.errs)[:300]); c.close()
                c, pg = open_map("bear", size, "#drop=42.19692,-122.71442&fly=1"); pg.wait_for_function("() => document.body.classList.contains('flying')", timeout=30000); pg.wait_for_timeout(9000)
                pg.evaluate("() => { const s = document.getElementById('flyscrub'); s.value = '400'; s.dispatchEvent(new Event('input', { bubbles: true })); }"); pg.wait_for_timeout(1200)
                f = pg.evaluate("""() => { const W = window.__shed, L = W.state.leaf, hud = document.getElementById('flyhud').textContent, P = L.profile, box = (i) => { const e = document.getElementById(i); if (!e || getComputedStyle(e).display === 'none') return 0; const b = e.getBoundingClientRect(); return b.width * b.height; };
                  return { hud, dot: window.__stripDot, max: P[P.length - 1].d, ov: L.ovKm || 0, cover: (box('flybar') + box('strip') + box('flycap')) / (innerWidth * innerHeight) }; }""")
                m = re.search(r"([\d.,]+) (mi|miles|km)\b(?! in)", f["hud"]); km = float(m[1].replace(",", "")) * (1 if m[2] == "km" else 1.609344) if m else -1
                check(f"{tag}: in a flythrough the chart's dot is where the distance says", bool(m) and f["dot"] is not None and abs(km - f["ov"] - f["dot"]) < .02 * f["max"] + .1, f"text {km:.2f} km, dot {f['dot']} km of {f['max']:.1f}, over land {f['ov']} | {f['hud'][:120]}")
                check(f"{tag}: controls, chart and caption cover well under half the screen", f["cover"] < .4, f"{f['cover']:.0%}"); xb = pg.evaluate("() => { const b = document.getElementById('flyexit').getBoundingClientRect(); return [b.left, b.right, b.height]; }"); check(f"{tag}: the flythrough's Exit button is on screen", xb[0] >= 0 and xb[1] <= size[0] and xb[2] >= 43.9, str(xb)); shot(pg, f"item 8 flythrough {size[0]}x{size[1]}"); check(f"{tag}: flythrough: no page errors", not pg.errs, "; ".join(pg.errs)[:300]); c.close()
            for key in FOLD:
                c, pg = open_map(key, PH); ex = pg.get_attribute("#q", "placeholder").split("e.g. ")[1]; shot(pg, f"item 10 example {key} 375x812"); search(pg, ex); pg.wait_for_timeout(1500)
                s = pg.evaluate("() => { const L = window.__shed.state.leaf; return { leaf: !!L, label: L && L.label, msg: document.getElementById('searchmsg').textContent, body: document.body.innerText.includes('SWE') }; }")
                check(f"second {key}: the example \"{ex}\" drops a leaf", s["leaf"] and not s["msg"], json.dumps(s)); check(f"second {key}: no \"SWE\" on the page", not s["body"]); c.close()
            c, pg = open_map("bear", PH, "#mode=play"); pg.wait_for_timeout(800)
            t = pg.evaluate("""async () => { const p = window.__play; for (const d of document.querySelectorAll('#gpanel button, #xpanel button, #gpanel summary, #xpanel summary')) if (/Dam operator/.test(d.textContent)) { d.click(); break; } await new Promise((r) => setTimeout(r, 700)); return [...document.querySelectorAll('a.golink')].map((a) => [a.textContent, a.getAttribute('href'), a.getBoundingClientRect().height]); }""")
            check("second: Dam operator on Bear Creek links to the maps that have it", len(t) == 2 and {x[1] for x in t} == {"../rogue-river/#mode=play", "../applegate-river/#mode=play"} and all(x[2] >= 43.9 for x in t), json.dumps(t)); shot(pg, "item 12 dam operator 375x812"); c.close()
            c, pg = open_map("bear", DT); p = pg.evaluate(SPOT, True); tap(pg, *p, DT); pg.wait_for_timeout(2500); shot(pg, "item 9 plain words 1440x900"); c.close()

        if want("all8"):
            for key in FOLD:
                for size in ((390, 844, True), DT):
                    c, pg = open_map(key, size); p = pg.evaluate(SPOT, True); tap(pg, *p, size); pg.wait_for_timeout(2500); s = pg.evaluate(LEAF); l = pg.evaluate(LEAD)
                    check(f"all8 {key} {size[0]}x{size[1]}: opens, a tap drops a leaf, the time line shows, no page errors", bool(s) and bool(l) and not pg.errs and len(pg.epqs) == 1, f"{l and l['text']} | {'; '.join(pg.errs)[:200]} | {len(pg.epqs)}"); shot(pg, f"all maps {key} {size[0]}x{size[1]}"); c.close()
        br.close()
    srv.shutdown()
    print(f"{n[0] - len(fails)} of {n[0]} checks passed"); [print("  FAILED", f) for f in fails]
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
