"""Browser checks that a failed outside service never reads as an all-clear (2.10.1), on the BUILT SITE, through Edge. Run it alone (GPU).

    python tests/test_services_browser.py --site <built site folder> [--only modes,parts,flood,land,noaa,rivers,late] [--key bear]

Every outside service is answered here with made-up answers; nothing leaves the computer. For each service: an error inside a 200 answer, a page
that isn't data, a 500, a missing field and (late) no answer at all must say the service isn't answering; a valid, empty answer may say none."""
import argparse, functools, json, os, re, socketserver, sys, threading
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from overlay import Overlay
from test_six_fixes_browser import FOLD
H = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*"}
DOWN = "This service isn't answering right now"
F = lambda *a: {"features": [{"attributes": x} for x in a]}
WQHEAD = "OrganizationIdentifier,OrganizationFormalName,ActivityStartDate,MonitoringLocationIdentifier,CharacteristicName,ResultMeasureValue,ResultMeasure/MeasureUnitCode\n"
# title in the report: (address pattern, valid empty answer, what an empty answer says, an answer with a field missing, words that would be an all-clear)
SVC = {
    "Weather alerts here": (r"api\.weather\.gov/alerts/active\?point", {"features": []}, "None right now", {"features": [{"properties": {}}]}, "None right now"),
    "Landslide susceptibility": (r"SLIDO42_DetailedLSSus/MapServer/identify", {"results": []}, None, {"results": [{"layerName": "x", "attributes": {}}]}, None),
    "Wetlands within 150 m": (r"Wetlands/MapServer/0/query", F(), "No mapped wetland", F({"ACRES": 1}), "No mapped wetland"),
    "Land manager": (r"BLM_Natl_SMA_LimitedScale", F(), "names no manager", F({"ADMIN_UNIT_NAME": None}), "Private land"),
    "Water quality (streams within 300 m)": (r"WQ_Assessment_2018_2020/MapServer/3", F(), "No assessed stream", F({"AU_Name": "x"}), "No assessed stream"),
    "FEMA flood zone": (r"NFHL/MapServer/\d+/query", F(), "no digital flood map", F({"ZONE_SUBTY": "x"}), "Not in a mapped|Outside the 100"),
    "Geology": (r"macrostrat\.org/api", {"success": {"data": []}}, "No mapped unit", {"success": {}}, "No mapped unit"),
    "Landslides and debris fans": (r"SLIDO_Inventory/MapServer/11", F(), "Not inside a mapped landslide", F({"AGE": "x"}), "Not inside a mapped"),
    "Soil": (r"[Ss][Dd][Mm][Dd]ata[Aa]ccess", {}, "No soil survey data", {"Table": [[None]]}, "No soil survey"),
    "Water quality samples within about 3 km": (r"waterqualitydata\.us", WQHEAD, "No stream samples", "OrganizationIdentifier\n", "No stream samples"),
    "Drinking water": (r"DrinkingWaterSourceAreas", F(), "Not inside a mapped public", F({"Src_label": "x"}), "Not inside"),
    "Water rights within 400 m": (r"PODs_By_Source_WGS84", F(), "None within 400 m", F({"source": "x"}), "None within"),
    "Groundwater wells within 2 km": (r"Groundwater_Sites_Query", F(), "No wells with measured", F({"site_name": "x"}), "No wells"),
    "Land that drains to this spot": (r"nldi/linked-data", None, None, {"features": [{}]}, None),
}
ERR = {"error": {"code": 400, "message": "Unable to complete operation.", "details": []}, "features": []}          # the empty list beside the error must not count
SPOT = "#at=42.19692,-122.71442"
SECS = "() => Object.fromEntries([...document.querySelectorAll('#spotmore .spotsec')].map((e) => [e.querySelector('h3').textContent, { t: e.textContent, a: [...e.querySelectorAll('a')].map((x) => x.href) }]))"


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--site", required=True); ap.add_argument("--only", default=""); ap.add_argument("--key", default="bear")
    a = ap.parse_args(); only = set(filter(None, a.only.split(","))); want = lambda g: not only or g in only
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Overlay, directory=a.site)); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start(); base = f"http://127.0.0.1:{srv.server_address[1]}/"; fails, n = [], [0]

    def check(name, cond, detail=""):
        n[0] += 1; print((("ok   " if cond else "FAIL ") + name + (f"  [{detail}]" if detail != "" else ""))[:460], flush=True)
        if not cond: fails.append(name)
    send = lambda r, b, status=200: r.fulfill(status=status, headers=H, content_type="application/json" if not isinstance(b, str) else "text/plain", body=b if isinstance(b, str) else json.dumps(b))
    with sync_playwright() as pw:
        br = pw.chromium.launch(channel="msedge", args=[] if os.environ.get("WS_GPU") else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])

        def spot(rules, key=None, wait=4000):
            """rules: [(pattern, function(route))], the last match wins; every other outside address gets a 500."""
            c = br.new_context(viewport={"width": 1280, "height": 860}, reduced_motion="reduce"); pg = c.new_page(); pg.errs = []; pg.on("pageerror", lambda e: pg.errs.append(str(e)))
            pg.route(re.compile(r"^https?://(?!127\.0\.0\.1)"), lambda r: send(r, "down", 500))
            for pat, fn in rules: pg.route(re.compile(pat), fn)
            pg.goto(base + FOLD[key or a.key] + "/" + SPOT, wait_until="load", timeout=120000)
            pg.wait_for_function("() => window.__shed && window.__shed.state.leaf", timeout=60000); pg.wait_for_timeout(wait); return c, pg

        if want("modes"):
            for mode, body in (("an error inside a 200 answer", lambda s: ERR), ("a page that isn't data", lambda s: "<html>Service unavailable</html>"), ("a 500", None), ("a missing field", lambda s: s[3])):
                c, pg = spot([(s[0], (lambda r, *, s=s: send(r, body(s)) if body else send(r, "down", 500))) for s in SVC.values()]); got = pg.evaluate(SECS)
                for t, s in SVC.items():
                    g = got.get(t, {"t": "(no such line)", "a": []}); check(f"{t}, {mode}: says it isn't answering, with a link to the source", DOWN in g["t"] and len(g["a"]) >= 1, g["t"][:120])
                    if s[4]: check(f"{t}, {mode}: no all-clear", not re.search(s[4], g["t"]))
                g = got.get("Land cover", {"t": "", "a": []}); check(f"Land cover, {mode}: says it isn't answering", DOWN in g["t"] and len(g["a"]) >= 1)
                check(f"{mode}: no page errors", not pg.errs, pg.errs[:2]); c.close()
            c, pg = spot([(s[0], (lambda r, *, s=s: send(r, s[1]))) for s in SVC.values() if s[1] is not None]); got = pg.evaluate(SECS)
            for t, s in SVC.items():
                if s[2]: g = got.get(t, {"t": ""}); check(f"{t}, a valid empty answer: '{s[2]}'", s[2] in g["t"] and DOWN not in g["t"], g["t"][:140])
            check("Landslide susceptibility, a valid empty answer: no line", "Landslide susceptibility" not in got); c.close()

        if want("parts"):
            dw = {"PWS_Name": "Test Water", "Src_label": None, "SDWIS_link": None}; wr = {"priority_date": 0, "use_code_description": "IRRIGATION", "source": "X CREEK", "wris_link": "https://example.org/", "pod_display_short": "1", "rate_cfs": 1, "acre_feet": None}
            for t, pat, one, found in (("Drinking water", r"DrinkingWaterSourceAreas/MapServer/", 7, dw), ("Water rights within 400 m", r"PODs_By_Source_WGS84/MapServer/", 0, wr)):
                for hit in (True, False):
                    c, pg = spot([(pat, lambda r: send(r, ERR)), (pat + f"{one}/", lambda r, *, hit=hit: send(r, F(found) if hit else F()))]); g = pg.evaluate(SECS).get(t, {"t": ""})["t"]
                    check(f"{t}, one part answers {'with a find' if hit else 'empty'} and the rest fail: " + ("shown, and says it may be missing some" if hit else "no all-clear"),
                          ("may be missing some" in g and ("Test Water" in g or "irrigation" in g)) if hit else DOWN in g, g[:160]); c.close()

        if want("flood"):
            z = lambda zone, sf, sub=None: F({"FLD_ZONE": zone, "ZONE_SUBTY": sub, "SFHA_TF": sf, "STATIC_BFE": -9999, "DFIRM_ID": "41029C"})
            for name, a28, a0, need, never in (("zone X", z("X", "F"), ERR, "Outside the 100-year floodplain", DOWN), ("zone AE", z("AE", "T"), ERR, "In the 1% annual chance", "Outside"),
                    ("no zone, FEMA has no map", F(), F(), "FEMA has no digital flood map for this spot, so its flood zone is unknown here", "Outside"),
                    ("no zone, FEMA has a map", F(), F({"STUDY_ID": "41029C"}), "it gives no zone for this spot", "no digital"),
                    ("no zone, FEMA's list fails", F(), ERR, "could not be checked", "no digital|Outside"), ("a zone with an empty code", z("", "F"), F(), DOWN, "Outside"), ("zone X with an unreadable flood flag", z("X", "?"), F(), DOWN, "Outside")):
                c, pg = spot([(r"NFHL/MapServer/28/query", lambda r, *, b=a28: send(r, b)), (r"NFHL/MapServer/0/query", lambda r, *, b=a0: send(r, b))]); g = pg.evaluate(SECS).get("FEMA flood zone", {"t": ""})["t"]
                check(f"FEMA, {name}: '{need[:50]}'", need in g and not re.search(never, g) and "or no FEMA map" not in g, g[:200]); c.close()

        if want("land"):
            for code, need in (("PVT", "Private land"), ("BLM", "BLM."), ("UND", "names no manager"), (None, DOWN)):
                c, pg = spot([(r"BLM_Natl_SMA_LimitedScale", lambda r, *, k=code: send(r, F({"ADMIN_AGENCY_CODE": k, "ADMIN_UNIT_NAME": None, "ADMIN_UNIT_TYPE": None})))]); g = pg.evaluate(SECS).get("Land manager", {"t": ""})["t"]
                check(f"Land manager, code {code}: '{need}'", need in g and (code == "PVT" or "Private" not in g), g[:140]); c.close()

        if want("noaa"):
            comid = (r"linked-data/comid/position", lambda r: send(r, {"features": [{"properties": {"comid": 123}}]}))
            now = "new Date().toISOString()"
            def nwm(flow):
                from datetime import datetime, timezone
                t = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:00:00Z")
                return lambda r: send(r, {"analysisAssimilation": {"series": {"data": [{"validTime": t, "flow": flow}]}}} if "analysis" in r.request.url else {})
            c, pg = spot([comid, (r"nwps/v1/reaches/", nwm(1))]); q = pg.evaluate("() => window.__shed.state.Q[window.__shed.state.seg ?? window.__shed.state.leaf.start]"); c.close()
            NW = "() => { const e = document.querySelector('#card .nwm'); return e ? e.textContent : '(none)'; }"
            for name, f, shown in (("the same", q, True), ("3 times", 3 * q, True), ("far more, another stream", 20 * q + 50, False), ("far less", 0, q < 4)):
                c, pg = spot([comid, (r"nwps/v1/reaches/", nwm(f))]); g = pg.evaluate(NW)
                check(f"NOAA's flow against this page's {q:.1f} cfs, {name} ({f:.1f}): the line is {'shown' if shown else 'left out'}", ("NOAA's model has" in g) == shown and "Asking" not in g, g[:140]); c.close()
            c, pg = spot([comid, (r"nwps/v1/reaches/", lambda r: send(r, ERR))]); g = pg.evaluate(NW); check("NOAA model fails: says it isn't answering", "isn't answering" in g, g[:120]); c.close()

        if want("rivers"):
            for name, b in (("an error inside a 200 answer", ERR), ("a page that isn't data", "<html></html>")):
                c, pg = spot([(r"api\.waterdata\.usgs\.gov|wcc\.sc\.egov|alerts/active\?area", lambda r, *, b=b: send(r, b))]); T = lambda i: pg.evaluate("(i) => document.getElementById(i).textContent", i)
                g, k, w, f = T("gaugelist"), T("condlist"), T("alerts"), T("forecasts")
                check(f"river gauges, {name}: USGS isn't answering, not 'No reading'", "USGS isn't answering right now" in g and "No reading in the last" not in g, g[:120])
                check(f"snow and reservoirs, {name}: NRCS isn't answering, not 'no reading'", "NRCS isn't answering right now" in k and "no reading" not in k.lower() and "No storage reading" not in k, k[:140])
                check(f"weather alerts for the area, {name}: no all-clear", "isn't answering" in w and "No flood" not in w, w[:120]); check(f"water supply forecasts, {name}: isn't answering", "isn't answering" in f and "None yet" not in f, f[:120])
                check(f"{name}: no page errors", not pg.errs, pg.errs[:2]); c.close()
            c, pg = spot([(r"api\.waterdata\.usgs\.gov|alerts/active\?area", lambda r: send(r, {"features": []})), (r"wcc\.sc\.egov", lambda r: send(r, []))]); T = lambda i: pg.evaluate("(i) => document.getElementById(i).textContent", i)
            check("river gauges, a valid empty answer: 'No reading in the last 3 days'", "No reading in the last 3 days" in T("gaugelist")); check("weather alerts for the area, a valid empty answer: 'No flood'", "No flood" in T("alerts")); c.close()

        if want("late"):
            c, pg = spot([(s[0], lambda r: None) for s in SVC.values()], wait=33000); got = pg.evaluate(SECS)          # never answered
            for t, s in SVC.items(): g = got.get(t, {"t": "(no such line)"})["t"]; check(f"{t}, no answer at all: says so after the wait", DOWN in g, g[:120])
            c.close()
        br.close()
    print(f"{n[0] - len(fails)}/{n[0]} passed" + (f"; FAILED: {fails}" if fails else "")); sys.exit(1 if fails else 0)


if __name__ == "__main__": main()
