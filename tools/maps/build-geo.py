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
import simple  # noqa: E402

DECIMALS = 4
# How far a line may move, in metres: the first try, and the most. When the most does not make a file small enough, the tool stops.
LINES_M = (110, 300)      # units and overlays; the shift is measured on the result (simple.py)
WATER_M = (220, 1_000)
# Only the ingest reads the units, and no visitor loads them; an overlay goes to the visitor.
MOST_BYTES = {"units": 6_000_000, "water": 400_000, "overlay": 500_000}
FRAMES = "docs/engineering/05-editorial-frames.md"
OSM = re.compile(geodata.read_json(Path(__file__).with_name("osm-sources.json"))["pattern"], re.I)
LEAST_LAKE_KM2 = 5.0
OSM_HEAD = {"licence": "ODbL 1.0", "credit": "© OpenStreetMap contributors"}
NATURAL_EARTH_HEAD = {"source": "Natural Earth 1:10m", "licence": "public domain", "credit": "Made with Natural Earth."}


def points(coords, decimals: int = DECIMALS) -> list[list[float]]:
    """A ring or a line with rounded coordinates, longitude first, without a point that repeats."""
    out: list[list[float]] = []
    for c in coords:
        p = [round(float(c[0]), decimals), round(float(c[1]), decimals)]
        if not out or out[-1] != p:
            out.append(p)
    return out


def rings(polygon, decimals: int = DECIMALS) -> list | None:
    """The rings of a polygon after rounding; None when the outer one is gone."""
    out = []
    for i, ring in enumerate([polygon.exterior, *polygon.interiors]):
        r = points(ring.coords, decimals)
        if len(r) >= 4:
            out.append(r)
        elif i == 0:
            return None
    return out


def geometry(geom, decimals: int = DECIMALS) -> dict | None:
    parts = [r for r in (rings(p, decimals) for p in getattr(geom, "geoms", [geom]) if p.geom_type == "Polygon") if r]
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


def fitted(make, limits: tuple[int, int], most: int, what: str) -> tuple[dict, float]:
    """The value of make(metres) that is small enough. The shapes are made simpler until it is, and never by more than the second limit."""
    metres, last = limits
    while True:
        value = make(metres)
        if len(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()) < most:
            return value, metres
        if metres == last:
            raise SystemExit(f"{what} does not fit into {most:,} bytes when no line moves by more than {last} m")
        metres = min(round(metres * 1.4), last)


def units(row: dict, pairs: list[dict]) -> tuple[dict, float]:
    """The shapes of one level as one coverage: two neighbours keep one common line."""
    shapes, names = geodata.shapes_of(row)
    coverage, shift = simple.Coverage(shapes), 0.0
    places = {p["shape"]: p["place"] for p in pairs}

    def make(metres: float) -> dict:
        nonlocal shift
        # A little less than the most, because the rounding of the coordinates moves a point by up to 8 m.
        made, shift = simple.simpler(coverage, shapes, min(metres, LINES_M[1] - 20), LINES_M[1])
        features = []
        for name, shape in zip(names, made):
            g = geometry(shape, 8)
            if g is None:
                raise SystemExit(f"{row['file']}: the shape {len(features) + 1} is gone after rounding")
            features.append({"type": "Feature", "properties": {"shape": name, **({"place": places[name]} if name in places else {})}, "geometry": g})
        return {"v": 1, "level": row["level"], **head([row]), **({"year": row["year"]} if row["year"] else {}), "type": "FeatureCollection", "features": features}
    return fitted(make, LINES_M, MOST_BYTES["units"], f"schema/geo/units-{row['level']}.json")[0], shift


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

    def make(metres: float) -> dict:
        tolerance = metres / 111_195
        features = []
        for c in geodata.lines_in(merged.simplify(tolerance)) if merged else []:
            if len(points(c)) > 1:
                features.append({"type": "Feature", "properties": {"kind": "river"}, "geometry": {"type": "LineString", "coordinates": points(c)}})
        for lake in lakes:
            g = geometry(lake.simplify(tolerance))
            if g:
                features.append({"type": "Feature", "properties": {"kind": "lake", "km2": round(geodata.km2_of(lake))}, "geometry": g})
        return {"v": 1, **about, "type": "FeatureCollection", "features": features}
    return fitted(make, WATER_M, MOST_BYTES["water"], "schema/geo/water.json")[0]


def frame_fault(root: Path, frame: str) -> str | None:
    """Why the frame of an overlay is no section of the museum's frames (tools/maps/frame-section.ts has the same rule)."""
    m = re.fullmatch(r"(?:(?:docs/engineering/)?05-editorial-frames\.md, )?section (\d+(?:\.\d+)?)(?:, (.+))?", frame)
    if not m:
        return f'has the frame "{frame}", and a frame is "05-editorial-frames.md, section 2", with the name of a row of its table when one is meant'
    if not (root / FRAMES).is_file():
        return f"names a section of {FRAMES}, and the museum has no such file"
    here, rows = 0, []
    for line in (root / FRAMES).read_text(encoding="utf-8").splitlines():
        head = re.match(r"(#+) (\S+)", line)
        if head and here and len(head[1]) <= here:
            break
        if head and not here and 2 <= len(head[1]) <= 4 and head[2].removesuffix(".") == m[1]:
            here = len(head[1])
        elif here and line.startswith("|"):
            rows.append(re.sub(r"[*_`]", "", line.split("|")[1]).strip())
    if not here:
        return f"names section {m[1]} of {FRAMES}, and there is none"
    return None if m[2] is None or m[2] in rows else f'names the row "{m[2]}" of section {m[1]} of {FRAMES}, and no table there has it'


def overlay_fault(row: dict, root: Path) -> str | None:
    """Why an overlay is not drawn. inputs.ts asks the same; a border is not left to one door."""
    for key in ("name", "label", "date", "frame", "asked_in", "note"):
        if not row.get(key):
            return f'has no "{key}"'
    shapes = row.get("shapes") or {}
    if not shapes.get("source") or not shapes.get("licence"):
        return "has no source"
    if shapes.get("osm") or "ODbL" in shapes["licence"] or OSM.search(f"{shapes['source']} {shapes.get('credit', '')}"):
        return "comes from OpenStreetMap, which draws a border by who controls the ground: no border is drawn from it (E30)"
    if shapes.get("year") != row["date"]:
        return f"has the date {row['date']}, and its shapes are of {shapes.get('year') or 'no year'}"
    return frame_fault(root, row["frame"])


def overlay(row: dict) -> tuple[dict, float]:
    import shapely

    source = row["shapes"]
    shapes, _ = geodata.shapes_of(source)
    coverage, shift = simple.Coverage(shapes), 0.0

    def make(metres: float) -> dict:
        nonlocal shift
        made, shift = simple.simpler(coverage, shapes, min(metres, LINES_M[1] - 20), LINES_M[1])
        lines = shapely.line_merge(shapely.union_all([shapely.boundary(s) for s in made]))
        coordinates = sorted(p for p in (points(c, 8) for c in geodata.lines_in(lines)) if len(p) > 1)
        return {"v": 1, "name": row["label"], "date": row["date"], "on": False, **head([source]), "frame": row["frame"], "note": row["note"],
                "shapes": len(shapes), "lines": {"type": "MultiLineString", "coordinates": coordinates}}
    return fitted(make, LINES_M, MOST_BYTES["overlay"], f"the overlay {row['name']}")[0], shift


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--work", type=Path, default=None, help="the folder with inputs.json")
    args = parser.parse_args(argv)
    work = geodata.work_folder(args.work)
    plan = geodata.read_plan(work)
    root = Path(plan["root"])
    # Every overlay is judged before the first file is written.
    for row in plan["overlays"]:
        fault = overlay_fault(row, root)
        if fault:
            raise SystemExit(f"the overlay \"{row.get('name')}\" {fault}")
    geo, report = root / "schema" / "geo", {}
    known: set[str] = set()
    for row in plan["units"]:
        value, shift = units(row, plan["pairs"])
        file = geo / f"units-{row['level']}.json"
        size = write(file, value)
        known.update(f["properties"]["shape"] for f in value["features"])
        report[file.name] = {"shapes": len(value["features"]), "bytes": size, "licence": value["licence"], "year": value.get("year"), "shift_m": round(shift)}
        print(f"schema/geo/{file.name}: {len(value['features'])} shapes, {size:,} bytes, {value['licence']}, {value.get('year', 'no year')}; no line moved by more than {shift:.0f} m")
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
        value, shift = overlay(row)
        size = write(root / "derived" / "geo" / "overlays" / f"{row['name']}.json", value)
        report[f"overlays/{row['name']}.json"] = {"source": value["source"], "date": value["date"], "bytes": size, "licence": value["licence"], "shift_m": round(shift)}
        print(f"derived/geo/overlays/{row['name']}.json: {value['shapes']} shapes, {value['date']}, {size:,} bytes, {value['licence']}; no line moved by more than {shift:.0f} m; off at first")
    path = work / "report.json"
    whole = geodata.read_json(path) if path.exists() else {}
    path.write_text(json.dumps({**whole, "geo": report}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    # Every tool prints through the redactor of the hard block. It stands here, because the processes of a build and the tests need no museum.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
    from museum import guarded  # noqa: E402

    sys.exit(guarded(main))
