"""Compares one scratch copy's build data and pages with another's, byte for byte:  python -I compare_outputs.py <A> <B>"""
import pathlib, sys
A, B = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
for p in sorted(A.glob("build/*.json")) + sorted(A.glob("Watershed *.html")):
    q = B / p.relative_to(A); a = p.read_bytes(); b = q.read_bytes() if q.exists() else b""
    print(f"{p.name:45s} {len(a):>9,d} B  {'identical' if a == b else 'DIFFERENT (%+d B)' % (len(a) - len(b))}")
