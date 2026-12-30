"""v2.8 layout shells and views (src/shell.js, src/shell.css): headless Chromium test of the built pages, outside run_all.py
(the node suite tests the logic in a vm; only a browser lays the page out).

    py -3.11 test_shell_browser.py [page keys: rogue,bear] [--shots <folder>] [--quick]

Serves the project folder on a local http port. For each size 390x844, 768x1024 (tablet upright), 1024x768 (tablet on its
side, or a small desktop), 1440x900, with a coarse (touch) and a fine (mouse) pointer:
  right shell and layout (data-shell, data-lay, wsshell fired once at start); the map canvas fills its box;
  the view switch is on screen and clickable; Standard -> Science -> Play: data-mode, wsmode, #mode= in the link,
  localStorage; Science panel shown with numbers; CSV downloads (stream, route, gauges); reload keeps the view (storage)
  and a #mode= link wins; sheet layouts: a new card opens the sheet at peek (2.8.1), the handle cycles peek/half/full, arrow
  keys and a drag snap it; side layout: the panel folds away and back; desktop: map beside the side panel, detail panel
  on the right, hover readout on a gauge, "?" opens the shortcut help, 1/2 switch views; a live resize from desktop to
  phone width switches the shell; no page errors.
Also: with shell.js and shell.css blocked the page lays out exactly as the 2.7.0 page (same template without the two
lines), at 390x844 and 1440x900. Screenshots of each shell x view go to --shots.
Not a real phone or tablet: touch and pointer type are emulated by Chromium."""
import argparse, functools, http.server, json, os, re, socketserver, sys, threading, urllib.parse
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = {"rogue": "Watershed Rogue River 11 29 26.html", "bear": "Watershed Bear Creek 11 29 26.html"}
SIZES = [(390, 844), (768, 1024), (1024, 768), (1440, 900)]
WANT = {(390, 844, True): ("phone", "sheet"), (390, 844, False): ("phone", "sheet"), (768, 1024, True): ("tablet", "sheet"), (768, 1024, False): ("tablet", "sheet"),
        (1024, 768, True): ("tablet", "side"), (1024, 768, False): ("desktop", "fixed"), (1440, 900, True): ("desktop", "fixed"), (1440, 900, False): ("desktop", "fixed")}


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from overlay import Overlay as Quiet


def serve():
    s = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT)); s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


INIT = """window.__ev = []; for (const t of ['wsshell', 'wsmode']) addEventListener(t, (e) => window.__ev.push([t, e.detail]));"""
STATE = """() => { const H = document.documentElement.dataset, vis = (e) => !!e && e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
  const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
  const m = document.getElementById('map'), cw = document.getElementById('cardwrap'), d = document.getElementById('shdock');
  const btns = [...document.querySelectorAll('#shdock [data-mode]')].filter(vis).map((b) => { const q = b.getBoundingClientRect(); const at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return [b.dataset.mode, q.top >= 0 && q.bottom <= innerHeight && q.left >= 0 && q.right <= innerWidth && (at === b || b.contains(at)), Math.round(q.height)]; });
  return { shell: H.shell, lay: H.lay, mode: H.mode, fold: H.fold || '', ev: window.__ev.map((e) => e[0] + ':' + (e[1].shell || e[1].mode)), hash: location.hash, stored: localStorage.getItem('wsMode'),
    map: r(m), canvas: m ? [m.width, m.height, Math.round(m.clientWidth * devicePixelRatio), Math.round(m.clientHeight * devicePixelRatio)] : null,
    card: vis(cw) ? r(cw) : null, snap: cw ? cw.dataset.snap : null, sci: vis(document.getElementById('shsci')), sciText: (document.getElementById('shsci') || {}).textContent || '',
    note: vis(document.getElementById('shnote')), header: r(document.querySelector('header.top')), dock: vis(d) ? r(d) : null, btns, scrollW: document.documentElement.scrollWidth, w: innerWidth, h: innerHeight }; }"""


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("keys", nargs="?", default="rogue,bear"); ap.add_argument("--shots", default=""); ap.add_argument("--quick", action="store_true")
    a = ap.parse_args()
    if a.shots: os.makedirs(a.shots, exist_ok=True)
    srv = serve(); base = f"http://127.0.0.1:{srv.server_address[1]}/"
    fails, log = [], []

    def check(name, cond, detail=""):
        log.append(("ok  " if cond else "FAIL") + f" {name} {detail if not cond else ''}".rstrip()); print(log[-1][:400])
        if not cond: fails.append(name)

    with sync_playwright() as pw:
        br = pw.chromium.launch(channel=os.environ.get("PW_CHANNEL") or None, args=[] if os.environ.get("WS_GPU") else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])

        def open_page(url, w, h, coarse, block=False):
            ctx = br.new_context(viewport={"width": w, "height": h}, has_touch=coarse, is_mobile=coarse and w < 600, device_scale_factor=2 if w < 600 else 1, accept_downloads=True)
            ctx.add_init_script(INIT)
            pg = ctx.new_page(); errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            if block: pg.route(re.compile(r".*/shell\.(js|css)$"), lambda r: r.abort())
            pg.goto(url, wait_until="load", timeout=120000)
            pg.wait_for_function("() => window.__shed && window.__shed.HOOKS", timeout=60000)
            if not block: pg.wait_for_function("() => window.__shell && window.__shell.shell", timeout=30000)
            pg.wait_for_timeout(1200)
            return ctx, pg, errs

        for key in a.keys.split(","):
            url = base + urllib.parse.quote(PAGES[key])
            combos = [(w, h, c) for (w, h) in SIZES for c in (True, False)]
            if key != "rogue" or a.quick: combos = [(390, 844, True), (1024, 768, True), (1440, 900, False)]
            for w, h, coarse in combos:
                want_shell, want_lay = WANT[(w, h, coarse)]
                tag = f"{key} {w}x{h} {'coarse' if coarse else 'fine'}"
                ctx, pg, errs = open_page(url, w, h, coarse)
                st = pg.evaluate(STATE)
                check(f"{tag}: shell {want_shell}/{want_lay}", st["shell"] == want_shell and st["lay"] == want_lay and st["ev"] == [f"wsshell:{want_shell}", "wsmode:standard"] and st["mode"] == "standard", json.dumps(st))
                check(f"{tag}: canvas fills its box, no sideways scroll", st["canvas"][0] == st["canvas"][2] and st["canvas"][1] == st["canvas"][3] and st["scrollW"] <= w, json.dumps(st["canvas"]) + f" scrollW {st['scrollW']}")
                ok_btns = len(st["btns"]) == 3 and all(b[1] and b[2] >= 44 for b in st["btns"])
                check(f"{tag}: view switch on screen, 3 buttons, clickable, 44 px tall", ok_btns, json.dumps(st["btns"]))
                if want_lay == "fixed":
                    sw = pg.evaluate("() => document.querySelector('header.top').getBoundingClientRect().width")
                    check(f"{tag}: map beside the side panel", abs(st["map"][0] - sw) <= 2 and st["map"][0] + st["map"][2] == w, f"map {st['map']} side {sw}")
                # drop a leaf from the search: card (sheet: at peek, 2.8.1)
                pg.click("#addrpill") if pg.evaluate("() => document.getElementById('addrbar').classList.contains('folded')") else None
                pg.fill("#q", "20 E Main St"); pg.press("#q", "Enter"); pg.wait_for_timeout(1500)
                st = pg.evaluate(STATE)
                check(f"{tag}: card shown after a search", bool(st["card"]), json.dumps(st["card"]))
                if want_lay == "sheet":
                    hs = {}
                    check(f"{tag}: new card opens the sheet at peek, map in view above it", st["snap"] == "peek" and st["card"][1] > 0.7 * h, json.dumps([st["snap"], st["card"]]))
                    hs["peek"] = st["card"][3]
                    pg.click("#shgrip"); pg.wait_for_timeout(900); s2 = pg.evaluate(STATE); hs["half"] = s2["card"][3]
                    pg.focus("#shgrip"); pg.keyboard.press("ArrowUp"); pg.wait_for_timeout(900); s3 = pg.evaluate(STATE); hs["full"] = s3["card"][3]
                    pg.keyboard.press("ArrowDown"); pg.wait_for_timeout(900); s4 = pg.evaluate(STATE)
                    pg.keyboard.press("ArrowDown"); pg.wait_for_timeout(900); s4b = pg.evaluate(STATE)
                    check(f"{tag}: handle press and arrow keys: peek -> half -> full -> half -> peek", (s2["snap"], s3["snap"], s4["snap"], s4b["snap"]) == ("half", "full", "half", "peek") and hs["peek"] < hs["half"] < hs["full"], json.dumps(hs))
                    g = pg.locator("#shgrip").bounding_box(); x0, y0 = g["x"] + g["width"] / 2, g["y"] + g["height"] / 2
                    pg.mouse.move(x0, y0); pg.mouse.down(); pg.mouse.move(x0, y0 - h * 0.25, steps=12); pg.wait_for_timeout(150); pg.mouse.up(); pg.wait_for_timeout(350)
                    s5 = pg.evaluate(STATE)
                    check(f"{tag}: drag the handle up snaps to half", s5["snap"] == "half", s5["snap"])
                    check(f"{tag}: sheet above the dock, top pill not covered", s5["card"][1] + s5["card"][3] <= s5["dock"][1] + 1 and s5["card"][1] > s5["header"][1], f"card {s5['card']} dock {s5['dock']} header {s5['header']}")
                    if (w, h) == (768, 1024):
                        pg.evaluate("() => { window.__ev.length = 0; }"); pg.set_viewport_size({"width": 1024, "height": 768}); pg.wait_for_timeout(700)
                        r = pg.evaluate(STATE); pos = pg.evaluate("() => getComputedStyle(document.getElementById('cardwrap')).position")
                        ok = r["shell"] == "tablet" and r["lay"] == ("side" if coarse else "fixed") if coarse else r["shell"] == "desktop" and r["lay"] == "fixed"
                        check(f"{tag}: rotate to 1024x768: layout follows, canvas fills its box", ok and r["canvas"][0] == r["canvas"][2] and r["canvas"][1] == r["canvas"][3] and (pos != "fixed" if coarse else True)
                              and (r["ev"] == [] if coarse else r["ev"] == ["wsshell:desktop"]), json.dumps({k: r[k] for k in ("shell", "lay", "ev", "canvas")}) + " cardwrap " + pos)
                        pg.set_viewport_size({"width": w, "height": h}); pg.wait_for_timeout(700)
                        r = pg.evaluate(STATE); check(f"{tag}: rotate back: sheet again", r["lay"] == "sheet" and r["snap"] in ("peek", "half", "full"), json.dumps({k: r[k] for k in ("shell", "lay", "snap")}))
                if want_lay == "side":
                    pg.click("#shfold"); pg.wait_for_timeout(1200)
                    f = pg.evaluate("() => [document.documentElement.dataset.fold, document.querySelector('header.top').getBoundingClientRect().right, getComputedStyle(document.querySelector('header.top')).visibility]")
                    pg.click("#shfold"); pg.wait_for_timeout(1200)
                    g = pg.evaluate("() => [document.documentElement.dataset.fold || '', document.querySelector('header.top').getBoundingClientRect().left]")
                    check(f"{tag}: side panel folds away and back", f[0] == "1" and f[1] <= 1 and f[2] == "hidden" and g[0] == "" and abs(g[1]) <= 1, json.dumps([f, g]))
                if want_lay == "fixed":
                    cr = pg.evaluate("() => { const c = document.getElementById('cardwrap').getBoundingClientRect(), s = document.querySelector('header.top').getBoundingClientRect(); return [c.left, c.right, s.left, s.right]; }")
                    check(f"{tag}: the stream card is in the left panel", cr[0] >= cr[2] - 1 and cr[1] <= cr[3] + 1 and cr[1] < w / 2, str(cr))          # round 5: it was a box at the right
                    pg.evaluate("() => { const p = document.getElementById('panel'); if (p.hidden) document.getElementById('paneltoggle').click(); }"); pg.wait_for_timeout(300)
                    pr = pg.evaluate("() => { const p = document.getElementById('panel').getBoundingClientRect(), s = document.getElementById('addrbar').getBoundingClientRect(), t = document.querySelector('header.top .box').getBoundingClientRect(), h = document.querySelector('header.top').getBoundingClientRect(); return [p.left, p.width, p.top, Math.max(s.bottom, t.bottom), h.width, p.bottom]; }")
                    check(f"{tag}: Settings fill the side panel under the search", abs(pr[0]) <= 1 and abs(pr[1] - pr[4]) <= 1 and pr[2] >= pr[3] - 1 and pr[5] <= h, json.dumps(pr))
                    pg.click("#addrpill") if pg.evaluate("() => document.getElementById('addrbar').classList.contains('folded')") else None; pg.wait_for_timeout(500)
                    ac = pg.evaluate("""() => { const a = document.getElementById('addrinfo'); if (!a || a.hidden || !a.lastElementChild) return 'none';
                      const e = a.lastElementChild; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                      return [!!at && a.contains(at), !document.getElementById('panel').hidden, Math.round(r.top), Math.round(document.getElementById('panel').getBoundingClientRect().top)]; }""")
                    check(f"{tag}: reopened search with the address card is not under Settings", ac == "none" or (ac[0] and ac[1]), json.dumps(ac))
                    pg.keyboard.press("Escape")
                shot = lambda m: a.shots and pg.screenshot(path=os.path.join(a.shots, f"shell {key} {want_shell} {want_lay} {w}x{h} {'coarse' if coarse else 'fine'} {m}.png"))
                shot("1 standard")
                check(f"{tag}: Standard shows the accuracy note", st["note"] and not st["sci"], f"note {st['note']} sci {st['sci']}")
                # Science
                pg.evaluate("() => { window.__ev.length = 0; }")
                pg.click('#shdock [data-mode="science"]'); pg.wait_for_timeout(500)
                st = pg.evaluate(STATE)
                check(f"{tag}: Science: data-mode, event, link, storage", st["mode"] == "science" and st["ev"] == ["wsmode:science"] and "mode=science" in st["hash"] and "at=" in st["hash"] and st["stored"] == "science", json.dumps({k: st[k] for k in ("mode", "ev", "hash", "stored")}))
                check(f"{tag}: Science panel with numbers, formula, gauges, accuracy", st["sci"] and all(t in st["sciText"] for t in ("Discharge", "V = V_EROM", "USGS", "Accuracy log", "896 measured monthly means", "64.7%")), st["sciText"][:300])
                srcs = pg.evaluate("() => { const d = document.querySelector('#card details.srcs'); return d && d.open; }")
                check(f"{tag}: Science opens Sources and dates", srcs is True, str(srcs))
                if want_lay == "sheet": pg.click("#shgrip"); pg.wait_for_timeout(350)       # to full, so the buttons are on screen
                for bid, word in (("shcsvs", "stream"), ("shcsvr", "route"), ("shcsvg", "gauges")):
                    pg.locator("#" + bid).scroll_into_view_if_needed()
                    with pg.expect_download(timeout=15000) as dl: pg.click("#" + bid)
                    d = dl.value; p = d.path(); txt = open(p, encoding="utf-8").read()
                    lines = txt.strip().splitlines()
                    good = d.suggested_filename.endswith(".csv") and word in d.suggested_filename and len(lines) >= 3 and "undefined" not in txt and "NaN" not in txt
                    check(f"{tag}: CSV {word}", good, f"{d.suggested_filename} {len(lines)} lines {lines[:2]}")
                shot("2 science")
                # Play (hand-off to play.js)
                has_play = pg.evaluate("() => !!window.__play")
                if has_play:
                    pg.evaluate("() => { window.__ev.length = 0; }"); pg.click('#shdock [data-mode="play"]'); pg.wait_for_timeout(500)
                    st = pg.evaluate(STATE)
                    check(f"{tag}: Play: data-mode, event, link", st["mode"] == "play" and st["ev"] == ["wsmode:play"] and "mode=play" in st["hash"] and not st["sci"], json.dumps({k: st[k] for k in ("mode", "ev", "hash")}))
                    shot("3 play")
                    # 2.8.0 phone fixes: one sheet at a time, one way into Play, the X in its own header row, a new leaf at half
                    ONE = """() => { const vis = (e) => !!e && !e.hidden && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0;
                      const g = document.getElementById('gpanel'), gb = document.getElementById('gbtn'), cw = document.getElementById('cardwrap'), d = document.getElementById('shdock').getBoundingClientRect();
                      const gr = g && vis(g) ? g.getBoundingClientRect() : null;
                      return { g: vis(g), gbtn: vis(gb), card: vis(cw), snap: cw.dataset.snap, gTop: gr ? Math.round(gr.top) : null, gBottom: gr ? Math.round(gr.bottom) : null, gLeft: gr ? Math.round(gr.left) : null, dockTop: Math.round(d.top),
                        sheets: ['panel', 'xpanel', 'gpanel', 'cardwrap'].filter((i) => vis(document.getElementById(i))) }; }"""
                    o = pg.evaluate(ONE)
                    check(f"{tag}: Play panel open, no Play button in the top row (the view switch is the way in)", o["g"] and not o["gbtn"], json.dumps(o))
                    if want_lay == "sheet":
                        check(f"{tag}: one sheet at a time: the Play panel takes the card's place, above the view switch", o["sheets"] == ["gpanel"] and o["gBottom"] <= o["dockTop"] + 1 and o["gTop"] > 40, json.dumps(o))
                    if want_lay == "fixed":
                        check(f"{tag}: Play panel in the side panel", o["gLeft"] == 0, json.dumps(o))
                    pg.click("#gclose"); pg.wait_for_timeout(300); o2 = pg.evaluate(ONE)
                    pg.click('#shdock [data-mode="play"]'); pg.wait_for_timeout(400); o3 = pg.evaluate(ONE)
                    check(f"{tag}: closing Play brings the card back; the view switch's Play reopens it", not o2["g"] and o2["card"] and o3["g"] and pg.evaluate("() => document.documentElement.dataset.mode") == "play", json.dumps([o2, o3]))
                    pg.click("#gclose"); pg.wait_for_timeout(300)
                    if want_lay == "sheet":
                        pg.click("#paneltoggle"); pg.wait_for_timeout(300); o4 = pg.evaluate(ONE)
                        pg.click("#panelclose"); pg.wait_for_timeout(300); o5 = pg.evaluate(ONE)
                        check(f"{tag}: Settings take the card's place, closing brings it back", o4["sheets"] == ["panel"] and o5["sheets"] == ["cardwrap"], json.dumps([o4["sheets"], o5["sheets"]]))
                        # a tap on the map with Settings open: Settings close, the new card shows
                        pg.click("#paneltoggle"); pg.wait_for_timeout(300)
                        hb = pg.evaluate("() => document.querySelector('header.top').getBoundingClientRect().bottom")
                        pg.mouse.click(w / 2, hb + 25); pg.wait_for_timeout(900); o6 = pg.evaluate(ONE)
                        check(f"{tag}: a map tap with Settings open closes them and shows the card", o6["sheets"] == ["cardwrap"], json.dumps(o6))
                        # at full, a new search takes the card back to peek (2.8.1); the X has its own row (content scrolled under it never shows beside it)
                        pg.evaluate("() => window.__shell.setSnap('full')"); pg.wait_for_timeout(300)
                        pg.click('#shdock [data-mode="science"]'); pg.wait_for_timeout(500)
                        xr = pg.evaluate("""() => { const cw = document.getElementById('cardwrap'); cw.scrollTop = 400; const x = document.getElementById('cardclose').getBoundingClientRect(), h = cw.querySelector('.shhead').getBoundingClientRect();
                          const at = document.elementFromPoint(x.left - 8, x.top + x.height / 2); return [x.top >= h.top - 1 && x.bottom <= h.bottom + 1, !!at && !!at.closest('.shhead'), Math.round(x.top), Math.round(h.top), Math.round(h.bottom), cw.scrollTop]; }""")
                        check(f"{tag}: the card's X sits in the header row, nothing runs beside or under it when scrolled", xr[0] and xr[1] and xr[5] > 0, json.dumps(xr))
                        pg.wait_for_timeout(200); shot("4 science scrolled full")
                        pg.click('#shdock [data-mode="play"]'); pg.wait_for_timeout(400); pg.click("#gclose"); pg.wait_for_timeout(300)
                        pg.evaluate("() => window.__shell.setSnap('full')"); pg.wait_for_timeout(200)
                        if pg.evaluate("() => document.getElementById('addrbar').classList.contains('folded')"): pg.click("#addrpill")
                        pg.fill("#q", "20 E Main St, Medford 97501"); pg.press("#q", "Enter"); pg.wait_for_timeout(1500)
                        o7 = pg.evaluate("() => [window.__shell.snap, document.getElementById('cardwrap').getBoundingClientRect().top, document.querySelector('header.top').getBoundingClientRect().bottom, (window.__shed.state.leaf || {}).lat, (window.__shed.state.leaf || {}).lon]")
                        check(f"{tag}: from full, a new search takes the card to peek, the map shows above it; 20 E Main St, Medford 97501 lands in Medford", o7[0] == "peek" and o7[1] > o7[2] + 100 and o7[3] and abs(o7[3] - 42.3259) < 0.01 and abs(o7[4] + 122.8733) < 0.01, json.dumps(o7))
                        shot("5 play card peek")
                # reload: storage keeps the view; a link wins
                pg.evaluate("() => localStorage.setItem('wsMode', 'science')")
                pg.goto(url, wait_until="load"); pg.wait_for_function("() => window.__shell && window.__shell.shell", timeout=60000); pg.wait_for_timeout(500)
                r1 = pg.evaluate("() => [document.documentElement.dataset.mode, location.hash]")
                pg.goto(url + "#mode=standard", wait_until="load"); pg.wait_for_function("() => window.__shell && window.__shell.shell", timeout=60000); pg.wait_for_timeout(300)
                r2 = pg.evaluate("() => document.documentElement.dataset.mode")
                check(f"{tag}: reload keeps Science (storage); #mode=standard link wins", r1[0] == "science" and "mode=science" in r1[1] and r2 == "standard", json.dumps([r1, r2]))
                if want_shell == "desktop":
                    # hover readout on a gauge
                    pt = pg.evaluate("""() => { const W = window.__shed, c = document.getElementById('map'), r = c.getBoundingClientRect(), v = new THREE.Vector3();
                      for (const G of W.D.gauges) { v.set((G.u - .5) * W.D.wkm, W.heightUV(G.u, G.v) / 1000 * W.D.vex, (G.v - .5) * W.D.hkm).project(W.camera);
                        const x = r.left + (v.x + 1) / 2 * r.width, y = r.top + (1 - v.y) / 2 * r.height;
                        if (v.z < 1 && x > r.left + 30 && x < r.right - 420 && y > r.top + 30 && y < r.bottom - 30) { const at = document.elementFromPoint(x, y); if (at === c || at && at.id === 'labels') return [x, y, G.id]; } } return null; }""")
                    if pt:
                        pg.mouse.move(pt[0] - 30, pt[1] - 30); pg.wait_for_timeout(150); pg.mouse.move(pt[0], pt[1], steps=4); pg.wait_for_timeout(400)
                        tip = pg.evaluate("() => { const t = document.getElementById('shtip'); return t && !t.hidden ? t.textContent : ''; }")
                        check(f"{tag}: hover readout on gauge {pt[2]}", "USGS" in tip, tip)
                    else: check(f"{tag}: a gauge on screen to hover", False, "none found")
                    sp = pg.evaluate("""() => { const W = window.__shed, c = document.getElementById('map'), r = c.getBoundingClientRect(), v = new THREE.Vector3(), cr = document.getElementById('cardwrap').getBoundingClientRect();
                      const gs = W.D.gauges.map((G) => { v.set((G.u - .5) * W.D.wkm, W.heightUV(G.u, G.v) / 1000 * W.D.vex, (G.v - .5) * W.D.hkm).project(W.camera); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; });
                      for (let k = 0; k < W.XY.length / 2; k += 7) { const u = W.XY[2 * k], vv = W.XY[2 * k + 1]; v.set((u - .5) * W.D.wkm, W.heightUV(u, vv) / 1000 * W.D.vex, (vv - .5) * W.D.hkm).project(W.camera);
                        const x = r.left + (v.x + 1) / 2 * r.width, y = r.top + (1 - v.y) / 2 * r.height;
                        if (v.z < 1 && x > r.left + 40 && x < (cr.width && cr.left > r.left ? Math.min(r.right, cr.left) : r.right) - 40 && y > r.top + 40 && y < r.bottom - 40 && gs.every((g) => Math.hypot(g[0] - x, g[1] - y) > 40)) { const at = document.elementFromPoint(x, y); if (at === c) return [x, y]; } } return null; }""")
                    if sp:
                        pg.mouse.move(sp[0] - 25, sp[1] - 25); pg.wait_for_timeout(150); pg.mouse.move(sp[0], sp[1], steps=4); pg.wait_for_timeout(400)
                        tip = pg.evaluate("() => { const t = document.getElementById('shtip'); return t && !t.hidden ? t.textContent : ''; }")
                        check(f"{tag}: hover readout on a stream", "cfs" in tip and "USGS" not in tip, tip)
                    else: check(f"{tag}: a stream on screen to hover", False, "none found")
                    pg.mouse.move(w - 5, h - 5)
                    pg.evaluate("() => document.activeElement && document.activeElement.blur && document.activeElement.blur()")
                    pg.keyboard.press("?"); pg.wait_for_timeout(200)
                    hopen = pg.evaluate("() => document.getElementById('shhelp').open && document.getElementById('shhelp').textContent")
                    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
                    hclosed = pg.evaluate("() => !document.getElementById('shhelp').open")
                    pg.keyboard.press("2"); pg.wait_for_timeout(200); k2 = pg.evaluate("() => document.documentElement.dataset.mode")
                    pg.keyboard.press("1"); pg.wait_for_timeout(200); k1 = pg.evaluate("() => document.documentElement.dataset.mode")
                    check(f"{tag}: ? help lists shortcuts, Esc closes, 2 and 1 switch views", bool(hopen) and "Science view" in hopen and hclosed and k2 == "science" and k1 == "standard", json.dumps([bool(hopen), hclosed, k2, k1]))
                    # live switch: narrow the window to a phone width
                    pg.evaluate("() => { window.__ev.length = 0; }"); pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(600)
                    st = pg.evaluate(STATE)
                    check(f"{tag}: resize to 390 px switches to the phone shell", st["shell"] == "phone" and st["lay"] == "sheet" and "wsshell:phone" in st["ev"] and st["canvas"][0] == st["canvas"][2], json.dumps({k: st[k] for k in ("shell", "lay", "ev", "canvas")}))
                check(f"{tag}: no page errors", not errs, "; ".join(errs)[:300])
                ctx.close()
            # without shell.*: same layout as the 2.7.0 page (this template without its two shell lines)
            html = open(os.path.join(ROOT, PAGES[key]), encoding="utf-8").read()
            old = html.replace('<link rel="stylesheet" href="shell.css">\n', "").replace('<script src="shell.js" defer></script>\n', "")
            check(f"{key}: 2.7.0 copy differs only by the two shell lines", len(html) - len(old) == len('<link rel="stylesheet" href="shell.css">\n') + len('<script src="shell.js" defer></script>\n'), "")
            BOX = """() => { const out = {}; for (const s of ['header.top', '#addrbar', '#addrcard', '#cardwrap', '#panel', '#map', '#strip', '#addrpill', '#paneltoggle', '#q', '#nav']) { const e = document.querySelector(s); if (!e) { out[s] = null; continue; } const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); out[s] = [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height), cs.position, cs.display]; }
              out.data = Object.assign({}, document.documentElement.dataset); out.dock = !!document.getElementById('shdock'); return out; }"""
            for w, h in ((390, 844), (1440, 900)):
                boxes = []
                for which in ("blocked", "2.7.0"):
                    c2 = br.new_context(viewport={"width": w, "height": h}, has_touch=w < 600, is_mobile=w < 600, device_scale_factor=2 if w < 600 else 1)
                    p2 = c2.new_page(); e2 = []; p2.on("pageerror", lambda e: e2.append(str(e)))
                    p2.route(re.compile(r".*/shell\.(js|css)$"), lambda r: r.abort())
                    if which == "2.7.0": p2.route(url, lambda r: r.fulfill(status=200, content_type="text/html; charset=utf-8", body=old))
                    p2.goto(url, wait_until="load", timeout=120000); p2.wait_for_function("() => window.__shed && window.__shed.HOOKS", timeout=60000); p2.wait_for_timeout(1200)
                    p2.fill("#q", "20 E Main St"); p2.press("#q", "Enter"); p2.wait_for_timeout(1200)
                    boxes.append(p2.evaluate(BOX))
                    if which == "blocked" and a.shots: p2.screenshot(path=os.path.join(a.shots, f"shell {key} no shell files {w}x{h}.png"))
                    check(f"{key} {w}x{h} {which}: no page errors", not e2, "; ".join(e2)[:200]); c2.close()
                check(f"{key} {w}x{h}: without shell.* the layout equals 2.7.0, no shell attributes or dock", boxes[0] == boxes[1] and not boxes[0]["data"] and not boxes[0]["dock"], json.dumps(boxes)[:600])
        br.close()
    srv.shutdown()
    print(f"shell browser test: {len(log) - len(fails)}/{len(log)} pass")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
