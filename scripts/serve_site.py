"""Serve a built site on this computer only: python scripts/serve_site.py [folder] [port]   (default: site, 8123; Ctrl+C stops it)"""
import functools, http.server, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tests"))
from overlay import Overlay
site = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "site"
port = int(sys.argv[2]) if len(sys.argv) > 2 else 8123
print(f"http://127.0.0.1:{port}/  <- {site}", flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Overlay, directory=str(site))).serve_forever()
