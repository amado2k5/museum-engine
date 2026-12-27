# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "numpy==2.5.3",
#   "shapely==2.2.0",
#   "osmium==4.4.0",
#   "pyshp==3.1.6",
# ]
# ///
"""Make the small files of shapes and lines of a museum (contracts/maps.md, sections 5 and 6).

    node .engine/tools/maps/inputs.ts --work <work>
    uv run .engine/tools/maps/build-geo.py --work <work>

It reads <work>/inputs.json and the files that the plan names. It writes into the museum:

  schema/geo/units-<level>.json       the shapes of the units, for the test whether a point lies in one. They are never drawn from here.
  schema/geo/water.json               the great rivers and the large lakes
  derived/geo/overlays/<name>.json    the lines of one overlay: a border with its source, its year and the section that allows it

Each file has its source, its licence, its credit and its year at the head. A file made from OpenStreetMap is a database under the
ODbL, so nothing under another licence goes into it. The outline of a country is taken from no file.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import geodata  # noqa: E402

DECIMALS = 4
UNITS_DEG = 0.0011        # about 120 m
WATER_DEG = 0.002
MOST_BYTES = {"units": 900_000, "water": 400_000, "overlay": 500_000}
LEAST_LAKE_KM2 = 5.0
OSM_HEAD = {"licence": "ODbL 1.0", "credit": "© OpenStreetMap contributors"}
NATURAL_EARTH_HEAD = {"source": "Natural Earth 1:10m", "licence": "public domain", "credit": "Made with Natural Earth."}


def points(coords) -> list[list[float]]:
    """A ring or a line with four decimals, longitude first, without a point that repeats."""
    out: list[list[float]] = []
    for c in coords:
        p = [round(float(c[0]), DECIMALS), round(float(c[1]), DECIMALS)]
        if not out or out[-1] != p:
            out.append(p)
    return out


def rings(polygon) -> list | None:
    """The rings of a polygon after rounding; None when the outer one is gone."""
    out = []
    for i, ring in enumerate([polygon.exterior, *polygon.interiors]):
        r = points(ring.coords)
        if len(r) >= 4:
            out.append(r)
        elif i == 0:
            return None
    return out


def geometry(geom) -> dict | None:
    parts = [r for r in (rings(p) for p in getattr(geom, "geoms", [geom]) if p.geom_type == "Polygon") if r]
    if not parts:
        return None
    return {"type": "Polygon", "coordinates": parts[0]} if len(parts) == 1 else {"type": "MultiPolygon", "coordinates": parts}


def head(rows: list[dict]) -> dict:
    """The source, the licence and the credit of a file from those of what goes into it. Two licences never stand in one file."""
    licences = {r["licence"] for r in rows}
    if len(licences) != 1:
        raise SystemExit(f"two licences would stand in one file ({', '.join(sorted(licences))}): each licence has a file of its own")
    return {"source": "; ".join(dict.fromkeys(r["source"] for r in rows)), "licence": licences.pop(), "credit": "; ".join(dict.fromkeys(r["credit"] for r in rows))}


def write(path: Path, value: dict) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n"
    part = path.with_suffix(".part")
    part.write_text(body, encoding="utf-8")
    part.replace(path)
    return len(body.encode())


def fitted(make, tolerance: float, most: int, what: str) -> tuple[dict, float]:
    """The value of make(tolerance) that is small enough; the shapes are made simpler until it is."""
    for _ in range(12):
        value = make(tolerance)
        if len(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()) < most:
            return value, tolerance
        tolerance *= 1.4
    raise SystemExit(f"{what} does not fit into {most:,} bytes")


def units(row: dict, pairs: list[dict]) -> tuple[dict, float]:
    """The shapes of one level as one coverage: two neighbours keep one common line."""
    import shapely

    shapes, names = geodata.shapes_of(row)
    places = {p["shape"]: p["place"] for p in pairs}

    def make(tolerance: float) -> dict:
        features = []
        for name, shape in zip(names, shapely.coverage_simplify(shapes, tolerance)):
            g = geometry(shape)
            if g is None:
                raise SystemExit(f"{row['file']}: the shape {len(features) + 1} is gone after rounding")
            features.append({"type": "Feature", "properties": {"shape": name, **({"place": places[name]} if name in places else {})}, "geometry": g})
        return {"v": 1, "level": row["level"], **head([row]), **({"year": row["year"]} if row["year"] else {}), "type": "FeatureCollection", "features": features}
    return fitted(make, UNITS_DEG, MOST_BYTES["units"], f"schema/geo/units-{row['level']}.json")


def water(plan: dict, work: Path) -> dict | None:
    """The great rivers and the large lakes: of OpenStreetMap where the plan has an extract, else the rivers of Natural Earth."""
    import shapely
    from shapely.geometry import LineString, box

    if plan["osm"]:
        osm = geodata.osm_water(plan, work)
        about = {"source": f"OpenStreetMap, planet file of {plan['osm']['planet']}", **OSM_HEAD, "date": plan["osm"]["planet"]}
        lines = [x["coords"] for x in osm["lines"] if x["class"] == "river_main"]
        lakes = [x for x in osm["lakes"] if geodata.km2_of(x) >= LEAST_LAKE_KM2]
    elif plan["natural_earth"]:
        about, lakes = dict(NATURAL_EARTH_HEAD), []
        lines = geodata.rivers_of(plan, work, box(*plan["country_frame"]))
    else:
        return None
    merged = shapely.line_merge(shapely.union_all([LineString(c) for c in lines])) if lines else None

    def make(tolerance: float) -> dict:
        features = []
        for c in geodata.lines_in(merged.simplify(tolerance)) if merged else []:
            if len(points(c)) > 1:
                features.append({"type": "Feature", "properties": {"kind": "river"}, "geometry": {"type": "LineString", "coordinates": points(c)}})
        for lake in lakes:
            g = geometry(lake.simplify(tolerance))
            if g:
                features.append({"type": "Feature", "properties": {"kind": "lake", "km2": round(geodata.km2_of(lake))}, "geometry": g})
        return {"v": 1, **about, "type": "FeatureCollection", "features": features}
    return fitted(make, WATER_DEG, MOST_BYTES["water"], "schema/geo/water.json")[0]


def overlay_fault(row: dict) -> str | None:
    """Why an overlay is not drawn. inputs.ts asks the same; a border is not left to one door."""
    for key in ("name", "label", "date", "frame", "asked_in", "note"):
        if not row.get(key):
            return f'has no "{key}"'
    shapes = row.get("shapes") or {}
    if not shapes.get("source") or not shapes.get("licence"):
        return "has no source"
    if shapes.get("osm") or re.search(r"open\s?street\s?map|\bOSM\b", f"{shapes['source']} {shapes.get('credit', '')}", re.I):
        return "comes from OpenStreetMap, which draws a border by who controls the ground: no border is drawn from it (E30)"
    if shapes.get("year") != row["date"]:
        return f"has the date {row['date']}, and its shapes are of {shapes.get('year') or 'no year'}"
    return None


def overlay(row: dict) -> tuple[dict, float]:
    import shapely

    fault = overlay_fault(row)
    if fault:
        raise SystemExit(f"the overlay \"{row.get('name')}\" {fault}")
    source = row["shapes"]
    shapes, _ = geodata.shapes_of(source)

    def make(tolerance: float) -> dict:
        simple = shapely.coverage_simplify(shapes, tolerance)
        lines = shapely.line_merge(shapely.union_all([shapely.boundary(s) for s in simple]))
        coordinates = sorted(p for p in (points(c) for c in geodata.lines_in(lines)) if len(p) > 1)
        return {"v": 1, "name": row["label"], "date": row["date"], "on": False, **head([source]), "frame": row["frame"], "note": row["note"],
                "shapes": len(shapes), "lines": {"type": "MultiLineString", "coordinates": coordinates}}
    return fitted(make, UNITS_DEG, MOST_BYTES["overlay"], f"the overlay {row['name']}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--work", type=Path, default=None, help="the folder with inputs.json")
    args = parser.parse_args(argv)
    work = geodata.work_folder(args.work)
    plan = geodata.read_plan(work)
    root = Path(plan["root"])
    # Every overlay is judged before the first file is written.
    for row in plan["overlays"]:
        fault = overlay_fault(row)
        if fault:
            raise SystemExit(f"the overlay \"{row.get('name')}\" {fault}")
    geo, report = root / "schema" / "geo", {}
    known: set[str] = set()
    for row in plan["units"]:
        value, tolerance = units(row, plan["pairs"])
        file = geo / f"units-{row['level']}.json"
        size = write(file, value)
        known.update(f["properties"]["shape"] for f in value["features"])
        report[file.name] = {"shapes": len(value["features"]), "bytes": size, "licence": value["licence"], "year": value.get("year")}
        print(f"schema/geo/{file.name}: {len(value['features'])} shapes, {size:,} bytes, {value['licence']}, {value.get('year', 'no year')}; simpler by about {tolerance * 111_195:.0f} m")
    lost = [p["shape"] for p in plan["pairs"] if p["shape"] not in known]
    if plan["units"] and lost:
        raise SystemExit(f'"pairs" of ingest/maps.json names {len(lost)} shapes that no file of "units" has, such as "{lost[0]}"')
    lines = water(plan, work)
    if lines:
        size = write(geo / "water.json", lines)
        kinds = [f["properties"]["kind"] for f in lines["features"]]
        report["water.json"] = {"rivers": kinds.count("river"), "lakes": kinds.count("lake"), "bytes": size, "licence": lines["licence"]}
        print(f"schema/geo/water.json: {kinds.count('river')} lines of rivers, {kinds.count('lake')} lakes, {size:,} bytes, {lines['licence']}")
    for row in plan["overlays"]:
        value, tolerance = overlay(row)
        size = write(root / "derived" / "geo" / "overlays" / f"{row['name']}.json", value)
        report[f"overlays/{row['name']}.json"] = {"source": value["source"], "date": value["date"], "bytes": size, "licence": value["licence"]}
        print(f"derived/geo/overlays/{row['name']}.json: {value['shapes']} shapes, {value['date']}, {size:,} bytes, {value['licence']}; off at first")
    path = work / "report.json"
    whole = geodata.read_json(path) if path.exists() else {}
    path.write_text(json.dumps({**whole, "geo": report}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    # Every tool prints through the redactor of the hard block. It stands here, because the processes of a build and the tests need no museum.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
    from museum import guarded  # noqa: E402

    sys.exit(guarded(main))
