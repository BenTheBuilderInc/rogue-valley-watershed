"""Bundle one version of the watershed pages for archiving (for example a Zenodo deposit, which gives a DOI).
The zip holds the pages, methods and guides pages, README, CITATION.cff, src, scripts, the processed build data and
small reference files from data/ (conditions, floods, climate, validation, NOAA ids, flow normals and flow check). Large raw downloads are left out;
the fetch scripts re-create them. Nothing is uploaded: the zip is written to archive/ in this folder.
python make_archive.py"""
import zipfile, datetime, json, hashlib
from common import ROOT, DATA, SHEDS

VERSION = "2.10.0"
SMALL = ["conditions.json", "floods.json", "climate.json", "validation.json", "calibration.json", "timing.json", "nwps.json",
         "feed_status.json", "boating.json", "normals.json", "flow_test.json", "owrd_gauges.json", "streamstats_check.json", "peaks_historic.json", "accuracy_log.csv"] + [f"rights_{k}.json" for k in SHEDS] + [f"ref_{n}.json" for n in ("norwest", "streamcat", "gauge_stats", "intakes", "glossary")]

if __name__ == "__main__":
    d = datetime.date.today(); stamp = f"{d.month} {d.day} {str(d.year)[2:]}"
    out = ROOT / "archive"; out.mkdir(exist_ok=True)
    zp = out / f"Watershed archive v{VERSION} {stamp}.zip"
    files = sorted(ROOT.glob("Watershed *.html")) + [ROOT / "README Watershed Animation 11 29 26.md", ROOT / "CHANGELOG Watershed.md", ROOT / "CITATION.cff"]
    files += sorted((ROOT / "src").glob("*")) + sorted((ROOT / "scripts").glob("*.py")) + sorted((ROOT / "scripts").glob("*.ps1"))
    files += sorted((ROOT / "build").glob("data_*.json")) + [DATA / f for f in SMALL if (DATA / f).exists()]
    # v2.7: the side files the pages load next to them: play.js (flythrough, Explore, buildings) and the building tiles
    files += [ROOT / "play.js"] + sorted((ROOT / "buildings").glob("*/*.json"))
    files += [ROOT / "shell.js", ROOT / "shell.css"]      # v2.8: layouts and views (Standard, Science, Play)
    files += [ROOT / f for f in ("home.json", "home-wide.webp", "home-phone.webp")]      # v2.10: start page
    manifest = []
    with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED) as z:
        for f in files:
            if not f.exists() or f.is_dir(): continue
            arc = str(f.relative_to(ROOT)).replace("\\", "/"); z.write(f, arc)
            manifest.append({"file": arc, "bytes": f.stat().st_size, "sha256": hashlib.sha256(f.read_bytes()).hexdigest()})
        z.writestr("MANIFEST.json", json.dumps({"version": VERSION, "made": d.isoformat(), "files": manifest}, indent=1))
    print(f"wrote {zp.name}: {len(manifest)} files, {zp.stat().st_size / 1e6:.1f} MB")
