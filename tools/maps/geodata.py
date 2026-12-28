"""The readers that the map tools share: the plan of inputs.ts, the squares of heights, Natural Earth and OpenStreetMap.

build-basemap.py, build-geo.py, build-locator.py and heights.py import this module (contracts/maps.md). It reads
`<work>/inputs.json` and the files that the plan names, and nothing else: which file may be used, by its licence and its hash,
is decided in inputs.ts alone. It writes nothing beside the work folder.
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
import zipfile
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from raw_guard import outside_raw  # noqa: E402

PLAN = 1  # the version of inputs.json that these tools read


def read_json(path: Path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def read_plan(work: Path) -> dict:
    """The plan of inputs.ts. Without one nothing is drawn: no tool looks for files by itself."""
    path = Path(work) / "inputs.json"
    if not path.is_file():
        raise SystemExit(f"{path} is not there: run tools/maps/inputs.ts first, and see what it says")
    plan = read_json(path)
    if plan.get("v") != PLAN:
        raise SystemExit(f"{path} has the version {plan.get('v')}, and this tool reads {PLAN}: run tools/maps/inputs.ts again")
    outside_raw(work, plan.get("raw"))
    outside_raw(plan.get("root", work), plan.get("raw"))
    return plan


def work_folder(named: Path | None) -> Path:
    """The folder with inputs.json: --work, or the work folder of the museum (MUSEUM_WORK, as in tools/lib/paths.ts)."""
    if named is None:
        slug = read_json(Path(os.environ.get("MUSEUM_ROOT", ".")) / "museum.json")["country"]["slug"]
        named = Path(os.environ.get("MUSEUM_WORK") or f"/Volumes/country-build/work/{slug}")
    outside_raw(named)
    return Path(named).resolve()


# ----------------------------------------------------------------------------------------------------------
# The squares of heights (Copernicus DEM; contracts/maps.md, section 2.1)
# ----------------------------------------------------------------------------------------------------------

SQUARE_FILE = re.compile(r"^Copernicus_DSM_COG_(10|30)_([NS])(\d\d)_00_([EW])(\d{3})_00_DEM\.tif$")
METRES = {"10": 30, "30": 90}  # the name counts in tenths of an arc second: 10 is 30 m, 30 is 90 m


def square_of_file(name: str) -> tuple[int, int, int]:
    """South, west and the size of the cells in metres, from the name of a file. The name gives the south-west corner."""
    m = SQUARE_FILE.match(name)
    if not m:
        raise SystemExit(f"{name}: this is no name of a square of heights")
    lat, lon = int(m[3]) * (1 if m[2] == "N" else -1), int(m[5]) * (1 if m[4] == "E" else -1)
    return lat, lon, METRES[m[1]]


def square_name(lat: int, lon: int) -> str:
    """The name of a square by its south-west corner: "N34 E038", "S02 E109"."""
    return f"{'N' if lat >= 0 else 'S'}{abs(lat):02d} {'E' if lon >= 0 else 'W'}{abs(lon):03d}"


@dataclass(frozen=True)
class Square:
    lat: int
    lon: int
    metres: int
    path: Path

    @property
    def name(self) -> str:
        return square_name(self.lat, self.lon)


@dataclass(frozen=True)
class Raster:
    """Where the cells of a square lie: the outer corner in the north-west, the size of a cell in degrees, the cells of a side."""
    west: float
    north: float
    cell: float
    rows: int

    def row_col(self, lat: float, lon: float) -> tuple[int, int]:
        return math.floor((self.north - lat) / self.cell), math.floor((lon - self.west) / self.cell)

    def holds(self, lat: float, lon: float) -> bool:
        r, c = self.row_col(lat, lon)
        return 0 <= r < self.rows and 0 <= c < self.rows


@dataclass(frozen=True)
class Around:
    """The cells round a point: `values` has NaN where a cell has no value or no square."""
    values: np.ndarray
    square: str
    cell: int


class Heights:
    """The one reader of the squares. A square of 90 m counts only where no square of 30 m has the same corner."""

    def __init__(self, plan: dict):
        self.cells = {int(k): int(v) for k, v in plan["cells"].items()}
        self.squares: dict[tuple[int, int], Square] = {}
        for row in plan["heights"]:
            path = Path(row["path"])
            lat, lon, metres = square_of_file(path.name)
            old = self.squares.get((lat, lon))
            if old is None or metres < old.metres:
                self.squares[(lat, lon)] = Square(lat, lon, metres, path)
        self._rasters: dict[tuple[int, int], Raster] = {}
        self._open: OrderedDict = OrderedDict()
        self._read: OrderedDict = OrderedDict()

    def close(self) -> None:
        for ds in self._open.values():
            ds.close()
        self._open.clear()
        self._read.clear()

    def _dataset(self, square: Square):
        import rasterio

        key = (square.lat, square.lon)
        if key not in self._open:
            if not square.path.is_file():
                raise SystemExit(f"{square.path} is not there: run tools/maps/inputs.ts again")
            self._open[key] = rasterio.open(square.path)
            while len(self._open) > 16:
                self._open.popitem(last=False)[1].close()
        self._open.move_to_end(key)
        return self._open[key]

    def raster(self, square: Square) -> Raster:
        """The place of the cells of a square. The size in the name is compared with the raster, and so is the corner."""
        key = (square.lat, square.lon)
        if key not in self._rasters:
            ds = self._dataset(square)
            want = self.cells[square.metres]
            if ds.width != want or ds.height != want:
                raise SystemExit(f"{square.path.name}: the name says {square.metres} m, which is {want} x {want} cells, and the raster has {ds.width} x {ds.height}")
            t = ds.transform
            if abs(t.a - 1 / want) > 1e-9 or abs(t.e + 1 / want) > 1e-9 or abs(t.c - square.lon) > t.a or abs(t.f - square.lat - 1) > t.a:
                raise SystemExit(f"{square.path.name}: the raster does not lie where its name says (its corner is {t.f:.4f}, {t.c:.4f})")
            self._rasters[key] = Raster(t.c, t.f, 1 / want, want)
        return self._rasters[key]

    def at(self, lat: float, lon: float) -> Square | None:
        """The square whose raster holds a point. The rasters lie half a cell off the whole degrees, so a neighbour can hold it."""
        y, x = math.floor(lat), math.floor(lon)
        for key in ((y, x), (y - 1, x), (y, x + 1), (y - 1, x + 1), (y + 1, x), (y, x - 1)):
            square = self.squares.get(key)
            if square and self.raster(square).holds(lat, lon):
                return square
        return None

    def _plain(self, data: np.ndarray, nodata) -> np.ndarray:
        out = data.astype(np.float32)
        out[~np.isfinite(out) | (out < -1000) | (out > 9000)] = np.nan
        if nodata is not None and not math.isnan(nodata):
            out[data == nodata] = np.nan
        return out

    def read(self, square: Square) -> np.ndarray:
        """All cells of a square in metres; NaN where there is no value. The last few squares stay in memory."""
        key = (square.lat, square.lon)
        if key not in self._read:
            self.raster(square)
            ds = self._dataset(square)
            self._read[key] = self._plain(ds.read(1), ds.nodata)
            while len(self._read) > 4:
                self._read.popitem(last=False)
        self._read.move_to_end(key)
        return self._read[key]

    def around(self, lat: float, lon: float, steps: int = 1) -> Around | None:
        """The cells round a point, `steps` to each side, in the cells of the square that holds the point. A cell over the edge is
        read from the square next to it. None: no square holds the point."""
        from rasterio.windows import Window

        home = self.at(lat, lon)
        if home is None:
            return None
        raster = self.raster(home)
        row, col = raster.row_col(lat, lon)
        n = 2 * steps + 1
        out = np.full((n, n), np.nan, np.float32)
        for j in range(n):
            for i in range(n):
                r, c = row + j - steps, col + i - steps
                square, rr, cc = home, r, c
                if not (0 <= r < raster.rows and 0 <= c < raster.rows):
                    y, x = raster.north - (r + 0.5) * raster.cell, raster.west + (c + 0.5) * raster.cell
                    square = self.at(y, x)
                    if square is None:
                        continue
                    rr, cc = self.raster(square).row_col(y, x)
                ds = self._dataset(square)
                out[j, i] = self._plain(ds.read(1, window=Window(cc, rr, 1, 1)), ds.nodata)[0, 0]
        return Around(out, home.name, home.metres)

    def sample(self, lats: np.ndarray, lons: np.ndarray) -> np.ndarray:
        """The heights at many points that lie near each other; NaN where no square or no value is."""
        out = np.full(lats.shape, np.nan, np.float32)
        for k in np.ndindex(lats.shape):
            square = self.at(float(lats[k]), float(lons[k]))
            if square:
                out[k] = self.read(square)[self.raster(square).row_col(float(lats[k]), float(lons[k]))]
        return out

    def as_fine(self, square: Square) -> tuple[np.ndarray, Raster]:
        """A square of 90 m on the grid of the squares of 30 m, bilinear. One row of cells of each neighbour goes into the
        interpolation, so that the shading, which is computed after the squares are joined, has no seam. No neighbour is changed."""
        coarse = self.raster(square)
        n = coarse.rows
        field = np.full((n + 2, n + 2), np.nan, np.float32)
        field[1:-1, 1:-1] = self.read(square)
        lats = coarse.north - (np.arange(-1, n + 1) + 0.5) * coarse.cell
        lons = coarse.west + (np.arange(-1, n + 1) + 0.5) * coarse.cell
        for side in (0, n + 1):
            field[side, :] = self.sample(np.full(n + 2, lats[side]), lons)
            field[:, side] = self.sample(lats, np.full(n + 2, lons[side]))
        # Where there is no neighbour the edge of the square goes on.
        for edge, inner in ((0, 1), (n + 1, n)):
            field[edge, :] = np.where(np.isnan(field[edge, :]), field[inner, :], field[edge, :])
            field[:, edge] = np.where(np.isnan(field[:, edge]), field[:, inner], field[:, edge])
        field = np.nan_to_num(field, nan=0.0)
        rows = self.cells[30]
        cell = 1 / rows
        # The outer corner lies the same share of a cell off the whole degree in both sets.
        west = square.lon + (coarse.west - square.lon) / coarse.cell * cell
        north = square.lat + 1 + (coarse.north - square.lat - 1) / coarse.cell * cell
        fine = Raster(west, north, cell, rows)
        y = (coarse.north - (north - (np.arange(rows) + 0.5) * cell)) / coarse.cell + 0.5
        x = ((west + (np.arange(rows) + 0.5) * cell) - coarse.west) / coarse.cell + 0.5
        y0, x0 = np.clip(np.floor(y).astype(int), 0, n), np.clip(np.floor(x).astype(int), 0, n)
        fy, fx = (y - y0).astype(np.float32)[:, None], (x - x0).astype(np.float32)[None, :]
        top = field[y0][:, x0] * (1 - fx) + field[y0][:, x0 + 1] * fx
        low = field[y0 + 1][:, x0] * (1 - fx) + field[y0 + 1][:, x0 + 1] * fx
        return top * (1 - fy) + low * fy, fine


# ----------------------------------------------------------------------------------------------------------
# The land cover, Natural Earth and the shapes of the units
# ----------------------------------------------------------------------------------------------------------

COVER_FILE = re.compile(r"^ESA_WorldCover_10m_2021_v200_([NS])(\d\d)([EW])(\d{3})_Map\.tif$")


def cover_corner(name: str) -> tuple[int, int]:
    """South and west of a tile of land cover, three degrees by three, from its name."""
    m = COVER_FILE.match(name)
    if not m:
        raise SystemExit(f"{name}: this is no name of a tile of land cover")
    return int(m[2]) * (1 if m[1] == "N" else -1), int(m[4]) * (1 if m[3] == "E" else -1)


MOST_UNPACKED = {"layer": 200 * 2 ** 20, "shapes": 600 * 2 ** 20}  # the largest true files have 9 MB and about 170 MB


def small_enough(entry: zipfile.ZipInfo, most: int) -> zipfile.ZipInfo:
    """The entry of an archive, when it may be unpacked. The module reads no more bytes than the entry names."""
    if entry.file_size > most:
        raise SystemExit(f"{entry.filename}: {entry.file_size:,} bytes when it is unpacked, and the most is {most:,}")
    return entry


def read_layer(archive: Path, work: Path) -> list[tuple[dict, object]]:
    """The rows of one archive of Natural Earth: (attributes, shapely geometry)."""
    import shapefile
    from shapely.geometry import shape

    archive = Path(archive)
    folder = Path(work) / "sources" / "natural-earth"
    layer = folder / archive.stem
    folder.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as z:
        for name in z.namelist():
            if "/" not in name and name.startswith(archive.stem + "."):
                z.extract(small_enough(z.getinfo(name), MOST_UNPACKED["layer"]), folder)
    out = []
    with shapefile.Reader(str(layer) + ".shp", encoding="utf-8") as reader:
        fields = [f[0] for f in reader.fields[1:]]
        for item in reader.iterShapeRecords():
            if item.shape.shapeType:
                out.append((dict(zip(fields, item.record)), shape(item.shape.__geo_interface__)))
    return out


def land_of(plan: dict, work: Path, frame):
    """The land of a frame as one shape, without a line between two countries: no border comes out of it. Where the shapes of two
    countries do not meet, as round Bir Tawil and Halaib, whose state is not settled, the slit between them is land and no water."""
    import shapely
    from shapely.geometry import box

    cut = box(*frame)
    rows = read_layer(plan["natural_earth"]["countries"]["path"], work)
    # The rows are joined in a wider box and cut afterwards, so that a slit that the frame cuts is closed too.
    wide = box(frame[0] - 1, frame[1] - 1, frame[2] + 1, frame[3] + 1)
    land = shapely.union_all([shapely.make_valid(g).intersection(wide) for _, g in rows if g.intersects(wide)])
    slits = [hole for part in getattr(land, "geoms", [land]) if part.geom_type == "Polygon" for hole in map(shapely.Polygon, part.interiors) if is_slit(hole)]
    return shapely.union_all([land, *slits]).intersection(cut)


SLIT_M = 500  # the slits of the file are 53 to 376 m wide at their widest spot; its only true hole is the Caspian Sea


def is_slit(hole) -> bool:
    """Whether no circle of SLIT_M across fits into a hole in the land."""
    import shapely

    lat = math.radians((hole.bounds[1] + hole.bounds[3]) / 2)
    flat = shapely.transform(hole, lambda c: c * [111_195 * math.cos(lat), 111_195])
    return flat.buffer(-SLIT_M / 2).is_empty


def lines_in(geom) -> list[list[list[float]]]:
    """The lines of a geometry as lists of points."""
    return [[list(c[:2]) for c in part.coords] for part in getattr(geom, "geoms", [geom]) if part.geom_type == "LineString" and len(part.coords) > 1]


def rivers_of(plan: dict, work: Path, area, most_rank: int = 6) -> list[list[list[float]]]:
    """The rivers of Natural Earth inside an area, the great ones first by its own rank."""
    out = []
    for at, geom in read_layer(plan["natural_earth"]["rivers"]["path"], work):
        if at.get("scalerank", 9) <= most_rank and geom.intersects(area):
            out += lines_in(geom.intersection(area))
    return out


def shapes_of(row: dict) -> tuple[list, list[str]]:
    """The shapes of a file of geoBoundaries, and their names as the file writes them. The names are keys: no page prints one."""
    import shapely
    from shapely.geometry import shape

    path = Path(row["path"])
    if path.suffix == ".geojson":
        if path.stat().st_size > MOST_UNPACKED["shapes"]:
            raise SystemExit(f"{row['file']}: the file of shapes is too large")
        data = read_json(path)
        if data.get("name") != f"geoBoundaries-{row['iso']}-ADM{row['level']}":
            raise SystemExit(f"{row['file']}: the shapes do not match the approved file")
        features = data["features"]
    else:
        with zipfile.ZipFile(row["path"]) as z:
            name = next((n for n in z.namelist() if n.endswith(f"-ADM{row['level']}.geojson") and not n.split("/")[-1].startswith(".")), None)
            if name is None:
                raise SystemExit(f"{row['file']}: the archive has no file of its shapes")
            features = json.loads(z.read(small_enough(z.getinfo(name), MOST_UNPACKED["shapes"])))["features"]
    return [shapely.make_valid(shape(f["geometry"])) for f in features], [str(f["properties"]["shapeName"]) for f in features]


# ----------------------------------------------------------------------------------------------------------
# OpenStreetMap: rivers, canals, lakes and the coast. Nothing else is read: no name, no road, no building, no border.
# ----------------------------------------------------------------------------------------------------------

GREAT_RIVER_KM = 150     # a relation of a waterway with at least this length in the extract is a great river
LONG_CANAL_KM = 5        # a canal with a relation, or a way of this length, is seen at zoom 8 already
LEAST_LAKE_KM2 = 0.05
DRY = ("intermittent", "seasonal")


def km_of(coords) -> float:
    a = np.radians(np.asarray(coords, np.float64))
    h = np.sin(np.diff(a[:, 1]) / 2) ** 2 + np.cos(a[:-1, 1]) * np.cos(a[1:, 1]) * np.sin(np.diff(a[:, 0]) / 2) ** 2
    return float((2 * 6371.0088 * np.arcsin(np.sqrt(h))).sum())


def km2_of(geom) -> float:
    lat = math.radians((geom.bounds[1] + geom.bounds[3]) / 2)
    return geom.area * 111.195 ** 2 * math.cos(lat)


def sea_of(coast: list, box_of_extract) -> list | None:
    """The sea inside the box, from the lines of the coast: the land lies on the left of each. None when no line crosses the box."""
    import shapely
    from shapely.geometry import LineString, Point

    lines = shapely.line_merge(shapely.union_all([LineString(c) for c in coast]).intersection(box_of_extract), directed=True) if coast else None
    if lines is None or lines.is_empty:
        return None
    parts = [g for g in getattr(lines, "geoms", [lines]) if g.geom_type == "LineString"]
    faces = list(shapely.get_parts(shapely.polygonize([shapely.union_all([*parts, box_of_extract.boundary])])))
    tree = shapely.STRtree(faces)
    votes = np.zeros(len(faces))
    for line in parts:
        c = np.asarray(line.coords)
        d = np.diff(c, axis=0)
        long = np.hypot(d[:, 0], d[:, 1])
        for k in np.argsort(-long, kind="stable")[:5]:
            if long[k] == 0:
                continue
            mid, left = (c[k] + c[k + 1]) / 2, np.array([-d[k, 1], d[k, 0]]) / long[k] * min(1e-6, long[k] / 4)
            for side, vote in ((left, 1.0), (-left, -1.0)):
                for i in tree.query(Point(mid + side), predicate="intersects"):
                    votes[i] += vote * long[k]
    return [f for f, v in zip(faces, votes) if v < 0]


def osm_water(plan: dict, work: Path) -> dict:
    """What the maps take from the extract: `lines` (class and points), `lakes` and `sea` (shapes; None when the box has no coast). It is
    read once and kept in the work folder under the hash of the extract."""
    import shapely
    from shapely.geometry import box

    row = plan["osm"]
    kept = Path(work) / "vectors" / f"osm-{row['sha256'][:12]}.json"
    if not kept.exists():
        value = read_extract(row["path"], box(*row["box"]))
        kept.parent.mkdir(parents=True, exist_ok=True)
        part = kept.with_suffix(".part")
        part.write_text(json.dumps({**value, "lakes": [shapely.to_wkb(g, hex=True) for g in value["lakes"]],
                                    "sea": None if value["sea"] is None else [shapely.to_wkb(g, hex=True) for g in value["sea"]]}))
        part.replace(kept)
    found = read_json(kept)
    return {"lines": found["lines"], "lakes": [shapely.from_wkb(g) for g in found["lakes"]], "sea": None if found["sea"] is None else [shapely.from_wkb(g) for g in found["sea"]]}


def read_extract(path: str, cut) -> dict:
    import osmium
    from shapely import from_wkb
    from shapely.geometry import LineString

    ways: dict[int, tuple[str, list]] = {}
    relations: list[tuple[int, str, list[int]]] = []
    dry = lambda tags: any(tags.get(k) == "yes" for k in DRY)  # noqa: E731
    for obj in osmium.FileProcessor(path).with_locations().with_filter(osmium.filter.KeyFilter("waterway")):
        kind = obj.tags.get("waterway")
        if obj.is_way() and kind in ("river", "canal") and not dry(obj.tags):
            points = [(round(n.lon, 6), round(n.lat, 6)) for n in obj.nodes if n.location.valid()]
            if len(points) > 1:
                ways[obj.id] = (kind, points)
        elif obj.is_relation() and obj.tags.get("type") == "waterway":
            relations.append((obj.id, kind, [m.ref for m in obj.members if m.type == "w" and m.role != "side_stream"]))
    length = {ref: km_of(points) for ref, (_, points) in ways.items()}
    great: set[int] = set()
    led: set[int] = set()
    for _, kind, members in relations:
        there = [m for m in members if m in ways]
        if kind == "canal":
            led.update(there)
        elif sum(length[m] for m in there) >= GREAT_RIVER_KM:
            great.update(there)
    lines = []
    for ref in sorted(ways):
        kind, points = ways[ref]
        name = ("river_main" if ref in great else "river") if kind == "river" else ("canal_main" if ref in led or length[ref] >= LONG_CANAL_KM else "canal")
        lines += [{"class": name, "coords": c} for c in lines_in(LineString(points).intersection(cut))]

    lakes, coast = [], []
    make = osmium.geom.WKBFactory()
    for obj in osmium.FileProcessor(path).with_areas(osmium.filter.KeyFilter("natural")).with_filter(osmium.filter.KeyFilter("natural")):
        kind = obj.tags.get("natural")
        if kind == "coastline" and obj.is_way():
            points = [(n.lon, n.lat) for n in obj.nodes if n.location.valid()]
            if len(points) > 1:
                coast.append(points)
        elif kind == "water" and obj.is_area() and not dry(obj.tags):
            try:
                shape = from_wkb(bytes.fromhex(make.create_multipolygon(obj)))
            except RuntimeError:  # a ring that is not closed at the edge of the extract
                continue
            if km2_of(shape) >= LEAST_LAKE_KM2:
                lakes.append(shape)
    return {"lines": lines, "lakes": sorted(lakes, key=lambda g: (-g.area, g.bounds)), "sea": sea_of(coast, cut)}
