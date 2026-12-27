"""Made-up land for the tests of the map tools: small squares of heights and of land cover, and the plan that names them. Nothing
here is a statement about the world. The tests write the files into a folder of their own; none is in git."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

CELLS = {"30": 50, "90": 25}


def slope(lat, lon):
    """Made-up heights in metres: one slope over all squares, so that a jump at an edge would show."""
    return 400.0 + 150.0 * lon + 90.0 * lat + 40.0 * np.sin(3.0 * lon) * np.cos(2.0 * lat)


def file_name(lat: int, lon: int, metres: int = 30) -> str:
    size = {30: 10, 90: 30}[metres]
    return f"Copernicus_DSM_COG_{size}_{'N' if lat >= 0 else 'S'}{abs(lat):02d}_00_{'E' if lon >= 0 else 'W'}{abs(lon):03d}_00_DEM.tif"


def heights(folder: Path, lat: int, lon: int, metres: int = 30, field=slope, cells: int | None = None, name: str | None = None, nodata=None) -> Path:
    """One square. As in the true ones the middle of the first cell lies on the north-west corner."""
    import rasterio
    from rasterio.transform import Affine

    n = cells or CELLS[str(metres)]
    cell = 1 / n
    lats = lat + 1 - np.arange(n) * cell
    lons = lon + np.arange(n) * cell
    data = field(lats[:, None], lons[None, :]) * np.ones((n, n))
    path = Path(folder) / (name or file_name(lat, lon, metres))
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(path, "w", driver="GTiff", width=n, height=n, count=1, dtype="float32", crs="EPSG:4326", nodata=nodata,
                       transform=Affine(cell, 0, lon - cell / 2, 0, -cell, lat + 1 + cell / 2)) as ds:
        ds.write(data.astype(np.float32), 1)
    return path


def plan(paths: list[Path], **more) -> dict:
    return {"v": 1, "country": "testland", "cells": CELLS, "heights": [{"path": str(p)} for p in paths], **more}


def write_plan(work: Path, value: dict) -> None:
    Path(work).mkdir(parents=True, exist_ok=True)
    (Path(work) / "inputs.json").write_text(json.dumps(value), encoding="utf-8")


# ----------------------------------------------------------------------------------------------------------
# Testland: a small country over the equator, with everything that a map can meet
# ----------------------------------------------------------------------------------------------------------

FRAME = [9.6, -1.6, 12.6, 1.7]
COUNTRY = [11.1, -0.3, 11.6, 0.4]
OSM_BOX = [9.6, -1.6, 11.8, 1.7]
CREDIT = "Made up for the tests, by nobody."


def cover(folder: Path, lat: int, lon: int) -> Path:
    """One tile of land cover, three degrees by three: sea in the west, crops over the equator, a town in them, a lake; else bare land."""
    import rasterio
    from rasterio.transform import Affine

    n = 600
    cell = 3 / n
    lats, lons = np.meshgrid(lat + 3 - (np.arange(n) + 0.5) * cell, lon + (np.arange(n) + 0.5) * cell, indexing="ij")
    data = np.full((n, n), 60, np.uint8)
    data[(lons > 11.2) & (lons < 11.4) & (np.abs(lats) < 0.2)] = 40
    data[(lons > 11.28) & (lons < 11.32) & (np.abs(lats) < 0.03)] = 50
    data[(lons > 11.45) & (lons < 11.55) & (lats > 0.1) & (lats < 0.2)] = 80
    data[(lons < 10.9)] = 0
    path = Path(folder) / f"ESA_WorldCover_10m_2021_v200_{'N' if lat >= 0 else 'S'}{abs(lat):02d}{'E' if lon >= 0 else 'W'}{abs(lon):03d}_Map.tif"
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(path, "w", driver="GTiff", width=n, height=n, count=1, dtype="uint8", crs="EPSG:4326", nodata=0, tiled=True, blockxsize=256, blockysize=256,
                       transform=Affine(cell, 0, lon, 0, -cell, lat + 3)) as ds:
        ds.write(data, 1)
    return path


def natural_earth(folder: Path, countries: list | None = None) -> dict:
    """Two countries with one common line, and two rivers: a great one, and a small one that no map draws."""
    import zipfile

    import shapefile

    Path(folder).mkdir(parents=True, exist_ok=True)
    ring = lambda w, s, e, n: [[w, s], [w, n], [e, n], [e, s], [w, s]]  # noqa: E731
    out = {}
    for key, name, kind, rows in (
        ("countries", "ne_10m_admin_0_countries", shapefile.POLYGON, [(rings, 0) for rings in countries or [[ring(10.9, -3, 11.5, 3)], [ring(11.5, -3, 16, 3)]]]),
        ("rivers", "ne_10m_rivers_lake_centerlines", shapefile.POLYLINE, [([[[11.0, 0.5], [11.7, 0.6], [12.6, 0.5]]], 3), ([[[11.9, -0.8], [12.0, 0.8]]], 9)]),
    ):
        base = Path(folder) / name
        with shapefile.Writer(str(base), shapeType=kind) as w:
            w.field("scalerank", "N", 4)
            for parts, rank in rows:
                (w.poly if kind == shapefile.POLYGON else w.line)(parts)
                w.record(rank)
        path = base.with_suffix(".zip")
        with zipfile.ZipFile(path, "w") as z:
            for end in (".shp", ".shx", ".dbf"):
                z.write(base.with_suffix(end), name + end)
        out[key] = {"path": str(path)}
    return out


def extract(path: Path, coast: bool = True) -> Path:
    """A small extract of OpenStreetMap: a great river, a small one, a dry one, two canals, a lake, a pond, the coast; and a border, which
    no tool may take from it."""
    import osmium

    Path(path).unlink(missing_ok=True)
    writer = osmium.SimpleWriter(str(path))
    nodes, ways = [], []

    def way(number: int, points: list, tags: dict, ring: bool = False) -> None:
        refs = []
        for p in points:
            nodes.append(p)
            refs.append(len(nodes))
        ways.append((number, refs + refs[:1] if ring else refs, tags))
    way(1, [(11.05, -1.58), (11.05, 0.0)], {"waterway": "river", "name": "Great"})
    way(2, [(11.05, 0.0), (11.1, 1.68)], {"waterway": "river", "name": "Great"})
    way(3, [(11.2, 0.3), (11.05, 0.35)], {"waterway": "river"})
    way(4, [(11.6, 0.3), (11.7, 0.35)], {"waterway": "river", "intermittent": "yes"})
    way(5, [(11.05, 0.05), (11.25, 0.05)], {"waterway": "canal"})
    way(6, [(11.25, 0.05), (11.26, 0.06)], {"waterway": "canal"})
    way(7, [(11.6, -0.5), (11.7, -0.5), (11.7, -0.4), (11.6, -0.4)], {"natural": "water"}, ring=True)
    way(8, [(11.6, -0.6), (11.601, -0.6), (11.601, -0.599)], {"natural": "water"}, ring=True)
    way(9, [(11.5, -1.5), (11.5, 1.5)], {"boundary": "administrative", "admin_level": "2"})
    if coast:
        way(10, [(10.9, 2.0), (10.9, 0.0), (10.9, -2.0)], {"natural": "coastline"})
    for i, (lon, lat) in enumerate(nodes):
        writer.add_node(osmium.osm.mutable.Node(id=i + 1, location=(lon, lat), version=1))
    for number, refs, tags in ways:
        writer.add_way(osmium.osm.mutable.Way(id=number, nodes=refs, tags=tags, version=1))
    writer.add_relation(osmium.osm.mutable.Relation(id=1, members=[("w", 1, "main_stream"), ("w", 2, "")], tags={"type": "waterway", "waterway": "river"}, version=1))
    writer.close()
    return Path(path)


def units(folder: Path, level: int = 1, licence: str = "CC BY 4.0", source: str = "Test Survey", year: int = 2017, osm: bool = False) -> dict:
    """A file of shapes as geoBoundaries packs it: two shapes with one common line that is not straight."""
    import zipfile

    middle = [[11.35 + 0.01 * (i % 2), -0.3 + 0.07 * i] for i in range(11)]
    west = [[11.1, -0.3], *middle, [11.1, 0.4], [11.1, -0.3]]
    east = [[11.6, 0.4], *middle[::-1], [11.6, -0.3], [11.6, 0.4]]
    features = [{"type": "Feature", "properties": {"shapeName": name, "shapeType": f"ADM{level}"}, "geometry": {"type": "Polygon", "coordinates": [ring]}} for name, ring in (("West Shape", west), ("East Shape", east))]
    Path(folder).mkdir(parents=True, exist_ok=True)
    path = Path(folder) / f"geoBoundaries-TST-ADM{level}-all.zip"
    with zipfile.ZipFile(path, "w") as z:
        z.writestr(f"geoBoundaries-TST-ADM{level}.geojson", json.dumps({"type": "FeatureCollection", "features": features}))
        z.writestr(f"geoBoundaries-TST-ADM{level}_simplified.geojson", "not to be read")
    return {"path": str(path), "file": f"geoBoundaries-TST-ADM{level}", "iso": "TST", "level": level, "year": year, "source": f"geoBoundaries TST ADM{level}: {source}", "licence": licence, "credit": f"geoBoundaries; {source}; {licence}", "osm": osm}


def world(folder: Path, **more) -> dict:
    """The plan of Testland with all its files."""
    folder = Path(folder)
    styles = json.loads((Path(__file__).resolve().parents[3] / "fixture" / "site" / "map-styles.json").read_text(encoding="utf-8"))
    squares = []
    for lat in (-2, -1, 0, 1):
        for lon in (10, 11, 12):
            if (lat, lon) in ((-1, 10), (0, 12)):      # the shore, and land in the east
                continue
            metres = 90 if lat == -1 and lon == 12 else 30
            squares.append({"path": str(heights(folder / "dem", lat, lon, metres, cells=360 if metres == 30 else 120)), "metres": metres,
                            "square": f"{'N' if lat >= 0 else 'S'}{abs(lat):02d} E{lon:03d}"})
    root = folder / "museum"
    root.mkdir(exist_ok=True)
    value = {
        "v": 1, "country": "testland", "root": str(root), "on": "2026-12-27", "layers": ["heights", "cover", "osm", "natural-earth", "units"], "part": False,
        "frame": FRAME, "country_frame": COUNTRY, "zooms": [7, 12], "detail_tiles": 9, "cells": {"30": 360, "90": 120}, "heights": squares,
        "cover": [{"path": str(cover(folder / "cover", lat, 9)), "tile": ""} for lat in (-3, 0)],
        "osm": {"path": str(extract(folder / "testland.osm.pbf")), "sha256": "a" * 64, "bytes": 1, "planet": "2026-12-21", "box": OSM_BOX},
        "natural_earth": natural_earth(folder / "ne"), "units": [units(folder / "units")], "overlays": [], "pairs": [{"shape": "West Shape", "place": "Q1"}],
        "colours": {"light": styles["light"], "dark": styles["dark"]}, "notes": ["A made-up sentence."],
        "archives": {"light": "light-20261227.pmtiles", "dark": "dark-20261227.pmtiles"}, "credits": {"land": CREDIT, "locator": "Made with Natural Earth."},
    }
    return {**value, **more}


def frames(root: Path) -> None:
    """The frames of the made-up museum: an overlay names a section of them."""
    file = Path(root) / "docs/engineering/05-editorial-frames.md"
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text("# Frames\n\n## 1. The labels\n\n## 2. The frames\n\n| Subject | Kind |\n|---|---|\n| **East Test** | A |\n\n## 3. The rest\n\n| West Test | B |\n", encoding="utf-8")
