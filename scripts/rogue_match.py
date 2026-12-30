"""2.10.0: for each stream reach on a smaller map, the same reach on the Rogue River map, or -1 where that map does not draw it
(Ashland and Wagner Creek use finer USGS lines). "See the whole trip" uses it to put the leaf on the same stream there.
Two reaches are the same when their lines lie together, their names agree and they drain about the same area; the matches down
any one path must also run downstream on the Rogue map. Made from the two maps' own data; build_pages.py writes it as "rr"."""
import math
from collections import Counter

CELL = 0.25          # km


def _lines(d):
    s, b, xy = d["segs"], d["bbox"], d["xy"]; kx = 111.32 * math.cos(math.radians(42.4)); ky = 110.95
    return [[((b[0] + xy[2 * j] / 65535 * (b[2] - b[0])) * kx, (b[3] - xy[2 * j + 1] / 65535 * (b[3] - b[1])) * ky) for j in range(s["off"][i], s["off"][i + 1])] for i in range(s["nIn"])]


def _every(p, step=0.05):
    out = [p[0]]
    for a, b in zip(p, p[1:]):
        n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / step)); out += [(a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n) for t in range(1, n + 1)]
    return out


def index(rogue):
    grid = {}
    for i, p in enumerate(_lines(rogue)):
        for x, y in _every(p): grid.setdefault((int(x // CELL), int(y // CELL)), []).append((x, y, i))
    return grid


def _near(grid, q):
    cx, cy = int(q[0] // CELL), int(q[1] // CELL); best = (9, -1)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for x, y, i in grid.get((cx + a, cy + b), ()):
                d = math.hypot(x - q[0], y - q[1])
                if d < best[0]: best = (d, i)
    return best


def match(d, rogue, grid):
    s, rs = d["segs"], rogue["segs"]; lines = _lines(d); n_in = len(lines); m = [-1] * n_in
    for i, p in enumerate(lines):
        h = [_near(grid, q) for q in _every(p)]; far = sorted(x[0] for x in h)[int(.9 * (len(h) - 1))]
        if far >= .15: continue
        for r, n in Counter(x[1] for x in h if x[1] >= 0).most_common(3):
            q = (s["da"][i] or .01) / (rs["da"][r] or .01)
            if n >= .5 * len(h) and d["names"][s["n"][i]] == rogue["names"][rs["n"][r]] and .6 < q < 1.7: m[i] = r; break
    down = {}
    def below(r):
        if r not in down:
            x, out = r, set()
            while x >= 0: out.add(x); x = rs["dn"][x]
            down[r] = out
        return down[r]
    while True:          # a match whose next match is not downstream of it on the Rogue map is a side channel: leave it out
        bad = []
        for i in range(n_in):
            if m[i] < 0: continue
            j = s["dn"][i]
            while 0 <= j < n_in and m[j] < 0: j = s["dn"][j]
            if 0 <= j < n_in and m[j] not in below(m[i]): bad.append(i)
        if not bad: return m
        for i in bad: m[i] = -1
