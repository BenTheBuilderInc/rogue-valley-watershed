"""A quiet static file handler that serves one folder and, for buildings/ files it does not hold, this project's buildings/ (read only;
WS_RELEASED names another folder). Used by the browser suites and scripts/serve_site.py."""
import http.server, os, re, urllib.parse
HERE = os.path.dirname(os.path.abspath(__file__))
RELEASED = os.environ.get("WS_RELEASED") or os.path.dirname(HERE)


class Overlay(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

    def translate_path(self, path):
        p = super().translate_path(path)
        if not os.path.exists(p):
            m = re.search(r"/buildings/([a-z]+)/([\w-]+\.json)$", urllib.parse.urlsplit(path).path)
            if m: return os.path.join(RELEASED, "buildings", m[1], m[2])
        return p
