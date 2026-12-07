# Third-party software and data

The licenses in `LICENSE` (MIT, code) and `LICENSE-DATA.md` (CC BY 4.0, page text and processed data) cover only what Ben The Builder Inc made. The software and data below keep their own terms. Terms were read on 2026-12-03; see each link for the current wording.

**No endorsement.** This project is not an official product of, and is not endorsed by, any agency or organization named here. Agency names are used only to credit sources. Model results are not official forecasts, flood warnings or engineering data.

## Software

| Component | License | Where |
|---|---|---|
| three.js r147 and OrbitControls | MIT, © 2010-2022 three.js authors | `data/vendor/`, embedded in each map page; full text in `LICENSES/three.js-MIT.txt` |
| fast-check, pure-rand (tests only, not included; `npm install` fetches them) | MIT | `tests/js/package.json` |
| hypothesis (tests only, not included) | MPL-2.0 | installed by `pip` |

## Data embedded in the pages or in `build/` and `data/`

| Source | Used for | Terms | Credit |
|---|---|---|---|
| U.S. Geological Survey: NHDPlus V2 (with US EPA), NHDPlus HR, 3DEP, Water Data API, peak flows, StreamStats, GageStats, NLDI, WBD, GNIS, NLCD | Streams, terrain, flows, gauges, statistics, land cover | US public domain ([USGS](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits)) | "Credit: U.S. Geological Survey" (requested). McKay et al. (2012), NHDPlus Version 2 User Guide. |
| US EPA StreamCat | Watershed land figures (reference page) | Public domain by default ([EPA disclaimers](https://www.epa.gov/web-policies-and-procedures/epa-disclaimers)) | Hill et al. (2016), JAWRA 52:120-128, https://doi.org/10.1111/1752-1688.12372 |
| USDA Forest Service NorWeST | Modeled August stream temperature | Free to use without permission or fees ([RDS-2016-0033](https://www.fs.usda.gov/rds/archive/catalog/RDS-2016-0033)) | Isaak et al. (2016), https://doi.org/10.2737/RDS-2016-0033 |
| PRISM Group, Oregon State University | Climate normals 1991-2020 | May be reproduced and distributed with credit; OSU keeps ownership ([PRISM terms](https://prism.oregonstate.edu/terms/)) | PRISM Climate Group, Oregon State University, https://prism.oregonstate.edu, data accessed 2026-11-30 |
| NOAA / National Weather Service, NWPS | Flood stages, forecasts (live and snapshot) | Public domain unless noted; do not imply NOAA endorsement ([NWS](https://www.weather.gov/disclaimer)) | National Weather Service. Values here are derived, not official. |
| USDA NRCS AWDB / SNOTEL | Snowpack, reservoirs, forecasts | US government work; provisional data may change | USDA NRCS National Water and Climate Center |
| US Census Bureau TIGERweb and Geocoder | City limits, roads, county lines, address search outside the county data | [Census API terms](https://www.census.gov/data/developers/about/terms-of-service.html) | This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau. |
| MTBS (USGS and USFS) | Burned areas | US government work | Monitoring Trends in Burn Severity |
| Oregon Water Resources Department | Daily flow records, gauges, water rights summaries | No license; disclaimer ([OWRD](https://apps.wrd.state.or.us/apps/gis/wr_map_user_guide/Disclaimer.aspx)) | Oregon Water Resources Department. Near-real-time data are provisional and subject to revision; water-right locations are approximate. |
| Oregon Department of Fish and Wildlife | Fish habitat distribution, fish passage barriers | Provided "as is" ([ODFW](https://nrimp.dfw.state.or.us/NRIMP/default.aspx?p=286)) | Oregon Department of Fish and Wildlife and contributing agencies |
| Oregon State Marine Board | Boating access sites | Cite OSMB, describe changes, no endorsement (ArcGIS item 63176689a50541b8863b530b29f9ea36) | Oregon State Marine Board. Modified: a subset of fields kept (name, water, manager, type, parking, toilet, link, status, location); each page shows the sites in its watershed. |
| Oregon Health Authority, Drinking Water Services | Water systems, populations served | Oregon.gov terms ("as is") | Oregon Health Authority, Data Online (yourwater.oregon.gov) |
| Oregon DEQ | Intake river miles (Rogue drinking-water maps), source areas, water quality status | No license stated | Oregon Department of Environmental Quality. Intakes are placed by published river mile on the stream reach, not by surveyed location. |
| Jackson County GIS | Irrigation canals and ditches (a US Forest Service product, per the layer description) | Credit requested | "Data: Jackson County GIS." |
| Oregon Address Points (GEOHub) | Address search: one point per building, five Oregon counties | Publicly shared under ORS 276A.509; [GEOHub terms](https://geohub.oregon.gov/pages/terms-of-use) need no written release | Oregon 9-1-1 Public Safety Answering Points, Oregon Department of Emergency Management, Oregon Department of Administrative Services. Modified: one point per building address, house number, street, city and location only. |
| USA Structures (FEMA Geospatial Response Office and Oak Ridge National Laboratory) | Building footprints in `buildings/` and `build/buildings/` (simplified, quantized; heights estimated by this project) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (ArcGIS item [0ec8512ad21e4bb987d7e848d14e7e24](https://www.arcgis.com/home/item.html?id=0ec8512ad21e4bb987d7e848d14e7e24)) | "Building footprints: USA Structures, FEMA Geospatial Response Office and Oak Ridge National Laboratory (ORNL), CC BY 4.0. Simplified and quantized; heights estimated from building use and size." |
| Jackson County GIS address points | Not used since version 2.6 and not included | No license; the county disclaimer says its GIS products remain county property | - |

## Live layers (loaded by the browser, not stored here)

FEMA NFHL, Macrostrat (CC BY 4.0: cite Peters et al. 2018, https://doi.org/10.1029/2018GC007467, and the original map sources), DOGAMI SLIDO 4.2, NRCS SSURGO, MRLC NLCD 2021, USFWS NWI, BLM surface management, USGS post-fire debris-flow assessments, Water Quality Portal (NWQMC, https://doi.org/10.5066/P9QRKUVJ), NOAA MRMS, Reclamation RISE. Each keeps its own terms and is credited on the page where it appears.
