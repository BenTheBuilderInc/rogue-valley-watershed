"""v2.7.0 address fold (src/template.html): headless Chromium test of the built pages, outside run_all.py
(the node suites load the src JS in a vm, never the template, so they cannot drive it).

    py -3.11 test_fold_browser.py [page keys: rogue,bear] [--shots <folder>] [--block-shell]

v2.8 (12 7 26): runs with the layout shells (shell.js, shell.css) as served; --block-shell runs it with them blocked
(the 2.7.0 layout). The shells keep the fold: the bottom dock is not part of the top card.

Serves the project folder on a local http port (so play.js and buildings load), then at 390x844 (phone, touch) and
768x1024 (tablet, touch): search + Drop leaf folds the card to a pill (input blurred, chips and form hidden); tap the pill
reopens it (chips visible, input focused); a search-list pick folds; a map drag folds; a two-finger pinch folds; Use my
location (Medford) folds; a leaf message ("drains to another watershed") stays visible while folded; with play.js blocked
the fold still works. Fails if window.__shed is missing (WebGL not running), or on any page error.
Not a real phone: touch is emulated by Chromium."""
import argparse, functools, http.server, json, os, socketserver, sys, threading, urllib.parse
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGES = {"rogue": "Watershed Rogue River 11 29 26.html", "bear": "Watershed Bear Creek 11 29 26.html"}
SIZES = [("phone", 390, 844), ("tablet", 768, 1024)]
MEDFORD = {"latitude": 42.3265, "longitude": -122.8756}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def serve():
    h = functools.partial(Quiet, directory=ROOT)
    s = socketserver.ThreadingTCPServer(("127.0.0.1", 0), h); s.daemon_threads = True
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


STATE = """() => { const h = document.querySelector('header.top'), p = document.getElementById('pill'), q = document.getElementById('q');
  const vis = (e) => !!e && e.getBoundingClientRect().height > 0;
  const r = h.getBoundingClientRect(); const top = [...h.children].filter((c) => c.id !== 'cardwrap' && vis(c)).reduce((m, c) => Math.max(m, c.getBoundingClientRect().bottom), 0);
  const ac = document.getElementById('addrcard');
  return { fold: h.classList.contains('fold'), pill: vis(p) ? p.textContent.trim() : null, expanded: p.getAttribute('aria-expanded'),
    qFocused: document.activeElement === q, nav: vis(document.getElementById('nav')), form: vis(document.getElementById('searchform')),
    status: vis(document.getElementById('leafstatus')) ? document.getElementById('leafstatus').textContent : null,
    topBottom: Math.round(top), addrcard: vis(ac) ? Math.round(ac.getBoundingClientRect().height) : 0, vh: innerHeight }; }"""


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("keys", nargs="?", default="rogue,bear"); ap.add_argument("--shots", default=""); ap.add_argument("--block-shell", action="store_true")
    a = ap.parse_args()
    srv = serve(); base = f"http://127.0.0.1:{srv.server_address[1]}/"
    fails, log = [], []
    def check(name, cond, detail=""):
        log.append(("ok  " if cond else "FAIL") + f" {name} {detail}"); print(log[-1])
        if not cond: fails.append(name)
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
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
                    st = pg.evaluate(STATE); check(f"{tag}: starts open", not st["fold"] and st["nav"] and st["form"], json.dumps(st))
                    shot = lambda n: a.shots and pg.screenshot(path=os.path.join(a.shots, f"fold {key} {label}{' noplay' if noplay else ''} {w}x{h} {n}.png"))
                    shot("1 open")
                    # 1. search + Drop leaf
                    addr = pg.evaluate("() => { const r = window.__shed.search('20 E Main St'); return r.length ? '20 E Main St' : 'Medford'; }")
                    pg.tap("#q"); pg.fill("#q", addr); pg.keyboard.press("Enter"); pg.wait_for_timeout(1200)
                    st = pg.evaluate(STATE)
                    check(f"{tag}: search folds", st["fold"] and not st["qFocused"] and not st["nav"] and not st["form"] and bool(st["pill"]) and st["addrcard"] == 0 and st["topBottom"] < 0.25 * st["vh"], json.dumps(st))
                    shot("2 after search")
                    # 2. pill reopens
                    pg.tap("#pill"); pg.wait_for_timeout(300); st = pg.evaluate(STATE)
                    check(f"{tag}: pill reopens (address card back with play.js)", (noplay or st["addrcard"] > 0) and not st["fold"] and st["nav"] and st["form"] and st["qFocused"] and st["expanded"] == "true", json.dumps(st))
                    shot("3 reopened")
                    # 3. pick from the list
                    pg.fill("#q", ""); pg.type("#q", "Medf"); pg.wait_for_timeout(300)
                    n = pg.locator("#results button").count()
                    if n:
                        pg.locator("#results button").first.tap(); pg.wait_for_timeout(1000); st = pg.evaluate(STATE)
                        check(f"{tag}: list pick folds", st["fold"] and not st["qFocused"], json.dumps(st))
                    else: check(f"{tag}: list has results for 'Medf'", False)
                    # 4. map drag (mouse) folds
                    pg.tap("#pill"); pg.wait_for_timeout(200)
                    cx, cy = int(w * 0.75), int(h * 0.55)          # right of the left column (tablet), above the bottom sheet (phone)
                    pg.mouse.move(cx, cy); pg.mouse.down(); pg.mouse.move(cx + 40, cy + 10, steps=5); pg.mouse.up(); pg.wait_for_timeout(300)
                    st = pg.evaluate(STATE); check(f"{tag}: map drag folds", st["fold"], json.dumps(st))
                    # 5. two-finger pinch (CDP touch) folds
                    pg.tap("#pill"); pg.wait_for_timeout(200)
                    cdp = ctx.new_cdp_session(pg)
                    def touch(t, pts): cdp.send("Input.dispatchTouchEvent", {"type": t, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})
                    touch("touchStart", [(cx - 30, cy), (cx + 30, cy)])
                    for k in range(1, 6): touch("touchMove", [(cx - 30 - 12 * k, cy), (cx + 30 + 12 * k, cy)])
                    touch("touchEnd", []); pg.wait_for_timeout(300)
                    st = pg.evaluate(STATE); check(f"{tag}: pinch folds", st["fold"], json.dumps(st))
                    # 6. Use my location (Medford)
                    pg.tap("#pill"); pg.wait_for_timeout(200); pg.tap("#locate"); pg.wait_for_timeout(2000)
                    st = pg.evaluate(STATE); check(f"{tag}: Use my location folds", st["fold"] and st["addrcard"] == 0 and "location" in (st["pill"] or "").lower(), json.dumps(st))
                    # 7. a leaf message stays visible while folded
                    pg.evaluate("() => { const S = window.__shed; for (let u = .01; u < 1; u += .02) for (const v of [.01, .99]) if (!S.insideBoundary(u, v)) { S.dropLeaf(u, v); return; } }")
                    pg.wait_for_timeout(200); st = pg.evaluate(STATE)
                    check(f"{tag}: message visible when folded", st["fold"] and bool(st["status"]) and "another watershed" in st["status"], json.dumps(st))
                    shot("4 folded message")
                    check(f"{tag}: no page errors", not errs, "; ".join(errs)[:300])
                    ctx.close()
        br.close()
    srv.shutdown()
    print(f"fold test: {len(log) - len(fails)}/{len(log)} pass")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
