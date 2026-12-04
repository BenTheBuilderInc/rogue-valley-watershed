# Watershed pages change log

Version history is on the methods page. Below, each rebuild (by hand or the weekly task) adds a dated entry.

## 2026-12-03, version 2.6.1 (by hand)
- Zenodo DOI added: concept DOI 10.5281/zenodo.24811286 (https://doi.org/10.5281/zenodo.24811286, cites all versions; version 2.6 is 10.5281/zenodo.24811287), Zenodo record https://zenodo.org/records/24811287. Added to CITATION.cff (`doi`, `identifiers`), codemeta.json (`identifier`), README (citation and DOI badge), LICENSE-DATA.md, the methods page "How to cite" and "Data availability", and the reference page "How to cite this page". Version label 2.6.1 in the pages, guides, methods page and archive. No change to the model, data or pages otherwise.

## 2026-12-03, checks after the USGS move
- Gauge list rebuilt from the USGS Water Data API (`fetch_misc.py gauges`, run in memory): the same 22 gauges and daily-median periods as before; medians within 0.0% to 0.6% of USGS's published values. The selection keeps gauges with readings in the last 3 years (Rogue above Prospect stopped in June 2024 but sets typical-month flows).
- First accuracy-log entry (`flow_test.py log`): 132 rows, 22 gauges, Nov 26 to Dec 2, 2026; median error 27% across all gauges.

## 2026-12-03, version 2.6 (by hand)
- Address search moved from the Jackson County address layer (no license; the county says its GIS products stay county property) to the statewide Oregon Address Points (GEOHub, publicly shared under ORS 276A.509, no written release needed), so the pages can be released publicly. New `scripts\fetch_addresses_state.py` pulls Jackson, Josephine, Curry, Douglas and Klamath counties inside the basin frame, one point per building (222,236 addresses). Points per page: Rogue 128,079 (was 89,813), Bear 58,333 (59,952), Applegate 6,993 (2,115), Little Butte 5,677 (6,114), Illinois 5,341 (0, now covers Josephine County), Evans 2,427 (2,432), Ashland 1,548 (1,569), Wagner 1,009 (1,027).
- Search understands NW, NE, SW, SE and Trail (Grants Pass addresses such as "619 NW B St" now match). Checked: 20 E Main St, Ashland on the Ashland, Bear and Rogue pages (42.197, -122.715); 1000 Biddle Rd, Medford; 619 NW B St, Grants Pass; 671 Garner Rd, Cave Junction (exact on the Illinois page); 25 Cora Dr, Shady Cove; 323 Fee St, Butte Falls.
- Rogue page size: streets stored grouped by town (each town name once) and Rogue address points stored to about 50 m (its terrain is 145 m a pixel, 600 m a mesh cell); page 3,065 KB, under 3,072.
- Licenses chosen for public release: MIT for code, CC BY 4.0 for page text and processed data (CITATION.cff, methods page). Methods page: no-endorsement and Census Bureau notices, OWRD provisional-data note, PRISM web address. Release files (CITATION.cff, codemeta.json, .zenodo.json, licenses, notices) prepared for a GitHub and Zenodo release.
- Spanish guide: the "replay" and "spill" sections, missing since 2.4, translated.
- Tests: fallback paths made relative (no machine paths). Engine tests 138 of 153 (known E2b, E3b, D2 only; E10 address search passes on every page), build tests 9 of 9. html_check --client --mobile: 0 FAIL on all 12 pages; guides and methods keep their accepted outside-links WARN.

## 2026-12-03, version 2.5 (by hand)
- Terrain fix: every page's terrain (heights, shading, contours, the downhill run and the elevation strip) had been stretched north to south by 34 to 35% since version 1.0, because the usgs 3dep image service keeps pixels square in degrees and widened the latitude range of each request (rogue: 41.5621 to 43.4527 returned for a 41.8054 to 43.2094 frame). the saved terrain is now resampled onto each page's frame, and new downloads ask for the right shape. checked against usgs point elevations at 38 random spots in five watersheds: median error 36 to 312 m before, 3 to 12 m after; stream points lower than the ground 400 m to each side: bear creek 22% to 83%, applegate 24% to 92%. found by the maplibre prototype session. Rogue page 3,061 KB to 2,937 KB (smaller terrain image). Engine tests 136 of 153 (known E2b, E3b, D2 only), build tests 9 of 9.

## 2026-12-03, version 2.4 (by hand)
- USGS data moved from WaterServices (slowed since Nov 16, shut off Feb 22, 2027) to the USGS Water Data API in the pages (live flow, lake levels, water temperature, replay, 30-day graph) and all scripts (`common.ogc`). Checked equal to the old service: daily flows, gauge statistics, lake medians, flood fits, hourly series; daily medians and graph bands now worked out from approved daily means (0.0% to 0.9% from USGS's medians). Historic-peak codes saved to `data\peaks_historic.json`. API key support (`USGS_API_KEY`) and waiting out short rate-limit blocks.
- NOAA National Water Model estimate and 18-hour (and, when published, 10-day) forecast on the stream card, beside the page's own estimate.
- NOAA experimental inundation layers: flooding now, and 5-day forecast maximum.
- Spill planning at drinking-water intakes (Jobson 1996 eqs 7, 10, 11, 14, 15, 18, 19; checked against his example 1).
- Runoff if part of a spot is paved or roofed (TR-55 curve numbers with the SSURGO soil group).
- Range of 12 faint leaves across each stream's 80% travel-time range (on by default; Settings, Map layers).
- Weekly accuracy log (`flow_test.py log`, `data\accuracy_log.csv`), run by `rebuild_all.ps1`.
- Page copy of the code slimmed (comment lines and indentation removed) to keep the Rogue page under 3 MB.

## 2026-12-03, version 2.3 (by hand)
- Past-day replay (Settings, River flow, "A past day"): USGS daily mean flows for any day, read live and spread by the live-flow method; presets Dec 23, 1964 and Jan 1, 1997. Card, source line and gauge list say which day; flood status reads "Flow on <day>".
- Reservoir hold time for Lost Creek Lake (USGS 14337600 below the dam) and Applegate Lake (USGS 14362000): storage ÷ release, in the card note; not in replay.
- Flood sizes: 90% confidence ranges by parametric bootstrap (2,000 refits; `fetch_floods.py`; fits themselves unchanged) and the USGS published sizes (GageStats) beside them in each gauge's flood line.
- Flow statistics at any stream from USGS StreamStats, live, on request in "About this spot", with prediction intervals, standard errors and warnings (dam upstream, basin outline more than 25% off, inputs outside an equation's range). New `streamstats_check.py`: at 9 unregulated gauges, 7Q10 median ratio 0.94, median flow 1.7, 100-year flood 0.77 (methods page table).
- Methods: StreamStats check section, three new layer rows, two accuracy rows, the flood row updated. Guides: replay and StreamStats paragraph (Spanish: summary line). `rebuild_all.ps1` calls `py -3.11` and runs the StreamStats check in full mode.

## 2026-12-03, version 2.2 (by hand)
- Layout for phones, tablets and desktops (audit at 390, 820 and 1440 px): one left column holds the title, the watershed tabs, the search and the stream card with the spot report under it, so the map stays open; on phones the card is a bottom sheet (44% of the screen, with a grab bar) and Settings a sheet with its own Close button; the elevation strip appears only once a leaf drops; the watershed tabs use short names with the full name as tooltip (fixes "AshlandCreek" and "Little ButteCreek", a lost space); card rows stack label over value; tabular numbers and a page-colored text selection.
- Methods page: new sections on the accuracy of each estimate (from this project's checks or the source's published accuracy, e.g. NorWeST r² 0.91, RMSPE 1.10 °C), coordinates, datums and units, data availability and reproducibility, a reference list (14 works; DOIs checked against Crossref 12 3 26) and a contents bar; the 0.34 speed exponent now cites Leopold and Maddock (1953).
- Reference page: download the reaches shown or all 4,001 as CSV (source units in the column names), and a how-to-cite line.
- Checks: html_check --client --mobile 0 FAIL on all 12 pages; 0 WARN on the 8 maps and the reference page, 1 accepted WARN on each guide and now on the methods page (links to source agencies and DOIs). Rogue page 3,048 KB. Engine property tests 136 of 153 (only E2b, E3b and the D2 test false positive); build tests 9 of 9 on 2.1 data (unchanged).

## 2026-12-01, version 2.1 (by hand)
- Reference data on the pages: NorWeST modeled August stream temperature (1993-2011 and 2080s) and the next public drinking-water intake downstream, with travel time, on every stream card; intakes in a reservoir sit at its outlet (Reeder, Emigrant, Lake Selmac), and three Shady Cove systems show as one stop.
- New page `Watershed reference 12 1 26.html` (`build_reference.py`, `src
eference.html`): all 4,001 Rogue basin reaches with NorWeST and EPA StreamCat figures, gauge low-flow and flood statistics (published and worked out), intakes and buyers, glossary and reading list. The card's Stream ID links to it; methods, guides and every map page link to it.
- Fixes: the Applegate, Illinois, Little Butte and Evans pages now check NWS alerts for their own counties (were Jackson only) and Applegate and Illinois show their NRCS forecasts (were none); `fetch_floods.py` reads every page's gauges; `make_archive.py` includes the ref_*.json files and this change log; the methods page's layer table listed "Recent flow normals" three times (now once) and its header said version 1.8.
- Docs: README rewritten as one reference (files, open items, method, checks, limits, sources, rebuild, how to add a watershed, where the work happened); guides list all 8 pages; `Reference data notes 11 30 26.md` added.
- Checks: all 8 map pages, methods and reference 0 FAIL, 0 WARN in html_check --client --mobile; guides 1 accepted WARN each. Existing fields in every data_<key>.json unchanged. Property tests on 12 3 26 (200 examples): engine 138 of 153 on 2.1 against 135 of 153 on 2.0, both failing only E2b (7 pages) and E3b (8 pages), plus on 2.0 three D2 false positives (the test rejects "24 h 0 min", which is correct); build 9 of 9 on both. Built in a work copy while this PC's Dropbox caught up, staged in `Claude outputs\Watershed v2.1 staging 12 1 26\`, and copied in 12 3 26 after checking the project files still matched the 2.1 base. Archive: `archive\Watershed archive v2.1 12 3 26.zip` (88 files, 12.5 MB).

## 2026-12-01, sandbox changes moved in (by hand)
- From `Claude outputs\Code sandbox Watershed 12 1 26\` (report there): build_data.py parses each data file once, builds the fish, fire and city geometries once and the road-shield buffer once per watershed (42.9 s to 19.2 s, output byte-identical); whole floats are now written as integers everywhere (same values, pages 12 to 16 KB smaller); engine.js leaf clock now equals the card's travel time at arrival (the downhill step overshot by up to 49 s); dead statements and unused imports out. Replaced files are in `Old\Replaced 12 1 26\`. The ref_*.py scripts stay. `tests\` holds the property tests: `python -I tests\run_all.py` after a rebuild.

## 2026-11-30, version 2.0 (by hand)
- Typical months re-based on 1991-2020 gauge records; small streams with no gauge upstream corrected from the nearest small-stream gauges (USGS and 38 OWRD, records only; OWRD cannot be read live). Flow check on 59 gauges: no gauge upstream 99% to 88% median error; USGS-only results unchanged (20%). Bear Creek diversions not modeled: no recent public daily records.

## 2026-11-30, version 1.9 (by hand)
- Flow between gauges adds in live flow from the gauges upstream (stopping at storage dams) and scales only the inflow below; leave-one-out flow check on 21 gauges: median error 35% to 20% (between gauges 18% to 8%). Card names the gauges used and the tested error.

## 2026-11-30, version 1.8 (by hand)
- Rogue main-stem flat-slope speeds fixed (80 segments); storm exponent refit to 0.888; leaf clock now matches the card.
- Fish passage barriers, boating access, water rights by watershed, landslide susceptibility, post-fire debris flow, wetlands, land manager, water quality samples, per-stream travel-time ranges, segment IDs, watershed data download, feed check, rebuild change log. The weekly schedule is not registered yet (needs Ben to run the Task Scheduler command in the README).
