"""Address fold (2.8.1: the MapLibre pages' markup and rules, driven by shell.js; 2.7.0 had its own inline script):
headless Chromium test of the built pages, outside run_all.py (the node suites load the src JS in a vm, never the template).

    py -3.11 test_fold_browser.py [page keys: rogue,bear] [--shots <folder>] [--block-shell]

Markup: #addrbar.addrbar > button#addrpill.addrpill (aria-controls=addrcard, aria-expanded) + div#addrcard (search form,
results, Use my location, leaf status and clock); class "folded" on #addrbar. play.js's address card is #addrinfo.
Serves the project folder on a local http port (so play.js and buildings load), then at 390x844 (phone, touch) and
768x1024 (tablet, touch): starts open, pill hidden; search + Enter folds (input blurred, focus on the pill, form, leaf lines
and address card hidden; on these sheet layouts the chips and title hide and the top is one row under 14% of a 390x844
screen; the card opens at peek with the map above it); the pill reopens (form, chips, address card back, input focused,
aria-expanded true); a list pick folds; a plain map tap folds on the phone and does not fold on the tablet; a mouse drag folds; a two-finger pinch folds; Use my
location (Medford) folds; "/" reopens; a tap outside the watershed reopens the card with its message (no keyboard); with
play.js blocked the fold still works. --block-shell: the page without shell.js/shell.css: the pill stays hidden, a search
still drops a leaf and shows the card, nothing folds.
Fails if window.__shed is missing (WebGL not running), or on any page error. Not a real phone: touch is emulated."""
import argparse, functools, http.server, json, os, socketserver, sys, threading, urllib.parse
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = {"rogue": "Watershed Rogue River 11 29 26.html", "bear": "Watershed Bear Creek 11 29 26.html"}
SIZES = [("phone", 390, 844), ("tablet", 768, 1024)]
MEDFORD = {"latitude": 42.3265, "longitude": -122.8756}


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from overlay import Overlay as Quiet


def serve():
    h = functools.partial(Quiet, directory=ROOT)
    s = socketserver.ThreadingTCPServer(("127.0.0.1", 0), h); s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


STATE = """() => { const h = document.querySelector('header.top'), b = document.getElementById('addrbar'), p = document.getElementById('addrpill'), q = document.getElementById('q');
  const vis = (e) => !!e && e.getBoundingClientRect().height > 0 && getComputedStyle(e).visibility !== 'hidden';
  const kids = [...h.children].flatMap((c) => c.id === 'addrbar' ? [...c.children] : [c]).filter((c) => c.id !== 'cardwrap' && vis(c));
  const top = kids.reduce((m, c) => Math.max(m, c.getBoundingClientRect().bottom), 0);
  const ac = document.getElementById('addrinfo'), cw = document.getElementById('cardwrap'), cr = cw.getBoundingClientRect(), h1 = document.querySelector('header.top h1');
  return { fold: b.classList.contains('folded'), pill: vis(p) ? p.textContent.trim() : null, expanded: p.getAttribute('aria-expanded'), controls: p.getAttribute('aria-controls'),
    active: document.activeElement && document.activeElement.id, qFocused: document.activeElement === q, nav: vis(document.getElementById('nav')),
    title: vis(h1) && h1.getBoundingClientRect().width > 2,
    form: vis(document.getElementById('searchform')), card: vis(document.getElementById('addrcard')),
    status: vis(document.getElementById('leafstatus')) ? document.getElementById('leafstatus').textContent : null,
    topBottom: Math.round(top), addrinfo: vis(ac) ? Math.round(ac.getBoundingClientRect().height) : 0, vh: innerHeight,
    sheet: cw.hidden ? null : { top: Math.round(cr.top), h: Math.round(cr.height), snap: cw.dataset.snap || '' }, lay: document.documentElement.dataset.lay || '' }; }"""

OUTSIDE = """(box) => { const S = window.__shed, T = window.THREE, m = document.getElementById('map'), r = m.getBoundingClientRect();
  const terr = S.scene.children.filter((o) => o.isMesh && o.geometry && o.geometry.attributes.uv).sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count)[0];
  if (!T || !terr) return null; const ray = new T.Raycaster();
  for (let y = box[1]; y < box[3]; y += 12) for (let x = box[0]; x < box[2]; x += 12) {
    ray.setFromCamera(new T.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), S.camera); const hit = ray.intersectObject(terr)[0];
    if (hit && !S.insideBoundary(hit.uv.x, 1 - hit.uv.y)) return [x, y]; }
  return null; }"""


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("keys", nargs="?", default="rogue,bear"); ap.add_argument("--shots", default=""); ap.add_argument("--block-shell", action="store_true")
    a = ap.parse_args()
    srv = serve(); base = f"http://127.0.0.1:{srv.server_address[1]}/"
    fails, log = [], []
    def check(name, cond, detail=""):
        log.append(("ok  " if cond else "FAIL") + f" {name} {detail}"); print(log[-1])
        if not cond: fails.append(name)
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel=os.environ.get("PW_CHANNEL") or None, args=[] if os.environ.get("WS_GPU") else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        for key in a.keys.split(","):
            url = base + urllib.parse.quote(PAGES[key])
            for label, w, h in SIZES:
                for noplay in (False, True):
                    if noplay and label == "tablet": continue
                    tag = f"{key} {label}{' no play.js' if noplay else ''}"
                    ctx = br.new_context(viewport={"width": w, "height": h}, has_touch=True, is_mobile=(label == "phone"),
                                         device_scale_factor=2 if label == "phone" else 1, geolocation=MEDFORD, permissions=["geolocation"])
                    pg = ctx.new_page(); errs = []
                    pg.on("pageerror", lambda e: errs.append(str(e)))
                    if noplay: pg.route("**/play.js", lambda r: r.abort())
                    if a.block_shell: pg.route("**/shell.*", lambda r: r.abort())
                    pg.goto(url, wait_until="load", timeout=120000)
                    pg.wait_for_function("() => window.__shed && window.__shed.HOOKS", timeout=60000)
                    if not noplay: pg.wait_for_function("() => window.__play", timeout=60000)
                    pg.wait_for_timeout(1500)
                    st = pg.evaluate(STATE)
                    shot = lambda n: a.shots and pg.screenshot(path=os.path.join(a.shots, f"fold {key} {label}{' noplay' if noplay else ''}{' noshell' if a.block_shell else ''} {w}x{h} {n}.png"))
                    shot("1 open")
                    addr = pg.evaluate("() => { const r = window.__shed.search('20 E Main St'); return r.length ? '20 E Main St' : 'Medford'; }")
                    if a.block_shell:   # page without shell.js: no fold, nothing broken
                        check(f"{tag}: no shell: card open, pill hidden", not st["fold"] and st["pill"] is None and st["form"] and st["nav"], json.dumps(st))
                        pg.tap("#q"); pg.fill("#q", addr); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500); st = pg.evaluate(STATE)
                        check(f"{tag}: no shell: search drops a leaf, card shows, nothing folds", st["sheet"] is not None and not st["fold"] and st["pill"] is None and st["form"] and bool(st["status"]), json.dumps(st))
                        shot("2 after search")
                    else:
                        check(f"{tag}: starts open", not st["fold"] and st["pill"] is None and st["nav"] and st["form"] and st["expanded"] == "true" and st["controls"] == "addrcard", json.dumps(st))
                        # 1. search + Enter
                        pg.tap("#q"); pg.fill("#q", addr); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
                        st = pg.evaluate(STATE); sheet = st["lay"] == "sheet"
                        check(f"{tag}: search folds", st["fold"] and not st["qFocused"] and st["active"] == "addrpill" and not st["form"] and not st["card"] and st["status"] is None and bool(st["pill"]) and st["expanded"] == "false" and st["addrinfo"] == 0, json.dumps(st))
                        if sheet:
                            check(f"{tag}: folded top is one row (chips, title hidden), under 14% of 390x844 (118 px)", not st["nav"] and not st["title"] and st["topBottom"] < 0.14 * 844, json.dumps(st))
                            check(f"{tag}: card opens at peek, map in view", bool(st["sheet"]) and st["sheet"]["snap"] == "peek" and st["sheet"]["top"] > 0.7 * st["vh"], json.dumps(st))
                        print(f"   measure {tag}: folded top {st['topBottom']} px = {100 * st['topBottom'] / st['vh']:.1f}% of {st['vh']}; sheet {st['sheet']}")
                        shot("2 after search")
                        # 2. pill reopens
                        pg.tap("#addrpill"); pg.wait_for_timeout(300); st = pg.evaluate(STATE)
                        check(f"{tag}: pill reopens (address card back with play.js)", (noplay or st["addrinfo"] > 0) and not st["fold"] and st["pill"] is None and st["nav"] and st["form"] and st["qFocused"] and st["expanded"] == "true", json.dumps(st))
                        shot("3 reopened")
                        # 3. pick from the list
                        pg.fill("#q", ""); pg.type("#q", "Medf"); pg.wait_for_timeout(300)
                        n = pg.locator("#results button").count()
                        if n:
                            pg.locator("#results button").first.tap(); pg.wait_for_timeout(1000); st = pg.evaluate(STATE)
                            check(f"{tag}: list pick folds", st["fold"] and not st["qFocused"], json.dumps(st))
                        else: check(f"{tag}: list has results for 'Medf'", False)
                        # 4. a plain map tap drops a leaf: on a phone it folds the card (2.10.0, so the map stays in view), on a tablet it does not
                        pg.tap("#addrpill"); pg.wait_for_timeout(200)
                        pg.evaluate("() => document.activeElement && document.activeElement.blur()")
                        cx, cy = int(w * 0.75), int(h * 0.45)          # right of the left column (tablet), above the bottom sheet (phone)
                        pg.touchscreen.tap(cx, cy); pg.wait_for_timeout(500); st = pg.evaluate(STATE)
                        if w < 600:
                            check(f"{tag}: a map tap that drops a leaf folds the card, and the pill says so", st["fold"] and not st["form"] and st["pill"].startswith("Tapped spot") and pg.evaluate("() => !!window.__shed.state.leaf"), json.dumps(st))
                            pg.tap("#addrpill"); pg.wait_for_timeout(300); st = pg.evaluate(STATE)
                            clock = pg.evaluate("() => { const e = document.getElementById('leafclock'); return !!e && /River time/.test(e.innerText) && e.getBoundingClientRect().height > 0; }")
                            check(f"{tag}: the pill brings back the leaf status and river time", not st["fold"] and st["form"] and bool(st["status"]) and clock, json.dumps([st, clock]))
                        else: check(f"{tag}: plain map tap does not fold", not st["fold"] and st["form"], json.dumps(st))
                        # 5. map drag (mouse) folds
                        pg.mouse.move(cx, cy); pg.mouse.down(); pg.mouse.move(cx + 40, cy + 10, steps=5); pg.mouse.up(); pg.wait_for_timeout(300)
                        st = pg.evaluate(STATE); check(f"{tag}: map drag folds", st["fold"], json.dumps(st))
                        # 6. two-finger pinch (CDP touch) folds
                        pg.tap("#addrpill"); pg.wait_for_timeout(200)
                        cdp = ctx.new_cdp_session(pg)
                        def touch(t, pts): cdp.send("Input.dispatchTouchEvent", {"type": t, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})
                        touch("touchStart", [(cx - 30, cy), (cx + 30, cy)])
                        for k in range(1, 6): touch("touchMove", [(cx - 30 - 12 * k, cy), (cx + 30 + 12 * k, cy)])
                        touch("touchEnd", []); pg.wait_for_timeout(300)
                        st = pg.evaluate(STATE); check(f"{tag}: pinch folds", st["fold"], json.dumps(st))
                        # 6b. a leaf message that lands at the moment the fingers lift does not open the card again (2.10.0; forced here, by chance before)
                        pg.tap("#addrpill"); pg.wait_for_timeout(200)
                        pg.evaluate("() => addEventListener('pointerup', () => { document.getElementById('leafstatus').textContent = 'Leaf message at that moment ' + performance.now(); }, { once: true })")
                        touch("touchStart", [(cx - 30, cy), (cx + 30, cy)])
                        for k in range(1, 6): touch("touchMove", [(cx - 30 - 12 * k, cy), (cx + 30 + 12 * k, cy)])
                        touch("touchEnd", []); pg.wait_for_timeout(300)
                        st = pg.evaluate(STATE); check(f"{tag}: pinch stays folded when a leaf message lands as the fingers lift", st["fold"], json.dumps(st))
                        # 6c. the same when one finger stays still in the pinch
                        pg.tap("#addrpill"); pg.wait_for_timeout(200)
                        pg.evaluate("() => document.getElementById('map').addEventListener('pointerup', () => { document.getElementById('leafstatus').textContent = 'Leaf message at that moment ' + performance.now(); }, { once: true })")
                        touch("touchStart", [(cx - 30, cy), (cx + 30, cy)])
                        for k in range(1, 6): touch("touchMove", [(cx - 30, cy), (cx + 30 + 12 * k, cy)])
                        touch("touchEnd", []); pg.wait_for_timeout(300)
                        st = pg.evaluate(STATE); check(f"{tag}: and when one finger stayed still", st["fold"], json.dumps(st))
                        # 7. Use my location (Medford)
                        pg.tap("#addrpill"); pg.wait_for_timeout(200); pg.tap("#locate"); pg.wait_for_timeout(2000)
                        st = pg.evaluate(STATE); check(f"{tag}: Use my location folds", st["fold"] and st["addrinfo"] == 0 and "location" in (st["pill"] or "").lower(), json.dumps(st))
                        # 8. "/" reopens with the cursor in the search box
                        pg.evaluate("() => document.activeElement && document.activeElement.blur()"); pg.keyboard.press("/"); pg.wait_for_timeout(200); st = pg.evaluate(STATE)
                        check(f"{tag}: '/' reopens", not st["fold"] and st["qFocused"], json.dumps(st))
                        pg.evaluate("() => window.__addr.fold()"); pg.wait_for_timeout(100)
                        # 9. a real tap outside the watershed (whole-watershed view, fresh page): the card opens again with the message, no keyboard
                        p3 = ctx.new_page(); e3 = []; p3.on("pageerror", lambda e: e3.append(str(e)))
                        if noplay: p3.route("**/play.js", lambda r: r.abort())
                        p3.goto(url, wait_until="load", timeout=120000); p3.wait_for_function("() => window.__shed && window.__shell && window.__addr", timeout=60000); p3.wait_for_timeout(1500)
                        p3.evaluate("() => window.__addr.fold('Test')"); s3 = p3.evaluate(STATE)
                        xy = p3.evaluate(OUTSIDE, [10, s3["topBottom"] + 20, w - 10, (s3["sheet"]["top"] if s3["sheet"] else h - 80) - 20])
                        if xy:
                            p3.touchscreen.tap(xy[0], xy[1]); p3.wait_for_timeout(500); s3 = p3.evaluate(STATE)
                        check(f"{tag}: real tap outside the watershed reopens the card with its message", bool(xy) and not s3["fold"] and not s3["qFocused"] and bool(s3["status"]) and "another watershed" in s3["status"] and not e3, json.dumps([xy, s3]) + "; ".join(e3)[:200])
                        p3.screenshot(path=os.path.join(a.shots, f"fold {key} {label}{' noplay' if noplay else ''} {w}x{h} 4 outside message.png")) if a.shots else None
                        p3.close()
                        # 10. shared links open folded: #drop= (play.js) and #at= (extras.js)
                        if not noplay and label == "phone":
                            for frag, wait in (("#drop=42.32650,-122.87560", 2500), ("#at=42.32650,-122.87560", 3500)):
                                p2 = ctx.new_page(); e2 = []; p2.on("pageerror", lambda e: e2.append(str(e)))
                                if a.block_shell: p2.route("**/shell.*", lambda r: r.abort())
                                p2.goto(url + frag, wait_until="load", timeout=120000)
                                p2.wait_for_function("() => window.__shed && window.__play && window.__shell && window.__shell.lay", timeout=60000); p2.wait_for_timeout(wait)
                                s2 = p2.evaluate(STATE)
                                check(f"{tag}: shared link {frag[:5]} opens folded", s2["fold"] and bool(s2["pill"]) and s2["sheet"] is not None and not e2, json.dumps(s2) + "; ".join(e2)[:200])
                                p2.close()
                    check(f"{tag}: no page errors", not errs, "; ".join(errs)[:300])
                    ctx.close()
        br.close()
    srv.shutdown()
    print(f"fold test: {len(log) - len(fails)}/{len(log)} pass")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
