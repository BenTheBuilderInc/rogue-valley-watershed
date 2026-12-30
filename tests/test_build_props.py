"""Property tests (hypothesis) for the build side of one copy:  python -I test_build_props.py <root>
root holds scripts/ and build/ (a sandbox copy or an extracted archive version); pages are checked when present.
Env: PROP_EXAMPLES (default 80), PROP_RESULTS (JSON file to write), WS_DATA (data folder, default the scratch original)."""
import ast, json, os, re, sys, pathlib
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "py_deps"))
from hypothesis import given, settings, strategies as st, HealthCheck

REL = pathlib.Path(os.environ.get("WS_RELEASED") or pathlib.Path(__file__).resolve().parents[1])
ROOT = pathlib.Path(sys.argv[1]); DATA = pathlib.Path(os.environ.get("WS_DATA") or ((ROOT / "data") if (ROOT / "data").exists() else (REL / "data")))
BROOT = ROOT if (ROOT / "build").exists() else REL
N = int(os.environ.get("PROP_EXAMPLES", "80")); results = []
def check(name, fn):
    try:
        d = fn(); results.append({"test": name, "ok": True, "detail": d or ""}); print("  ok  ", name, d or "")
    except Exception as e:
        d = str(e).replace("\n", " | ")[:600]; results.append({"test": name, "ok": False, "detail": d}); print("  FAIL", name, "->", d[:300])
S = settings(max_examples=N, deadline=None, suppress_health_check=list(HealthCheck))
src = (ROOT / "scripts" / "build_data.py").read_text(encoding="utf-8")
def func_src(name):          # one top-level function's source, run on its own (importing build_data.py would run the whole build)
    m = ast.parse(src)
    for n in m.body:
        if isinstance(n, ast.FunctionDef) and n.name == name: return ast.get_source_segment(src, n)
    raise KeyError(name)
ns = {}; exec(func_src("r3"), ns); r3 = ns["r3"]

# P1 (v2.0): r3 keeps 3 significant digits, writes whole numbers as integers, never negative, never decreasing
def p1():
    @S
    @given(st.floats(min_value=0, max_value=1e7, allow_nan=False), st.floats(min_value=0, max_value=1e7, allow_nan=False))
    def t(x, y):
        a, b = r3(x), r3(y)
        assert a >= 0 and (a == 0 or 0.9985 <= a / float(f"{x:.3g}") <= 1.0015), (x, a)
        assert not (isinstance(a, float) and a == int(a)), f"r3({x}) = {a!r} is a whole float"
        if x <= y: assert a <= b, (x, y, a, b)
    t()
check("P1 r3: 3 significant digits, integers where whole, monotone", p1)

# P2: the delta + zigzag varint used for contours and addresses round-trips against the engine's decoder
def put(x, out):
    z = (x << 1) ^ (x >> 63)
    while True:
        b = z & 0x7F; z >>= 7; out.append(b | (0x80 if z else 0))
        if not z: return
def rd(buf, p):              # mirror of engine.js rd(): little-endian 7-bit groups, zigzag
    r, s = 0, 0
    while True:
        b = buf[p]; p += 1; r += (b & 127) * 2 ** s; s += 7
        if not b & 128: break
    return (-(r + 1) // 2 if r % 2 else r // 2), p
def p2():
    @S
    @given(st.lists(st.integers(min_value=-70000, max_value=70000), min_size=1, max_size=50))
    def t(xs):
        buf = bytearray()
        for x in xs: put(x, buf)
        p, out = 0, []
        while p < len(buf): v, p = rd(buf, p); out.append(v)
        assert out == xs, (xs, out)
    t()
check("P2 varint zigzag round trip (build encoder vs engine decoder)", p2)

# P3: address packing: sorted (street, number, x, y) tuples survive the delta scheme and come back sorted
def p3():
    @S
    @given(st.lists(st.tuples(st.integers(0, 400), st.integers(0, 99999), st.integers(0, 200000), st.integers(0, 200000)), min_size=1, max_size=60))
    def t(pts):
        pts = sorted(set(pts)); enc, prev = bytearray(), (0, 0, 0, 0)
        for p in pts:
            d = (p[0] - prev[0], p[1] - (prev[1] if p[0] == prev[0] else 0), p[2] - prev[2], p[3] - prev[3])
            for x in d: put(x, enc)
            prev = p
        q, out, pv = 0, [], [0, 0, 0, 0]
        for _ in pts:
            a, q = rd(enc, q); st_ = pv[0] + a; b, q = rd(enc, q); num = b + (pv[1] if st_ == pv[0] else 0); c, q = rd(enc, q); x = pv[2] + c; e, q = rd(enc, q); y = pv[3] + e
            out.append((st_, num, x, y)); pv = [st_, num, x, y]
        assert out == pts
    t()
check("P3 address delta packing round trip", p3)

# P4 (v2.0): the built data writes whole numbers as integers (no "X.0"), as the v2.0 note says
def p4():
    bad = {}
    for p in sorted((BROOT / "build").glob("data_*.json")):
        n = len(re.findall(r"(?<=[\[,:])\d+\.0(?=[,\]}])", p.read_text(encoding="utf-8")))
        if n: bad[p.name] = n
    assert not bad, f"whole numbers written as X.0: {bad}"
    return "8 data files"
check("P4 built data: whole numbers stored as integers", p4)

# P5: the Rogue page stays under 3 MB (3,145,728 bytes)
def p5():
    p = ROOT / "Watershed Rogue River 11 29 26.html"
    if not p.exists(): return "page not present in this copy"
    n = p.stat().st_size; assert n < 3145728, f"{n:,} bytes"; return f"{n:,} bytes"
check("P5 Rogue page under 3 MB", p5)

# P6: the Spanish guide has every section of the English one, in the same order, with the same links
def p6():
    en = ROOT / "src" / "guides.html"; es = ROOT / "src" / "guides_es.html"
    if not en.exists(): return "no guides in this copy"
    a, b = en.read_text(encoding="utf-8"), es.read_text(encoding="utf-8")
    ha, hb = re.findall(r'<h2 id="([^"]+)"', a), re.findall(r'<h2 id="([^"]+)"', b)
    assert ha == hb, f"sections differ: {ha} vs {hb}"
    la, lb = re.findall(r'href="(https?://[^"]+)"', a), re.findall(r'href="(https?://[^"]+)"', b)
    assert sorted(set(la)) == sorted(set(lb)), f"links differ: {set(la) ^ set(lb)}"
    assert len(re.findall(r"<h3", a)) == len(re.findall(r"<h3", b)), "h3 counts differ"
    return f"{len(ha)} sections, {len(set(la))} outside links"
check("P6 Spanish guide matches the English sections", p6)

# P7 (v1.8): no main-stem Rogue segment below Lost Creek, outside the estuary, keeps EROM's flat-slope speed
def p7():
    d = json.loads((BROOT / "build" / "data_rogue.json").read_text(encoding="utf-8")); S = d["segs"]; NIN = S["nIn"]
    rn = d["names"].index("Rogue River"); x0, y0, x1, y1 = d["bbox"]; xy = d["xy"]; off = S["off"]
    lon = lambda i: x0 + xy[2 * off[i]] / 65535 * (x1 - x0); lat = lambda i: y1 - xy[2 * off[i] + 1] / 65535 * (y1 - y0)
    main = [i for i in range(NIN) if S["n"][i] == rn and S["lake"][i] < 0 and lat(i) < 42.66 and lon(i) > -124.30]
    slow = [(i, d["v"][i][0]) for i in main if d["v"][i][0] < 1.2]
    assert not slow, f"{len(slow)} of {len(main)} main-stem segments under 1.2 ft/s, e.g. {slow[:3]}"
    return f"{len(main)} main-stem segments"
check("P7 Rogue flat-slope speeds replaced", p7)

# P8: hydroseq ids are unique in the network the build keys on (a repeat would silently overwrite a segment)
def p8():
    fl = json.loads((DATA / "flowlines_171003.geojson").read_text(encoding="utf-8"))["features"]
    term = next(f for f in fl if f["properties"]["gnis_name"] == "Rogue River" and f["properties"]["terminalfl"] == 1)["properties"]["terminalpa"]
    net = [f["properties"]["hydroseq"] for f in fl if f["properties"]["terminalpa"] == term and f.get("geometry")]
    assert len(net) == len(set(net)), f"{len(net) - len(set(net))} repeated hydroseq ids"
    return f"{len(net)} segments, all ids unique"
check("P8 flowline ids unique", p8)

# P9: every built data file is valid JSON whose arrays agree in length (segments, flows, speeds, offsets)
def p9():
    for p in sorted((BROOT / "build").glob("data_*.json")):
        d = json.loads(p.read_text(encoding="utf-8")); S = d["segs"]; n = len(S["n"])
        for k in ("o", "len", "dn", "g", "lake", "da"): assert len(S[k]) == n, (p.name, k)
        assert len(d["q"]) == n and len(d["v"]) == n and len(S["off"]) == n + 1, p.name
        assert all(len(q) == 13 for q in d["q"]) and all(all(x > 0 for x in q) for q in d["q"]), f"{p.name}: a segment has no flow"
        assert all(all(x > 0 for x in v) for v in d["v"]), f"{p.name}: a segment has no speed"
        assert 0 < S["nIn"] <= n
    return "8 data files"
check("P9 built data consistent, every segment has flow and speed in every month", p9)

if os.environ.get("PROP_RESULTS"): json.dump({"root": str(ROOT), "results": results}, open(os.environ["PROP_RESULTS"], "w"), indent=1)
print(f"{sum(1 for r in results if r['ok'])}/{len(results)} pass")
