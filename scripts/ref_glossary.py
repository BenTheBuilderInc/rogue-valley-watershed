"""Plain-language glossary and a further-reading list with URLs checked live at build time.
Output data/ref_glossary.json: {"meta", "terms":[{term, def}], "reading":[{title, org, url, ok}]}"""
import requests
from ref_common import save_ref, PULLED

TERMS = [
    ("cfs", "Cubic feet per second: how much water passes a point each second. One cfs is about 7.5 gallons a second."),
    ("Streamflow (discharge)", "The volume of water moving down a stream per unit of time, usually given in cfs."),
    ("Gauge (streamgage)", "A station that records water level and turns it into flow. Most here are run by USGS."),
    ("Stage", "The height of the water surface at a gauge, in feet. Flood warnings are often set by stage."),
    ("Rating curve", "The table a gauge uses to turn stage into flow. It is checked with field measurements."),
    ("Provisional data", "Recent gauge readings not yet reviewed by USGS. They can change."),
    ("Watershed (basin)", "All the land that drains to one point on a stream."),
    ("HUC", "Hydrologic Unit Code: a numbered watershed in the national system. More digits means a smaller area (HUC8 is a subbasin, HUC12 a local watershed)."),
    ("Catchment", "The small patch of land that drains straight into one stream segment, not counting land upstream."),
    ("Tributary", "A stream that flows into a larger one."),
    ("Confluence", "The place where two streams join."),
    ("River mile", "Distance along a river measured upstream from its mouth, in miles."),
    ("NHDPlus", "The national map of streams with flow, slope and drainage area for every segment, from USGS and EPA."),
    ("COMID", "The ID number of one stream segment in NHDPlus Version 2."),
    ("EROM", "Enhanced Runoff Method: the NHDPlus model that estimates mean monthly flow and speed on every stream, adjusted to gauges."),
    ("Base flow", "The part of streamflow fed by groundwater, which keeps streams running in dry weather."),
    ("Base flow index (BFI)", "The share of a stream's flow that comes from groundwater. High BFI means steady flow."),
    ("Mean annual flow", "The average flow over all days of record."),
    ("Flow duration (Q90, Q50, Q10)", "Q90 is the flow exceeded 90% of the time (low flow); Q50 is the median; Q10 is exceeded only 10% of the time (high flow)."),
    ("7Q10", "The lowest average flow over 7 days in a row that is expected about once in 10 years. Used for water quality permits."),
    ("7Q2", "The lowest 7-day average flow in a typical year (expected every other year)."),
    ("Annual exceedance probability (AEP)", "The chance a flood of a given size happens in any one year. A 1% AEP flood is the '100-year flood'."),
    ("100-year flood", "A flood with a 1% chance of happening in any year. It can happen twice in a row."),
    ("Peak flow", "The highest flow during a storm or a year."),
    ("Regulated stream", "A stream whose flow is changed by dams, diversions or releases, like the Rogue below Lost Creek Lake."),
    ("Diversion", "Water taken out of a stream, for example for irrigation or a town supply."),
    ("Travel time", "How long water, or something carried in it, takes to move from one point to another downstream."),
    ("Velocity", "How fast the water moves, in feet per second. It is faster in floods and slower in pools."),
    ("Snow water equivalent", "The depth of water you would get if the snowpack melted. Measured at SNOTEL sites."),
    ("Water year", "October 1 to September 30, named for the year it ends in. Used for flow records."),
    ("Climatic year", "April 1 to March 31. Used for low-flow statistics so a whole dry season stays in one year."),
    ("Stream temperature (August mean)", "The average water temperature in August, the warmest month. Many cold-water fish are stressed above about 18 C (64 F)."),
    ("Impervious surface", "Roofs, roads and parking lots that water cannot soak into. More of it means faster runoff."),
    ("Surface water intake", "The place where a water provider takes water from a river, creek or lake for treatment."),
]

READING = [
    ("USGS National Water Dashboard", "USGS", "https://dashboard.waterdata.usgs.gov/"),
    ("USGS WaterAlert and current conditions in Oregon", "USGS", "https://www.usgs.gov/centers/oregon-water-science-center"),
    ("USGS StreamStats", "USGS", "https://streamstats.usgs.gov/ss/"),
    ("USGS Water Science School: streamflow", "USGS", "https://www.usgs.gov/special-topics/water-science-school/science/how-streamflow-measured"),
    ("NHDPlus Version 2", "EPA", "https://www.epa.gov/waterdata/nhdplus-national-hydrography-dataset-plus"),
    ("StreamCat Dataset", "EPA", "https://www.epa.gov/national-aquatic-resource-surveys/streamcat-dataset"),
    ("How's My Waterway", "EPA", "https://mywaterway.epa.gov/"),
    ("NorWeST stream temperature", "USDA Forest Service", "https://research.fs.usda.gov/rmrs/projects/norwest"),
    ("NOAA National Water Prediction Service", "NOAA", "https://water.noaa.gov/"),
    ("NWS Medford forecast office", "NOAA", "https://www.weather.gov/mfr/"),
    ("Oregon Water Resources Department", "OWRD", "https://www.oregon.gov/owrd/"),
    ("OWRD near real-time streamflow", "OWRD", "https://apps.wrd.state.or.us/apps/sw/hydro_near_real_time/"),
    ("Oregon DEQ water quality", "Oregon DEQ", "https://www.oregon.gov/deq/wq/"),
    ("Oregon DEQ drinking water protection", "Oregon DEQ", "https://www.oregon.gov/deq/wq/programs/Pages/DWP.aspx"),
    ("Oregon Drinking Water Services data online", "Oregon Health Authority", "https://yourwater.oregon.gov/"),
    ("Oregon Department of Fish and Wildlife", "ODFW", "https://www.dfw.state.or.us/"),
    ("MyODFW fishing and wildlife viewing", "ODFW", "https://myodfw.com/"),
    ("Oregon Watershed Enhancement Board", "OWEB", "https://www.oregon.gov/oweb/"),
    ("Rogue Basin Partnership", "Rogue Basin Partnership", "https://www.roguebasinpartnership.org/"),
    ("Rogue River Watershed Council", "Rogue River Watershed Council", "https://www.rogueriverwc.org/"),
    ("NRCS National Water and Climate Center (SNOTEL)", "USDA NRCS", "https://nwcc-apps.sc.egov.usda.gov/"),
    ("Rogue Wild and Scenic River", "National Wild and Scenic Rivers System", "https://www.rivers.gov/river/rogue"),
]
UA = {"User-Agent": "Mozilla/5.0 (watershed-sim-build/1.0)"}


def check(u):
    for method in ("head", "get"):
        try:
            r = getattr(requests, method)(u, headers=UA, timeout=45, allow_redirects=True)
            if r.status_code < 400:
                return True, r.status_code, r.url
        except Exception:
            pass
    try:
        return False, r.status_code, r.url
    except Exception:
        return False, None, u


reading, bad = [], []
for t, org, u in READING:
    ok, code, final = check(u)
    print(ok, code, u, "->" if final != u else "", final if final != u else "")
    if ok:
        reading.append({"title": t, "org": org, "url": u})
    else:
        bad.append({"title": t, "url": u, "status": code})

meta = {"pulled": PULLED, "terms": len(TERMS), "links_checked": len(READING), "links_ok": len(reading),
        "links_dropped": bad, "note": "Links kept only if they answered with HTTP status below 400 on the pull date."}
save_ref("ref_glossary.json", {"meta": meta, "terms": [{"term": a, "def": b} for a, b in TERMS], "reading": reading})
