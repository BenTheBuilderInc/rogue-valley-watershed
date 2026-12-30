"""2.9.0 phone test fixes (12 12 26; iPhone 17 Safari test of 12 4 26): browser test of the built pages.

    py -3.11 test_phone_fixes_browser.py [--keys rogue,bear,...] [--shots <folder>] [--full rogue]

Serves the project folder on a local http port and opens each page at 390x844 (touch, phone) and 1440x900 (mouse).
For every page: load and one map tap (screenshots "<key> <size> 1 load.png" and "2 tap.png"), the ground height on the card shows
m and ft, no page errors. For the --full pages (default rogue) also:
  F1 Settings has 4 tabs, Map is one tap away and shows the layers; arrow keys move between tabs.
  F2 (390 only) a drag sends a half sheet to peek while the finger is down, the strip hides when it ends and the map grows;
     the sheet handle brings both back; with the card closed "Elevation graph" brings the strip back; a plain tap changes
     nothing; a real one-finger touch drag (CDP) follows the finger.
  F3 flung far away and zoomed all the way out, the frame's centre comes back over the page and most of the frame is on
     screen; a drag back still moves the map.
  F4 the strip's stream names never overlap each other or the distance label.
  F5 the five peak labels are placed; a tap on the Mt. McLoughlin summit point reads the USGS 3DEP 1 m height (EPQS, live).
  Play: #mode=play loads, the Explore button opens its panel, a tap shows no ground box, no page errors.
Not a real phone: Chromium (Edge) emulation. Playwright's own chromium is not installed on this PC, so Edge is used
(PW_CHANNEL=msedge, the default; PW_CHANNEL= for Playwright's chromium)."""
import argparse, functools, http.server, json, os, socketserver, sys, threading, time, urllib.parse
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = {"rogue": "Watershed Rogue River 11 29 26.html", "bear": "Watershed Bear Creek 11 29 26.html", "ashland": "Watershed Ashland Creek 11 29 26.html",
         "wagner": "Watershed Wagner Creek 11 29 26.html", "applegate": "Watershed Applegate River 11 30 26.html", "illinois": "Watershed Illinois River 11 30 26.html",
         "littlebutte": "Watershed Little Butte Creek 11 30 26.html", "evans": "Watershed Evans Creek 11 30 26.html"}
SIZES = [(390, 844, True), (1440, 900, False)]


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from overlay import Overlay as Quiet


def serve():
    s = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT)); s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


ST = """() => { const W = window.__shed, H = document.documentElement.dataset, cw = document.getElementById('cardwrap'), st = document.getElementById('strip'), m = document.getElementById('map');
  const vis = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0;
  const t = W.controls.target, c = W.camera.position;
  return { lay: H.lay, mode: H.mode, snap: window.__shell.snap, pan: H.shpan || null, panend: H.shpanend || null, card: cw && !cw.hidden, strip: vis(st), mapH: m.clientHeight,
    stripShow: vis(document.getElementById('shstripshow')), ground: vis(document.getElementById('shground')), groundText: (document.getElementById('shground') || {}).textContent || '',
    target: [t.x, t.z], dist: c.distanceTo(t), hx: W.D.wkm / 2, hz: W.D.hkm / 2 }; }"""
# share of the page frame on screen: a 21 x 21 grid of frame points (on the terrain) projected with the camera
ONSCREEN = """() => { const W = window.__shed, v = new THREE.Vector3(); let n = 0, on = 0;
  for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) { const u = i / 20, vv = j / 20; v.set((u - .5) * W.D.wkm, W.heightUV(u, vv) / 1000 * W.D.vex, (vv - .5) * W.D.hkm).project(W.camera); n++; if (v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1) on++; }
  return on / n; }"""


# 2.10.0: after a drop the map follows the leaf, so the view is no longer the opening one these older checks were written for. This
# stops the following and puts the opening view back; the following itself is tested in test_six_fixes_browser.py.
HOLD = """() => { const W = window.__shed, v = window.__v0; window.__shell.follow.stop(); W.controls.enableDamping = false; W.controls.update(); W.controls.enableDamping = true; W.controls.target.fromArray(v[0]); W.camera.position.fromArray(v[1]); W.controls.update(); }"""


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--keys", default=",".join(PAGES)); ap.add_argument("--shots", default=os.path.join(ROOT, "checks 12 12 26"))
    ap.add_argument("--full", default="rogue"); a = ap.parse_args()
    os.makedirs(a.shots, exist_ok=True)
    srv = serve(); base = f"http://127.0.0.1:{srv.server_address[1]}/"
    log, fails, res = [], [], {}

    def check(name, cond, detail=""):
        log.append(("ok  " if cond else "FAIL") + f" {name}" + (f" {detail}" if detail else "")); print(log[-1][:500], flush=True)
        if not cond: fails.append(name)

    with sync_playwright() as pw:
        ch = os.environ.get("PW_CHANNEL", "msedge") or None
        br = pw.chromium.launch(channel=ch, args=[] if os.environ.get("WS_GPU") else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])   # WS_GPU=1: draw on the graphics card

        def open_page(key, w, h, coarse, hash_=""):
            ctx = br.new_context(viewport={"width": w, "height": h}, has_touch=coarse, is_mobile=coarse and w < 600, device_scale_factor=2 if w < 600 else 1)
            ctx.add_init_script("try { localStorage.clear(); } catch (e) {}")
            pg = ctx.new_page(); errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(base + urllib.parse.quote(PAGES[key]) + hash_, wait_until="load", timeout=120000)
            pg.wait_for_function("() => window.__shed && window.__shed.HOOKS && window.__shell && window.__shell.shell", timeout=60000)
            pg.wait_for_timeout(1500); pg.evaluate("() => { const W = window.__shed; window.__v0 = [W.controls.target.toArray(), W.camera.position.toArray()]; }")
            return ctx, pg, errs

        def tap(pg, x, y, coarse):
            if coarse: pg.touchscreen.tap(x, y)
            else: pg.mouse.click(x, y)
            pg.wait_for_timeout(700)

        def map_center(pg):
            b = pg.evaluate("() => { const r = document.getElementById('map').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }")
            return b

        def drag(pg, x0, y0, dx, dy, button="left", steps=12, mid=None):
            pg.mouse.move(x0, y0); pg.mouse.down(button=button)
            for k in range(1, steps + 1):
                pg.mouse.move(x0 + dx * k / steps, y0 + dy * k / steps); pg.wait_for_timeout(16)
                if mid and k == steps // 2: mid()
            pg.mouse.up(button=button); pg.wait_for_timeout(200)

        for key in a.keys.split(","):
            for (w, h, coarse) in SIZES:
                tag = f"{key} {w}x{h}"
                ctx, pg, errs = open_page(key, w, h, coarse)
                pg.screenshot(path=os.path.join(a.shots, f"{tag} 1 load.png"))
                # one tap on the map; on a phone below the middle, clear of the search card and inside the Rogue's red line (60 px above it was outside, 12 17 26)
                cx, cy = map_center(pg); tap(pg, cx, cy + (60 if coarse else 0), coarse)
                try: pg.wait_for_function("() => window.__ground && window.__ground.epqs != null", timeout=12000)
                except Exception: pass
                pg.wait_for_timeout(400)
                s = pg.evaluate(ST); g = pg.evaluate("() => window.__ground || null")
                pg.screenshot(path=os.path.join(a.shots, f"{tag} 2 tap.png"))
                gl = pg.evaluate("() => (document.querySelector('#card #groundline') || {}).textContent || ''")          # 2.10.0: the height is a line on the card, with no box over the map
                check(f"{tag}: tap shows the ground height in ft and m on the card, and no box", not s["ground"] and " ft (" in gl and " m)" in gl, gl[:160])
                res[tag] = {"ground": g, "groundText": gl}
                if key in a.full.split(","):
                    full(pg, tag, w, h, coarse, check, res, drag, tap, map_center, a.shots)
                check(f"{tag}: no page errors", not errs, "; ".join(errs)[:300])
                ctx.close()
            if key in a.full.split(","):           # Play keeps working
                for (w, h, coarse) in SIZES:
                    tag = f"{key} {w}x{h} play"
                    ctx, pg, errs = open_page(key, w, h, coarse, "#mode=play")
                    s = pg.evaluate(ST); check(f"{tag}: Play view on", s["mode"] == "play", s["mode"])
                    xb = pg.query_selector("#xbtn")
                    if xb and xb.is_visible(): xb.click(); pg.wait_for_timeout(500)
                    xo = pg.evaluate("() => { const x = document.getElementById('xpanel') || document.getElementById('gpanel'); return !!x && !x.hidden; }")
                    check(f"{tag}: Explore/Play panel opens", xo)
                    pg.screenshot(path=os.path.join(a.shots, f"{tag} 1 panel.png"))
                    pg.evaluate("() => { for (const id of ['xpanel', 'gpanel']) { const x = document.getElementById(id); if (x) x.hidden = true; } }")
                    cx, cy = map_center(pg); tap(pg, cx, cy, coarse)
                    s = pg.evaluate(ST); check(f"{tag}: a tap in Play shows no ground box", not s["ground"])
                    budget = pg.evaluate("() => window.__play && window.__play.bld && window.__play.bld.BL ? window.__play.bld.BL.budget() : null")
                    check(f"{tag}: building triangle budget", budget == (250000 if coarse else 900000), str(budget))
                    check(f"{tag}: no page errors", not errs, "; ".join(errs)[:300])
                    ctx.close()
        br.close()
    srv.shutdown()
    out = os.path.join(ROOT, "tests", "results_phone_fixes.json")
    with open(out, "w", encoding="utf-8") as f: json.dump({"when": time.strftime("%Y-%m-%d %H:%M"), "fails": fails, "log": log, "res": res}, f, indent=1)
    print(f"\n{len(log) - len(fails)} of {len(log)} checks passed; results {out}; screenshots {a.shots}")
    sys.exit(1 if fails else 0)


def full(pg, tag, w, h, coarse, check, res, drag, tap, map_center, shots):
    shot = lambda n: pg.screenshot(path=os.path.join(shots, f"{tag} {n}.png"))
    pg.evaluate(HOLD); pg.wait_for_timeout(900)
    # ---- labels: no two visible map labels overlap (2.9.0), at the opening view ----
    lo = pg.evaluate("""() => { const e = [...document.querySelectorAll('#labels .lbl')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => [x.textContent, x.getBoundingClientRect(), x.classList.contains('pk')]); const o = [];
      for (let i = 0; i < e.length; i++) for (let j = i + 1; j < e.length; j++) { const a = e[i][1], b = e[j][1]; if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) o.push(e[i][0] + ' / ' + e[j][0]); }
      return { over: o, shown: e.length, peaks: e.filter((x) => x[2]).map((x) => x[0]) }; }""")
    check(f"{tag}: no map labels overlap, peaks shown", not lo["over"] and len(lo["peaks"]) >= 1, json.dumps(lo, ensure_ascii=False)[:400])
    # ---- F5: a USGS reading that lands after the map moved does not reopen the box ----
    late = pg.evaluate("""async () => { const of = window.fetch; let go; window.fetch = (u, o) => String(u).includes('epqs') ? new Promise((r) => { go = () => r(new Response('{"value": "1234"}')); }) : of(u, o);
      const m = document.getElementById('map'), r = m.getBoundingClientRect(), W = window.__shed, v = new THREE.Vector3(); let x = 0, y = 0, bd = 1e9;
      // 2.10.0: the box shows only outside the red line, so press the spot out there nearest the middle of the map
      for (let i = 1; i < 60; i++) for (let j = 1; j < 60; j++) { const u = i / 60, q = j / 60; if ([[0, 0], [-1, 0], [1, 0], [0, 1], [0, -1]].some(([a, b]) => W.insideBoundary(u + a / 40, q + b / 40))) continue; v.set((u - .5) * W.D.wkm, W.heightUV(u, q) / 1000 * W.D.vex, (q - .5) * W.D.hkm).project(W.camera);
        const X = r.left + (v.x + 1) / 2 * r.width, Y = r.top + (1 - v.y) / 2 * r.height, d = Math.hypot(X - r.left - r.width / 2, Y - r.top - r.height / 2); if (X > r.left + 5 && X < r.right - 5 && Y > r.top + 5 && Y < r.bottom - 5 && d < bd) { bd = d; x = X; y = Y; } }
      const ev = (t) => m.dispatchEvent(new PointerEvent(t, { pointerId: 77, clientX: x, clientY: y, bubbles: true, isPrimary: true }));
      const cap = m.setPointerCapture, rel = m.releasePointerCapture; m.setPointerCapture = m.releasePointerCapture = () => {};   // a made-up pointer can't be captured
       ev('pointerdown'); ev('pointerup'); m.setPointerCapture = cap; m.releasePointerCapture = rel;
      const b = document.getElementById('shground'), shown = !b.hidden, asked = !!go; window.__pan.start(); window.__pan.clear(); if (go) go();
      await new Promise((r) => setTimeout(r, 300)); window.fetch = of; return { asked, shown, after: !b.hidden }; }""")
    check(f"{tag}: F5 a late USGS reading does not reopen the box after the map moves", late["asked"] and late["shown"] and not late["after"], json.dumps(late))
    # ---- F5: each summit shows its published feet; a leaf from a search closes the box (review 12 28 26) ----
    sr = pg.evaluate("""async () => { const w = window.__shed, b = document.getElementById('shground'); b.hidden = false; await new Promise((r) => setTimeout(r, 700));
      w.dropLeaf(0.5, 0.5, 'Search test'); await new Promise((r) => setTimeout(r, 50)); return b.hidden; }""")
    check(f"{tag}: F5 a leaf that did not come from a tap closes the box", sr is True, json.dumps(sr))
    pg.evaluate(HOLD)
    # ---- F4 strip names ----
    sl = pg.evaluate("() => window.__stripLabels || null")
    ok = bool(sl) and all(b[0] >= a_[1] + 10 for a_, b in zip(sl["names"], sl["names"][1:])) and all(n[1] <= sl["dist"][0] - 10 for n in sl["names"])
    check(f"{tag}: F4 strip names apart", ok, json.dumps(sl)[:300])
    # ---- F1 Settings tabs ----
    pg.evaluate("() => { const c = document.getElementById('cardclose'); if (c && !document.getElementById('cardwrap').hidden) c.click(); }")
    if pg.evaluate("() => document.getElementById('panel').hidden"): pg.click("#paneltoggle"); pg.wait_for_timeout(400)
    t = pg.evaluate("() => [...document.querySelectorAll('#settabs [role=tab]')].map((b) => b.textContent)")
    check(f"{tag}: F1 four Settings tabs", t == ["Flow", "Map", "Conditions", "About"], json.dumps(t))
    shot("7 settings")
    pg.click("#tab-map"); pg.wait_for_timeout(300)
    mv = pg.evaluate("() => ({ map: !document.getElementById('tp-map').hidden, flow: !document.getElementById('tp-flow').hidden, cont: document.getElementById('showcontours').getBoundingClientRect().height > 0, units: document.getElementById('units').closest('.tabpanel').id, bld: !!document.querySelector('#tp-map input[type=checkbox]#showbld, #tp-map label') })")
    check(f"{tag}: F1 Map tab one tap away, layers and units there", mv["map"] and not mv["flow"] and mv["cont"] and mv["units"] == "tp-map", json.dumps(mv))
    shot("8 settings map")
    pg.focus("#tab-map"); pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(150)
    k = pg.evaluate("() => document.activeElement.id + ' ' + !document.getElementById('tp-cond').hidden")
    check(f"{tag}: F1 arrow key moves to the next tab", k == "tab-cond true", k)
    pg.click("#tab-flow"); pg.click("#panelclose"); pg.wait_for_timeout(300)
    # a leaf again (the panel close may have changed nothing), card open
    cx, cy = map_center(pg)
    if coarse:
        # ---- F2 boxes out of the way (sheet layout) ----
        tap(pg, cx, cy + 60, coarse); pg.wait_for_timeout(500); pg.evaluate(HOLD)
        pg.evaluate("() => window.__shell.setSnap('half')"); pg.wait_for_timeout(300)
        s0 = pg.evaluate(ST)
        mid = {}
        drag(pg, cx - 60, cy + 56, 120, -40, mid=lambda: (mid.update(pg.evaluate(ST)), shot("3 while dragging")))
        pg.wait_for_timeout(400); s1 = pg.evaluate(ST); shot("4 after drag")
        check(f"{tag}: F2 a drag sends the half sheet to peek while the finger is down", s0["snap"] == "half" and mid.get("snap") == "peek" and mid.get("pan") == "1", json.dumps([s0["snap"], mid.get("snap"), mid.get("pan")]))
        check(f"{tag}: F2 strip hidden after the move and the map grows", s0["strip"] and not s1["strip"] and s1["mapH"] > s0["mapH"], json.dumps([s0["strip"], s1["strip"], s0["mapH"], s1["mapH"]]))
        pg.click("#shgrip"); pg.wait_for_timeout(400); s2 = pg.evaluate(ST); shot("5 handle brings back")
        check(f"{tag}: F2 the sheet handle brings the sheet and strip back", s2["snap"] == "half" and s2["strip"] and not s2["pan"], json.dumps([s2["snap"], s2["strip"]]))
        # after a map move the visitor drags the handle up, then moves the map again: the card goes down again (review 12 28 26)
        drag(pg, cx - 60, cy + 56, 120, -40); pg.wait_for_timeout(300); r0 = pg.evaluate(ST)
        gb = pg.evaluate("() => { const r = document.getElementById('shgrip').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }")
        pg.mouse.move(gb[0], gb[1]); pg.mouse.down(); [pg.mouse.move(gb[0], gb[1] - 30 * i) for i in range(1, 11)]; pg.mouse.up(); pg.wait_for_timeout(400); r1 = pg.evaluate(ST)
        check(f"{tag}: F2 dragging the handle up after a move opens the card and brings the strip state back", r0["snap"] == "peek" and r1["snap"] != "peek" and not r1["pan"], json.dumps([r0["snap"], r1["snap"], r1["pan"]]))
        my = max(pg.evaluate("() => document.getElementById('map').getBoundingClientRect().top") + 130, 130)
        drag(pg, cx - 60, my, 120, 20); pg.wait_for_timeout(300); r2 = pg.evaluate(ST)
        check(f"{tag}: F2 the next map move sends the card to peek again", r2["snap"] == "peek" and r2["pan"] == "1", json.dumps([r2["snap"], r2["pan"]]))
        pg.click("#shgrip"); pg.wait_for_timeout(300)
        pg.click("#cardclose"); pg.wait_for_timeout(300)
        drag(pg, cx - 60, cy + 56, 120, 0); pg.wait_for_timeout(300); s3 = pg.evaluate(ST); shot("6 strip button")
        check(f"{tag}: F2 with no card, 'Elevation graph' shows after a drag", not s3["strip"] and s3["stripShow"], json.dumps([s3["strip"], s3["stripShow"]]))
        pg.click("#shstripshow"); pg.wait_for_timeout(300); s4 = pg.evaluate(ST); shot("6b strip shown again")
        check(f"{tag}: F2 'Elevation graph' brings the strip back", s4["strip"] and not s4["stripShow"], json.dumps([s4["strip"], s4["stripShow"]]))
        s5a = pg.evaluate(ST); tap(pg, cx, cy + 60, coarse); s5 = pg.evaluate(ST); pg.evaluate(HOLD)
        check(f"{tag}: F2 a plain tap does not start the move state", not s5["pan"] and s5["strip"], json.dumps([s5["pan"], s5["strip"]]))
        # real one-finger touch drag (CDP): the map turns with the finger
        cdp = pg.context.new_cdp_session(pg)
        tg0 = pg.evaluate("() => { const c = window.__shed.camera.position; return [c.x, c.y, c.z]; }")
        pts = [(cx - 80 + 10 * k, cy + 56) for k in range(17)]
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": pts[0][0], "y": pts[0][1]}]})
        for x, y in pts[1:]: cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y}]}); pg.wait_for_timeout(16)
        mid2 = pg.evaluate(ST)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); pg.wait_for_timeout(500)
        tg1 = pg.evaluate("() => { const c = window.__shed.camera.position; return [c.x, c.y, c.z]; }")
        check(f"{tag}: F2 a real touch drag turns the map and sets the move state", abs(tg1[0] - tg0[0]) + abs(tg1[2] - tg0[2]) > 0.5 and mid2["pan"] == "1", json.dumps([tg0, tg1, mid2["pan"]]))
        pg.click("#shstripshow") if pg.evaluate(ST)["stripShow"] else None
    # ---- F3 flung away and zoomed out ----
    pan_btn = "right"
    for _ in range(8): drag(pg, cx - 150, cy + (56 if coarse else -50), 300, 120, button=pan_btn, steps=8)
    for _ in range(40): pg.mouse.move(cx, cy); pg.mouse.wheel(0, 600); pg.wait_for_timeout(15)
    held = pg.evaluate(ST)
    pg.wait_for_timeout(2500); s6 = pg.evaluate(ST); on = pg.evaluate(ONSCREEN); shot("9 flung and zoomed out")
    inside = abs(s6["target"][0]) <= s6["hx"] + 0.01 and abs(s6["target"][1]) <= s6["hz"] + 0.01
    check(f"{tag}: F3 the turning point is back over the frame", inside, json.dumps([held["target"], s6["target"], s6["hx"], s6["hz"]]))
    check(f"{tag}: F3 at least half the frame on screen, flung and zoomed out", on >= 0.5, f"{on:.2f}")
    res[tag + " F3"] = {"onscreen": on, "target": s6["target"], "dist": s6["dist"]}
    t0 = s6["target"]; drag(pg, cx + 100, cy, -200, -60, button=pan_btn, steps=8); pg.wait_for_timeout(600); t1 = pg.evaluate(ST)["target"]; shot("10 drag back")
    check(f"{tag}: F3 a drag back still moves the map", abs(t1[0] - t0[0]) + abs(t1[1] - t0[1]) > 0.5, json.dumps([t0, t1]))
    # ---- F5 peaks and the McLoughlin summit ----
    pk = pg.evaluate("() => (window.__peakLabels || []).map((q) => q.P.n)")
    check(f"{tag}: F5 peak labels placed", len(pk) >= 1, json.dumps(pk))
    has = pg.evaluate("""() => { const W = window.__shed, P = window.__shell.PEAKS[0], uv = W.lonlatToUV(P.lon, P.lat); if (uv[0] < 0 || uv[0] > 1 || uv[1] < 0 || uv[1] > 1) return null;
      const p = new THREE.Vector3((uv[0] - .5) * W.D.wkm, W.heightUV(uv[0], uv[1]) / 1000 * W.D.vex, (uv[1] - .5) * W.D.hkm);
      W.controls.enableDamping = false; W.controls.update(); W.controls.enableDamping = true;   // drop the glide left from the last drag
      W.controls.target.copy(p); W.camera.position.set(p.x, p.y + 4, p.z + 3); W.controls.update(); return true; }""")
    if has:
        pg.wait_for_timeout(800)
        xy = pg.evaluate("""() => { const W = window.__shed, P = window.__shell.PEAKS[0], uv = W.lonlatToUV(P.lon, P.lat), r = document.getElementById('map').getBoundingClientRect();
          const v = new THREE.Vector3((uv[0] - .5) * W.D.wkm, W.heightUV(uv[0], uv[1]) / 1000 * W.D.vex, (uv[1] - .5) * W.D.hkm).project(W.camera);
          return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; }""")
        pg.evaluate("() => { const c = document.getElementById('cardclose'); if (c) c.click(); }")
        pg.evaluate("() => { window.__ground = null; }")          # a late USGS answer for the spot tapped before must not be read as this one
        tap(pg, xy[0], xy[1], coarse)
        try: pg.wait_for_function("() => window.__ground && window.__ground.epqs != null", timeout=45000)
        except Exception: pass
        g = pg.evaluate("() => window.__ground"); shot("11 summit tap")
        res[tag + " McLoughlin"] = g
        e = g and g.get("epqs")
        check(f"{tag}: F5 Mt. McLoughlin summit tap reads 2,870 to 2,895 m (USGS 3DEP 1 m)", bool(e) and 2870 <= e <= 2895, json.dumps(g))
        gl = pg.evaluate("() => (document.querySelector('#card #groundline') || {}).textContent || ''")
        check(f"{tag}: F5 the card's height line names the McLoughlin summit height", "Mt. McLoughlin summit: 9,493 ft (2,893 m, NGS)" in gl, gl[:200])


if __name__ == "__main__":
    main()
