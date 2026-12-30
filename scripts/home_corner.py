"""home-wide.webp: the corner past the west edge of the map (open ocean, nothing drawn there) was black. This carries the map's own flat
ocean color on into it, row by row. Nothing on the map itself changes.   python scripts/home_corner.py <in.webp> <out.webp>"""
import sys
import numpy as np
from PIL import Image
a = np.asarray(Image.open(sys.argv[1]).convert("RGB")).astype(float); h, w, _ = a.shape
edge = []
for y in range(h):          # first pixel of the row that belongs to the map
    m = np.where(a[y, :340, 1] > a[y, :340, 2] + 8)[0]; edge.append(int(m[0]) if len(m) else 0)
last = max(y for y in range(h) if edge[y] > 2); ys = np.arange(last + 1); p = np.polyfit(ys, [edge[y] for y in ys], 1)
col = np.array([a[y, int(max(np.polyval(p, y), 0)) + 8:int(max(np.polyval(p, y), 0)) + 28].mean(0) for y in ys])
k = np.ones(61) / 61; col = np.stack([np.convolve(np.pad(col[:, c], 30, mode="edge"), k, mode="valid") for c in range(3)], 1)
for y in ys:
    x = int(max(np.polyval(p, y), 0)) + 5; a[y, :x] = col[y]
    for q in range(12): a[y, x + q] = col[y] * (1 - q / 12) + a[y, x + q] * q / 12
Image.fromarray(a.round().astype("uint8")).save(sys.argv[2], quality=80, method=6)
