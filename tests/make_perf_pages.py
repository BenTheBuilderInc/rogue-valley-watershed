"""Writes instrumented copies of one copy's map pages into <root>/perf/ for the browser timings (step A).
Each copy gets a window.__perf object: load (window load event), firstRender (first THREE.WebGLRenderer.render call,
the first draw of the map) and engineReady (end of the engine script), all in ms from navigation start.
    python -I make_perf_pages.py <root>"""
import pathlib, sys

root = pathlib.Path(sys.argv[1]); out = root / "perf"; out.mkdir(exist_ok=True)
HEAD = '<script>window.__perf={};window.addEventListener("load",()=>{window.__perf.load=performance.now()});</script>'
RENDER = '<script>(function(){const P=THREE.WebGLRenderer.prototype,R=P.render;let n=0;P.render=function(){if(!n++)window.__perf.firstRender=performance.now();return R.apply(this,arguments)};})();</script>'
for p in sorted(root.glob("Watershed *.html")):
    if " guides" in p.name or " methods" in p.name: continue
    h = p.read_text(encoding="utf-8")
    assert h.count("<head>") == 1 and h.count("<script>window.SHEDS_NAV = ") == 1 and h.count("<script>/* Reference add-ons") == 1, p.name
    h = h.replace("<head>", "<head>" + HEAD, 1)
    h = h.replace("<script>window.SHEDS_NAV = ", RENDER + "<script>window.SHEDS_NAV = ", 1)
    h = h.replace("<script>/* Reference add-ons", "<script>window.__perf.engineReady=performance.now();</script><script>/* Reference add-ons", 1)
    # the same test shim as tests/js/load_engine.mjs, so the leaf run and frames can be driven without animation frames
    # (a hidden browser pane gets no requestAnimationFrame), plus a mark when the map texture is first drawn
    hook = "window.__shed = {"; onload = "baseImg.onload = () => { computeFlow(); drawTexture();"
    assert h.count(hook) == 1 and h.count(onload) == 1, p.name
    h = h.replace(hook, hook + " computeFlow, overland, nearestSeg, stepLeaf, placeLabels, frame, stepParticles, buildProfile, crossSec, ", 1)
    h = h.replace(onload, onload + " window.__perf.firstDraw = performance.now();", 1)
    (out / p.name).write_text(h, encoding="utf-8")
    print("wrote", out / p.name)
