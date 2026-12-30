"""Runs every property test in this folder against one copy and writes results_<name>.json beside this file.
    python -I run_all.py                 the project folder this tests folder sits in (src/, build/, data/, pages)
    python -I run_all.py original | improved | archive/1.6 ...   (a folder under the scratch root, which holds src/, build/ and,
                                                                   for the sandbox copies, the pages)
Needs: python with hypothesis in py_deps (pip install --target py_deps hypothesis), node with fast-check in js/node_modules
(npm install fast-check in js/). Env: PROP_EXAMPLES (default 80), WS_SCRATCH (default ws_sandbox_12_1_26 in the temp folder)."""
import json, os, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
SCRATCH = os.environ.get("WS_SCRATCH", os.path.join(tempfile.gettempdir(), "ws_sandbox_12_1_26"))
ROOT = os.path.dirname(HERE)                       # the project folder this tests folder sits in
which = sys.argv[1] if len(sys.argv) > 1 else "."
target = ROOT if which == "." else os.path.join(SCRATCH, which.replace("/", os.sep))
examples = os.environ.get("PROP_EXAMPLES", "80")
runs = [
    ("engine (engine.js, fast-check)", ["node", os.path.join(HERE, "js", "test_engine_props.mjs"), target], os.path.join(HERE, "js")),
    ("range in words (all 8 maps)", ["node", os.path.join(HERE, "js", "test_range.mjs"), target], os.path.join(HERE, "js")),
    ("range shares, inside the range, comparison table (all 8 maps)", ["node", os.path.join(HERE, "js", "test_shares.mjs"), target], os.path.join(HERE, "js")),
    ("card times and the way in words (all 8 maps)", ["node", os.path.join(HERE, "js", "test_card_words.mjs"), target], os.path.join(HERE, "js")),
    ("whole trip, smaller map to Rogue map", ["node", os.path.join(HERE, "js", "test_trip.mjs"), target], os.path.join(HERE, "js")),
    ("play (play.js flythrough and links, fast-check)", ["node", os.path.join(HERE, "js", "test_play.mjs"), target], os.path.join(HERE, "js")),
    ("shell (shell.js views and layouts, fast-check)", ["node", os.path.join(HERE, "js", "test_shell.mjs"), target], os.path.join(HERE, "js")),
    ("build (build_data.py and data, hypothesis)", [sys.executable, "-I", os.path.join(HERE, "test_build_props.py"), target], HERE),
]
out = {"target": which, "suites": []}
for label, cmd, cwd in runs:
    res = os.path.join(tempfile.gettempdir(), "ws_prop_%d_%d.json" % (abs(hash(label)), os.getpid()))
    env = dict(os.environ, PROP_RESULTS=res, PROP_EXAMPLES=examples)
    t = time.time()
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, cwd=cwd)
    d = time.time() - t
    results = []
    if os.path.exists(res):
        results = json.load(open(res)).get("results", [])
        try: os.remove(res)
        except OSError: pass
    out["suites"].append({"suite": label, "seconds": round(d, 1), "exit": r.returncode, "results": results, "tail": (r.stdout + r.stderr)[-1500:] if not results else ""})
    ok = sum(1 for x in results if x["ok"]); print("%-45s %3d/%3d pass  %6.1f s" % (label, ok, len(results), d))
    for x in results:
        if not x["ok"]: print("   FAIL", x["test"], "->", (x.get("detail") or "")[:200])
name = "project" if which == "." else which.replace("/", "_")
json.dump(out, open(os.path.join(HERE, "results_%s.json" % name), "w"), indent=1)
print("wrote", os.path.join(HERE, "results_%s.json" % name))
