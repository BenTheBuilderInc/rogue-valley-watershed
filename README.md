# Rogue Valley watershed leaf simulator

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.24811286.svg)](https://doi.org/10.5281/zenodo.24811286)

Interactive 3D pages for eight watersheds of the Rogue River basin in southern Oregon: Rogue River, Bear Creek, Ashland Creek, Wagner Creek, Applegate River, Illinois River, Little Butte Creek and Evans Creek. Drop a leaf on the map or search a place. The leaf runs downhill to the nearest mapped stream, then floats to the Rogue and the Pacific. The stream card shows flow, speed, today against normal, travel times with a range, fish, modeled August water temperature and the next drinking-water intake downstream. Every number names its source and date.

Version 2.10.1, December 31, 2026. [How to cite](#how-to-cite) · [Methods](Watershed%20methods%2011%2030%2026.html) · [Changelog](CHANGELOG.md)

## Open the pages

**Online:** https://watershed.benthebuilderinc.com/ (built from this repository by `.github/workflows/pages.yml` and `.github/scripts/build_site.py` on every push to main; each page has its own address, for example `/rogue-river/` or `/guides/es/`).

Each page is one self-contained HTML file. Download the repository (or the Zenodo archive) and open any `Watershed <name>.html` in a current browser with WebGL. The terrain and streams work offline; live gauges, forecasts and reference layers need an internet connection. "Use my location" needs the page to be served over https.

| Page | Area | Outlet |
|---|---|---|
| Watershed Rogue River 11 29 26.html | 5,164 sq mi | Pacific at Gold Beach |
| Watershed Illinois River 11 30 26.html | 990 sq mi | Rogue River |
| Watershed Applegate River 11 30 26.html | 770 sq mi | Rogue River |
| Watershed Little Butte Creek 11 30 26.html | 373 sq mi | Rogue River |
| Watershed Bear Creek 11 29 26.html | 361 sq mi | Rogue River |
| Watershed Evans Creek 11 30 26.html | 224 sq mi | Rogue River |
| Watershed Ashland Creek 11 29 26.html | 25 sq mi | Bear Creek |
| Watershed Wagner Creek 11 29 26.html | 23 sq mi | Bear Creek |

Also: `Watershed reference 12 1 26.html` (all 4,001 basin stream reaches with NorWeST temperature and EPA StreamCat figures, gauge statistics, intakes, glossary), `Watershed methods 11 30 26.html` (model, data dictionary, checks, limits, references), and plain-language guides in English and Spanish.

**Flythrough, Explore and buildings (2.7):** `play.js` and `buildings/<key>/` sit next to the pages and load when a page is served from a web address (the site above, or a local web server). They add the leaf flythrough, the Explore panel and 3D buildings in towns (footprints: USA Structures, FEMA and ORNL, CC BY 4.0; heights estimated). A page opened from disk works without them.

**Layouts, views and games (2.8):** `shell.js` and `shell.css` sit next to the pages too. They lay the page out for phones (full map, bottom sheet), tablets (side panel that folds away) and desktops (fixed side panel, detail panel, hover readouts, keyboard shortcuts), and add three views: Standard, Science (units, gauge numbers, formula and source per number, accuracy log, CSV downloads) and Play (flythrough, Explore and games). A page opened without them works as 2.7.

**Address search** uses the statewide Oregon Address Points (one point per building in Jackson, Josephine, Curry, Douglas and Klamath counties), and the US Census geocoder in California.

## How it works, in short

- **Network:** USGS NHDPlus V2 flowlines draining to the Rogue mouth (4,001 reaches); NHDPlus HR for Ashland and Wagner creeks.
- **Speed and flow:** NHDPlus EROM monthly mean flow and velocity, scaled by live USGS gauges and re-based on 1991-2020 USGS records; small streams corrected with USGS and Oregon Water Resources Department gauge records.
- **Checks:** model speeds compared with 3,377 USGS field measurements; speeds above normal flow calibrated to 350 storm peaks between gauges. Details, error ranges and known limits are on the methods page.

## Repository layout

| Path | What it holds |
|---|---|
| `Watershed *.html` | The built pages |
| `src/` | Page engine (`engine.js`), live layers and tools (`extras.js`), page templates |
| `scripts/` | Fetch, build, model-check and archive scripts (Python 3.11; `rebuild_all.ps1` runs them on Windows) |
| `play.js` | Flythrough, Explore panel, buildings and games: side file loaded by each page (source `src/play.js`) |
| `shell.js`, `shell.css` | Layouts (phone, tablet, desktop) and views (Standard, Science, Play): side files loaded by each page (sources in `src/`) |
| `buildings/` | Building tiles per page (`buildings/<key>/index.json` and 1 km tiles), loaded on demand |
| `build/` | Processed data for each watershed (`data_<key>.json`), embedded in the pages |
| `data/` | Small reference data (conditions snapshot, flood fits, climate, validation, calibration, normals, NorWeST, StreamCat, gauge statistics, intakes, glossary) and three.js r147 |
| `tests/` | Property tests: fast-check for `engine.js`, hypothesis for `build_data.py` |
| `MANIFEST.json`, `SHA256SUMS.txt` | Size and SHA-256 of every file in the release |

## Rebuild

Large raw downloads (elevation, flowlines, gauges) are not in the repository; the fetch scripts pull them again from the public services. From `scripts/`: run the `fetch_*.py` and `ref_*.py` scripts, then `build_data.py` and `build_pages.py`, or `rebuild_all.ps1 full` on Windows. A rebuild pulls current data, so its numbers can differ from this release. Needs Python 3.11 with requests, shapely, numpy, scipy, Pillow and contourpy. A free USGS Water Data API key (environment variable `USGS_API_KEY`) raises the request allowance. Tests: `python -I tests/run_all.py` after `pip install --target tests/py_deps hypothesis` and `npm install` in `tests/js`.

## License

- **Code** (`src/`, `scripts/`, `tests/`, and the code inside the pages): [MIT](LICENSE).
- **Page text and processed data** (`build/`, `data/`, the text and figures of the pages): [CC BY 4.0](LICENSE-DATA.md).
- **three.js r147**: MIT, © 2010-2022 three.js authors ([LICENSES/three.js-MIT.txt](LICENSES/three.js-MIT.txt)).
- **Source data** keep their own terms. Most are US government works in the public domain; Macrostrat (CC BY 4.0), PRISM (attribution required) and the USA Structures building footprints (FEMA and ORNL, CC BY 4.0) need credit. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Not an official product of USGS, NOAA, EPA, USDA, the US Census Bureau, the State of Oregon or Jackson County; no endorsement is implied. Travel times are model estimates, not forecasts or flood warnings. For flood safety, follow the National Weather Service and local emergency managers.

## How to cite

Ben The Builder Inc. (2026). *Rogue Valley watershed leaf simulator* (Version 2.10.1) [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.24811286

This DOI always points to the latest version; each version also has its own DOI on the [Zenodo record](https://doi.org/10.5281/zenodo.24811286). Source: https://github.com/BenTheBuilderInc/rogue-valley-watershed

GitHub shows a "Cite this repository" button from [CITATION.cff](CITATION.cff); metadata is also in [codemeta.json](codemeta.json). Please also cite the data you use, for example USGS NHDPlus V2 (McKay et al., 2012), NorWeST (Isaak et al., 2016, https://doi.org/10.2737/RDS-2016-0033) and StreamCat (Hill et al., 2016, https://doi.org/10.1111/1752-1688.12372).

## Contact

Ben The Builder Inc, Ashland, Oregon. Corrections and questions: open an issue, or email office@benthebuilderinc.com.
