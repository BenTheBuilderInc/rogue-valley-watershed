"""Public drinking-water systems with surface intakes in the Rogue basin, town / plant level only,
for a spill travel-time calculator. No intake coordinates are stored: each intake is placed on the
NHDPlus V2 network from a published river mile (DEQ map) or, where none is published, at town level.
Output data/ref_intakes.json."""
import json, math
from common import load_json
from ref_common import rogue_flowlines, save_ref, PULLED

OHA = "https://yourwater.oregon.gov/inventory.php?pwsno={}"
DEQ_MAP = "https://www.oregon.gov/deq/wq/Documents/wfBase2020Rogue.pdf"
DEQ_DWP = "https://www.oregon.gov/deq/FilterDocs/rogueBasinDWP.pdf"
KM_PER_MI = 1.609344

F = rogue_flowlines()
BY = {}
for p in F:
    BY.setdefault(p["gnis_name"], []).append(p)


def at_river_mile(stream, rm):
    """comid on the named stream whose span (km from that stream's mouth) holds the river mile.
    NHDPlus lengths differ a little from official river miles; good to about a segment."""
    segs = [p for p in BY[stream] if p["ftype"] in ("StreamRiver", "ArtificialPath")]
    mouth = min(p["pathlength"] for p in segs)
    km = rm * KM_PER_MI
    for p in segs:
        a = p["pathlength"] - mouth
        if a <= km <= a + p["lengthkm"]:
            return p["comid"]
    return min(segs, key=lambda p: abs(p["pathlength"] - mouth - km))["comid"]


def mouth_of(stream):
    return min(BY[stream], key=lambda p: p["pathlength"])["comid"]


def near_town(stream, town):
    """comid on the named stream nearest a town centre (GNIS populated place)."""
    pl = next(p for p in load_json("places_gnis.json") if p["name"] == town)
    fl = {f["properties"]["comid"]: f["geometry"] for f in load_json("flowlines_171003.geojson")["features"]}
    def d(c):
        g = fl[c]; cs = g["coordinates"] if g["type"] == "LineString" else [x for l in g["coordinates"] for x in l]
        return min(math.hypot((x - pl["lon"]) * math.cos(math.radians(pl["lat"])), y - pl["lat"]) for x, y, *_ in cs)
    return min((p["comid"] for p in BY[stream]), key=d)


def lake_comid(name):
    wb = [f["properties"] for f in load_json("waterbodies_171003.geojson")["features"]
          if (f["properties"].get("gnis_name") or "") == name]
    if not wb:
        return None
    ids = {w["comid"] for w in wb}
    hit = [p for p in F if p.get("wbareacomi") in ids]
    return min(hit, key=lambda p: p["hydroseq"])["comid"] if hit else None   # lake outlet


def rec(system, pws, town, water, kind, where, comid, how, src, rm=None, pop=None, note=""):
    return {"system": system, "pws": pws, "town": town, "water": water, "type": kind, "where": where,
            "rm": rm, "comid": comid, "placed_by": how, "pop": pop, "src": src, "note": note}


I = [
    rec("Medford Water Commission (Duff plant)", "OR4100513", "Central Point / Medford", "Rogue River", "SW, seasonal",
        "Robert A. Duff water treatment plant near TouVelle State Park", at_river_mile("Rogue River", 131.1),
        "river mile", [OHA.format("00513"), DEQ_MAP], rm=131.1, pop=106068,
        note="Main supply is Big Butte Springs (OHA: groundwater). Rogue used mainly in summer. Serves Central Point, "
             "Eagle Point, Phoenix, Talent, Jacksonville and others by sale."),
    rec("City of Gold Hill", "OR4100333", "Gold Hill", "Rogue River", "SW", "Gold Hill",
        at_river_mile("Rogue River", 120.2), "river mile", [OHA.format("00333"), DEQ_MAP], rm=120.2, pop=1335),
    rec("City of Rogue River", "OR4100712", "Rogue River", "Rogue River", "SW", "Rogue River water treatment plant",
        at_river_mile("Rogue River", 111.0), "river mile", [OHA.format("00712"), DEQ_MAP], rm=111.0, pop=2345,
        note="Also has wells."),
    rec("City of Grants Pass", "OR4100342", "Grants Pass", "Rogue River", "SW", "Grants Pass water treatment plant",
        at_river_mile("Rogue River", 102.1), "river mile", [OHA.format("00342"), DEQ_MAP], rm=102.1, pop=37138),
    rec("Hiland Water Co - Shady Cove", "OR4101520", "Shady Cove", "Rogue River", "SW", "Shady Cove",
        at_river_mile("Rogue River", 147), "river mile (approx.)", [OHA.format("01520"), DEQ_MAP], rm=147, pop=1000,
        note="DEQ map gives one label, RM ~147, for the three Shady Cove-area intakes."),
    rec("Anglers Cove / SCHWC", "OR4101483", "Shady Cove", "Rogue River", "SW", "Shady Cove",
        at_river_mile("Rogue River", 147), "river mile (approx.)", [OHA.format("01483"), DEQ_MAP, DEQ_DWP], rm=147, pop=85),
    rec("Country View MH Estates", "OR4100808", "Shady Cove area", "Rogue River", "SW, seasonal", "Shady Cove area",
        at_river_mile("Rogue River", 147), "river mile (approx.)", [OHA.format("00808"), DEQ_MAP, DEQ_DWP], rm=147, pop=132),
    rec("City of Gold Beach", "OR4101059", "Gold Beach", "Rogue River", "GU (infiltration gallery, surface-influenced)",
        "Gold Beach, lower Rogue", mouth_of("Rogue River"), "town level (lowest Rogue segment)",
        [OHA.format("01059")], pop=3000, note="No river mile published; placed at the mouth segment."),
    rec("Ashland Water Department", "OR4100047", "Ashland", "Ashland Creek (Reeder Reservoir)", "SW",
        "Reeder Reservoir, above Ashland", at_river_mile("Ashland Creek", 4.9), "river mile",
        [OHA.format("00047"), DEQ_MAP], rm=4.9, pop=20946,
        note="Also buys Medford Water through the TAP line. The Ashland page draws NHDPlus HR lines, not V2 comids."),
    rec("City of Cave Junction", "OR4100971", "Cave Junction", "East Fork Illinois River", "SW", "Cave Junction",
        near_town("East Fork Illinois River", "Cave Junction"), "town level (nearest segment to town centre)",
        [OHA.format("00971")], pop=2160, note="Also a well. Sells to Kerby Water District."),
    rec("Jackson County Parks - Emigrant Lake", "OR4190730", "Emigrant Lake (near Ashland)", "Emigrant Lake", "SW",
        "Emigrant Lake park", lake_comid("Emigrant Lake"), "lake outlet", [OHA.format("90730")], pop=438,
        note="Non-community park system."),
    rec("Josephine County Parks - Lake Selmac", "OR4190186", "Lake Selmac (near Selma)", "Lake Selmac", "SW",
        "Lake Selmac park", lake_comid("Lake Selmac"), "lake outlet", [OHA.format("90186")], pop=50,
        note="Second park system OR4194645 on the same lake."),
]

BUYERS = {
    "Medford Water Commission": ["Central Point OR4100178", "Eagle Point OR4100267", "Phoenix OR4100625",
                                 "Talent OR4100857", "Jacksonville OR4100405", "Elk City WD OR4101549",
                                 "Roxy Ann Heights HOA OR4101543", "Applegate River Retreat OR4106297",
                                 "Ashland OR4100047 (seasonal, TAP line)"],
    "City of Grants Pass": ["Rogue Community College OR4193940"],
    "City of Cave Junction": ["Kerby Water District OR4101521"],
    "Hiland Water Co - Shady Cove": ["Shady Cove MHP OR4101131"],
}
GROUNDWATER = ["Butte Falls OR4100154 (Ginger Springs)", "Prospect Village OR4190670 (well)",
               "Medford Water Commission main supply: Big Butte Springs (OHA classes as groundwater)"]
SMALL_SW = ["Galice Subdivision OR4101424", "Galice Resort OR4190808 (Black Bear Creek)",
            "Morrisons Lodge OR4193508 (Taylor Creek)", "Black Bar Lodge OR4193465",
            "BLM Rand OR4194758 (Hooks Gulch Creek)", "Siskiyou Field Institute OR4195360 (Takelma Creek)",
            "NPS Oregon Caves OR4191998 (Lake Creek)", "Cascade Gorge Properties OR4191556",
            "Hellgate River Lodge OR4193512 (Rogue River)", "Marial Lodge OR4191205"]

missing = [r["system"] for r in I if r["comid"] is None]
meta = {
    "pulled": PULLED,
    "sources": {"OHA Drinking Water Services, system inventory (source type per system)": "https://yourwater.oregon.gov/",
                "DEQ map, Upper and Middle Rogue public water systems, surface intakes with river miles": DEQ_MAP,
                "DEQ Rogue Basin Drinking Water Partnership sheet": DEQ_DWP},
    "rule": "Town or plant level only; no intake coordinates stored. comid = NHDPlus V2 segment holding the published "
            "river mile, else nearest to town, else lake outlet.",
    "type_codes": {"SW": "surface water", "GU": "groundwater under direct influence of surface water", "GW": "groundwater"},
    "count": len(I), "no_comid": missing,
}
save_ref("ref_intakes.json", {"meta": meta, "intakes": I, "buyers": BUYERS, "groundwater_only": GROUNDWATER,
                              "small_surface_systems_not_placed": SMALL_SW})
for r in I:
    print(r["comid"], r["rm"], r["system"])
