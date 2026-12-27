# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "numpy==2.5.3",
#   "shapely==2.2.0",
#   "pyshp==3.1.6",
# ]
# ///
"""Make the one drawing of the small maps of a museum: site/static/map-<country>.svg (contracts/maps.md, sections 5 and 6).

    uv run .engine/tools/maps/build-locator.py --work <work>

The drawing has the coast, the great rivers and the frame, from Natural Earth alone. It has no border and no shape of the country,
and no setting changes that. A page names the drawing, <use href="/map-<country>.svg#land"/>, and draws its own point alone:

  x = (longitude - west) * kx     y = (north - latitude) * ky

`west`, `north`, `kx` and `ky` stand in `data-frame` of the drawing. The colours are custom properties of the page that uses it
(--map-land, --map-water, --map-river); the value after the comma is that of site/map-styles.json by day.
"""
from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import geodata  # noqa: E402

LONG_SIDE = 1000      # units of the drawing
MOST_BYTES = 40_000
LEAST_ISLAND = 3.0    # square units


def number(v: float) -> str:
    return f"{v:.1f}".rstrip("0").rstrip(".").replace("-0.", "-.") if abs(v) >= 0.05 else "0"


def path_of(coords, close: bool) -> str:
    """A path in relative steps with one decimal; the errors of rounding do not add up."""
    out, at = [], None
    for x, y in (coords[:-1] if close else coords):
        x, y = round(x, 1), round(y, 1)
        if at is None:
            out.append(f"M{number(x)} {number(y)}l")
        else:
            dx, dy = round(x - at[0], 1), round(y - at[1], 1)
            if dx == 0 and dy == 0:
                continue
            step = number(dx) + ("" if dy < 0 else " ") + number(dy)
            out.append(step if out[-1].endswith("l") or step.startswith("-") else " " + step)
        at = (x, y)
    return "".join(out) + ("z" if close else "")


def drawing(plan: dict, work: Path) -> tuple[str, dict]:
    import shapely
    from shapely.geometry import Polygon, box

    west, south, east, north = plan["country_frame"]
    narrow = math.cos(math.radians((south + north) / 2))
    ky = LONG_SIDE / max((east - west) * narrow, north - south)
    kx = ky * narrow
    w, h = round((east - west) * kx), round((north - south) * ky)
    canvas = box(0, 0, w, h)
    # A little more than the frame, so that the edge of the drawing is no coast.
    wide = (west - 1, south - 1, east + 1, north + 1)

    def units(geom):
        return shapely.transform(geom, lambda c: (c - [west, north]) * [kx, -ky])
    land = units(geodata.land_of(plan, work, wide))
    rivers = [units(shapely.LineString(c)) for c in geodata.rivers_of(plan, work, box(west, south, east, north))]
    colours = plan["colours"]["light"]
    simple = 0.5
    while True:
        shape = shapely.make_valid(land.simplify(simple)).intersection(canvas.buffer(3))
        polygons = sorted((p for p in shapely.get_parts(shape) if isinstance(p, Polygon) and p.area >= LEAST_ISLAND), key=lambda p: (-p.area, p.bounds))
        d = "".join(path_of(list(r.coords), True) for p in polygons for r in [p.exterior, *(i for i in p.interiors if Polygon(i).area >= LEAST_ISLAND)])
        lines = "".join(path_of(list(r.simplify(simple).coords), False) for r in rivers)
        svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" data-frame="{west} {north} {kx:.4f} {ky:.4f}">
<!-- The locator of the museum, made by tools/maps/build-locator.py of the engine: coast, great rivers and the frame. It draws no border. {plan['credits']['locator']} -->
<g id="land" stroke-linejoin="round" stroke-linecap="round">
<path fill="var(--map-water,{colours['water_shallow']})" d="M0 0h{w}v{h}h-{w}z"/>
<path fill="var(--map-land,{colours['land']['flat']})" fill-rule="evenodd" d="{d}"/>
<path fill="none" stroke="var(--map-river,{colours['river_line']})" stroke-width="3" d="{lines}"/>
</g>
</svg>
"""
        size = len(svg.encode())
        if size <= MOST_BYTES:
            return svg, {"bytes": size, "width": w, "height": h, "land": len(polygons), "rivers": len(rivers), "simple": round(simple, 2)}
        simple *= 1.3


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--work", type=Path, default=None, help="the folder with inputs.json")
    args = parser.parse_args(argv)
    work = geodata.work_folder(args.work)
    plan = geodata.read_plan(work)
    if not plan["natural_earth"] or not plan["colours"]:
        raise SystemExit("the locator needs Natural Earth and the colours of the museum, and the plan does not have both")
    svg, about = drawing(plan, work)
    file = Path(plan["root"]) / "site" / "static" / f"map-{plan['country']}.svg"
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(svg, encoding="utf-8")
    print(f"site/static/{file.name}: {about['bytes']:,} bytes, {about['width']} by {about['height']} units, {about['land']} pieces of land, {about['rivers']} lines of rivers; {plan['credits']['locator']}")
    return 0


if __name__ == "__main__":
    # Every tool prints through the redactor of the hard block. It stands here, because the processes of a build and the tests need no museum.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
    from museum import guarded  # noqa: E402

    sys.exit(guarded(main))
