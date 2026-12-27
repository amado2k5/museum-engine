"""The readers that the map tools share: the plan of inputs.ts, the squares of heights, Natural Earth and OpenStreetMap.

build-basemap.py, build-geo.py, build-locator.py and heights.py import this module (contracts/maps.md). It reads
`<work>/inputs.json` and the files that the plan names, and nothing else: which file may be used, by its licence and its hash,
is decided in inputs.ts alone. It writes nothing beside the work folder. The pattern is the map of the Egypt museum.
"""
from __future__ import annotations

import json
import math
import re
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path

import numpy as np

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
    return plan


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
