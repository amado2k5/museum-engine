# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "numpy==2.5.3",
#   "scipy==1.18.1",
#   "rasterio==1.5.2",
#   "pillow==12.3.0",
#   "pmtiles==3.8.2",
#   "shapely==2.2.0",
#   "osmium==4.4.0",
#   "pyshp==3.1.6",
# ]
# ///
"""Draw the land under the map of a museum in its two themes, and pack each as one PMTiles archive (contracts/maps.md, section 4).

    node .engine/tools/maps/inputs.ts --work <work>
    uv run .engine/tools/maps/build-basemap.py --work <work> --out <folder of the archives>

It reads <work>/inputs.json, the plan of inputs.ts, and only the files that the plan names. The colours are those of
site/map-styles.json, which inputs.ts has checked: this tool has none of its own. There is no name, no border, no road and no point.
The pattern is the live map of the Egypt museum (tools/maps/ there).

Stages (run all, or name some with --stages):

  sources    the squares of heights and the tiles of land cover as two virtual mosaics; squares of 90 m on the grid of 30 m
  mosaic     heights: mosaic, warp to Web Mercator at zoom 10, halve down to the first zoom
  landcover  land cover: the share of crops, scrub, built land, water and wetland in each pixel, and the list of the tiles of
             zooms 11 and 12 (where people live)
  hillshade  the shading of the relief at every zoom
  water      rivers and canals of OpenStreetMap; sea and coast; the tint of the depth of the water
  tiles      compose both themes and write the tiles as WebP files
  pack       pack the tiles of each theme as one PMTiles archive and write the report

Every stage reads the output of the stages before it from the work folder, so a stage can be run again alone. When the plan has
changed, all are run again. Put the work folder on the Mac's own disk: the intermediate rasters are large. At most 4 processes.

With --zooms or --bbox, or with a plan of some layers alone, the build is a trial: its files carry the suffix "-trial".
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import os
import sys
import time
import zipfile
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, wait
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import geodata  # noqa: E402

# ----------------------------------------------------------------------------------------------------------
# The map: frame, zooms, size of a tile
# ----------------------------------------------------------------------------------------------------------

HI_ZOOM = 12
BASE_ZOOM = 10   # every tile down to zoom 10 is drawn; zooms 11 and 12 only where people live
TILE = 512       # pixels on a side
BLOCK = 4        # a work block is 4 x 4 tiles of zoom 10
FADE_DEGREES = 0.35  # relief and land cover fade to flat over this distance beside a square that is not there
# At the edge of the frame the whole map fades to the background over this distance, in degrees of latitude. A degree of
# longitude counts as `lon_scale` degrees of latitude (the middle of the frame).
OUTER_FADE = 1.2
# A tile of zoom 12 is drawn when at least this share of its area is crops or built land.
HI_THRESHOLD = 0.004
EARTH_RADIUS = 6378137.0
ORIGIN = math.pi * EARTH_RADIUS
LAYERS = ("cult", "scrub", "built", "water", "wet")
# The classes of ESA WorldCover behind each layer. 0 is "no data": inside a tile it is open sea. 255 stands where there is no tile.
CLASSES = {"cult": (40,), "scrub": (10, 20, 30, 100), "built": (50,), "water": (80, 0), "wet": (90, 95)}
NO_COVER = 255
THEMES = ("light", "dark")
WEBP_QUALITY = 80


class Map:
    """What the plan says of this map. Each worker process reads it for itself."""
    plan: dict = {}
    frame = (0.0, 0.0, 1.0, 1.0)     # west, south, east, north
    first_zoom, last_zoom = 4, 12
    lon_scale = 1.0
    flat_heights: list = []          # squares of the frame without a file, on land: west, south, east, north
    flat_cover: list = []            # the same for the land cover


def configure(work: Path) -> None:
    plan = geodata.read_plan(work)
    Map.plan = plan
    Map.frame = tuple(plan["frame"])
    Map.first_zoom, Map.last_zoom = plan["zooms"]
    Map.lon_scale = max(0.2, math.cos(math.radians((Map.frame[1] + Map.frame[3]) / 2)))
    gaps = work / "sources/gaps.json"
    if gaps.exists():
        found = geodata.read_json(gaps)
        Map.flat_heights = [tuple(x) for x in found["flat_heights"]]
        Map.flat_cover = [tuple(x) for x in found["flat_cover"]]


def fingerprint(plan: dict, stage: str = "sources") -> str:
    """What the files of a stage rest on. The day in the names of the archives is no part of it; the tiles rest on the colours and the
    credits too."""
    left = ("on", "archives", "notes", "raw", "pairs", "overlays", *(() if stage in ("tiles", "pack") else ("colours", "credits")))
    kept = {k: v for k, v in plan.items() if k not in left}
    return hashlib.sha256(json.dumps(kept, sort_keys=True).encode()).hexdigest()


def resolution(z: int) -> float:
    """Web Mercator metres per pixel at zoom z."""
    return 2 * ORIGIN / (TILE * 2 ** z)


def tile_x(lon: float, z: int) -> float:
    return (lon + 180.0) / 360.0 * 2 ** z


def tile_y(lat: float, z: int) -> float:
    return (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * 2 ** z


def mercator(lon, lat):
    """Longitude and latitude in degrees to Web Mercator metres. Works on numbers and arrays."""
    x = np.asarray(lon, dtype=np.float64) * (ORIGIN / 180.0)
    y = np.log(np.tan((90.0 + np.asarray(lat, dtype=np.float64)) * (math.pi / 360.0))) * EARTH_RADIUS
    return x, y


def latitude_of(my):
    """Web Mercator y in metres to latitude in degrees."""
    return np.degrees(np.arctan(np.sinh(np.asarray(my, dtype=np.float64) / EARTH_RADIUS)))


def longitude_of(mx):
    return np.asarray(mx, dtype=np.float64) * (180.0 / ORIGIN)


class Grid:
    """The raster of one zoom: a whole number of tiles that covers the frame."""

    def __init__(self, z: int):
        bx0 = math.floor(tile_x(Map.frame[0], BASE_ZOOM))
        bx1 = math.ceil(tile_x(Map.frame[2], BASE_ZOOM))
        by0 = math.floor(tile_y(Map.frame[3], BASE_ZOOM))
        by1 = math.ceil(tile_y(Map.frame[1], BASE_ZOOM))
        self.z = z
        if z >= BASE_ZOOM:
            f = 2 ** (z - BASE_ZOOM)
            self.x0, self.y0, self.x1, self.y1 = bx0 * f, by0 * f, bx1 * f, by1 * f
            self.window = (0, 0, (bx1 - bx0) * f * TILE, (by1 - by0) * f * TILE)
        else:
            f = 2 ** (BASE_ZOOM - z)
            self.x0, self.y0 = bx0 // f, by0 // f
            self.x1, self.y1 = -(-bx1 // f), -(-by1 // f)
            # The part of this grid that the zoom 10 data covers: left, top, width, height in pixels.
            self.window = (bx0 * TILE // f - self.x0 * TILE, by0 * TILE // f - self.y0 * TILE,
                           (bx1 - bx0) * TILE // f, (by1 - by0) * TILE // f)
        self.nx, self.ny = self.x1 - self.x0, self.y1 - self.y0
        self.shape = (self.ny * TILE, self.nx * TILE)
        self.res = resolution(z)
        self.left = -ORIGIN + self.x0 * TILE * self.res
        self.top = ORIGIN - self.y0 * TILE * self.res

    def transform(self, px: int = 0, py: int = 0):
        from affine import Affine
        return Affine(self.res, 0, self.left + px * self.res, 0, -self.res, self.top - py * self.res)

    def pixel_x(self, lon: float) -> float:
        return (float(mercator(lon, 0)[0]) - self.left) / self.res

    def pixel_y(self, lat: float) -> float:
        return (self.top - float(mercator(0, lat)[1])) / self.res

    def rect(self, west: float, south: float, east: float, north: float) -> tuple[slice, slice]:
        """The pixels of a rectangle of degrees in this grid. Two rectangles that touch share no pixel and leave none out."""
        def clip(v: float, most: int) -> int:
            return max(0, min(most, round(v)))
        return (slice(clip(self.pixel_y(north), self.shape[0]), clip(self.pixel_y(south), self.shape[0])),
                slice(clip(self.pixel_x(west), self.shape[1]), clip(self.pixel_x(east), self.shape[1])))


def blocks() -> list[tuple[int, int, int, int]]:
    """Work blocks as rectangles of zoom 10 tiles relative to the grid: (tx, ty, ntx, nty)."""
    g = Grid(BASE_ZOOM)
    out = []
    for ty in range(0, g.ny, BLOCK):
        for tx in range(0, g.nx, BLOCK):
            out.append((tx, ty, min(BLOCK, g.nx - tx), min(BLOCK, g.ny - ty)))
    return out


def tile_in_frame(z: int, x: int, y: int) -> bool:
    """True when a tile touches the frame. Other tiles would hold the background colour only."""
    return (x + 1 > tile_x(Map.frame[0], z) and x < tile_x(Map.frame[2], z)
            and y + 1 > tile_y(Map.frame[3], z) and y < tile_y(Map.frame[1], z))


def block_lonlat(block: tuple[int, int, int, int]) -> tuple[float, float, float, float]:
    """West, south, east, north of a block in degrees."""
    g = Grid(BASE_ZOOM)
    tx, ty, ntx, nty = block
    west = g.left + tx * TILE * g.res
    east = west + ntx * TILE * g.res
    north = g.top - ty * TILE * g.res
    south = north - nty * TILE * g.res
    return (float(longitude_of(west)), float(latitude_of(south)), float(longitude_of(east)),
            float(latitude_of(north)))


# ----------------------------------------------------------------------------------------------------------
# The store: intermediate rasters as compressed files, always written in one piece
# ----------------------------------------------------------------------------------------------------------
# Sparse files, memory mapping and many small writes are slow on a busy drive. So a raster of zooms up to 10 is one compressed
# file, written once by the main process; the data of zooms 11 and 12 is one compressed file for each work block.

def layer_path(work: Path, layer: str, z: int) -> Path:
    return work / "layers" / f"{layer}-z{z:02d}.npz"


def write_npz(path: Path, arrays: dict[str, np.ndarray]) -> None:
    """Write arrays to one zip file with fast compression, through a temporary name."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(".part")
    with zipfile.ZipFile(part, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as archive:
        for name, data in arrays.items():
            with archive.open(name + ".npy", "w", force_zip64=True) as handle:
                np.lib.format.write_array(handle, np.ascontiguousarray(data), allow_pickle=False)
    part.replace(path)


def save_layer(work: Path, layer: str, z: int, data: np.ndarray) -> None:
    write_npz(layer_path(work, layer, z), {"data": data})


def load_layer(work: Path, layer: str, z: int) -> np.ndarray:
    path = layer_path(work, layer, z)
    if not path.exists():
        raise SystemExit(f"{path} is missing: run the stage that makes it first")
    with np.load(path) as archive:
        return archive["data"]


def save_elevation(work: Path, z: int, metres: np.ndarray) -> None:
    """Elevation is kept in decimetres as 16-bit integers: it compresses far better than floating point."""
    save_layer(work, "dem", z, np.clip(np.rint(metres * 10.0), -32768, 32767).astype(np.int16))


def load_elevation(work: Path, z: int) -> np.ndarray:
    return load_layer(work, "dem", z).astype(np.float32) / np.float32(10.0)


def hi_path(work: Path, kind: str, z: int, block: tuple[int, int, int, int]) -> Path:
    """The file of one work block at zoom 11 or 12. `kind` is "landcover" or "shade"."""
    return work / "hi" / f"{kind}-z{z}-{block[0]:02d}-{block[1]:02d}.npz"


def halve(a: np.ndarray) -> np.ndarray:
    """Mean of each 2 x 2 group of pixels, in the type of the input."""
    h, w = a.shape
    if a.dtype == np.uint8:
        s = a.reshape(h // 2, 2, w // 2, 2).astype(np.uint16).sum(axis=(1, 3))
        return ((s + 2) // 4).astype(np.uint8)
    return a.reshape(h // 2, 2, w // 2, 2).mean(axis=(1, 3), dtype=np.float32)


def write_pyramid(work: Path, layer: str, data: np.ndarray, fill, save=None) -> None:
    """Save the zoom 10 raster of a layer and its halvings down to the first zoom. Outside the data the value is
    `fill`."""
    save = save or (lambda z, a: save_layer(work, layer, z, a))
    save(BASE_ZOOM, data)
    for z in range(BASE_ZOOM - 1, Map.first_zoom - 1, -1):
        data = halve(data)
        g = Grid(z)
        out = np.full(g.shape, fill, data.dtype)
        left, top, width, height = g.window
        out[top:top + height, left:left + width] = data
        save(z, out)


def run_pool(work: Path, function, jobs, workers: int, label: str, total: int | None = None):
    """Run jobs in at most 4 worker processes. Yields each result as it is ready, in any order. `jobs` may
    be a generator: only a few jobs are held in memory at a time."""
    workers = max(1, min(4, workers))
    total = total if total is not None else len(jobs)
    start = time.time()
    done = 0
    step = max(1, total // 10) if total else 0
    with ProcessPoolExecutor(max_workers=workers, initializer=configure, initargs=(work,)) as pool:
        waiting = set()
        source = iter(jobs)
        while True:
            while len(waiting) < workers + 2:
                job = next(source, None)
                if job is None:
                    break
                waiting.add(pool.submit(function, job))
            if not waiting:
                break
            finished, waiting = wait(waiting, return_when=FIRST_COMPLETED)
            for future in finished:
                done += 1
                if step and (done % step == 0 or done == total):
                    print(f"    {label}: {done}/{total} in {time.time() - start:.0f} s", flush=True)
                yield future.result()


# ----------------------------------------------------------------------------------------------------------
# Stage: sources
# ----------------------------------------------------------------------------------------------------------

def write_vrt(path: Path, files: list[Path], data_type: str, nodata: int | None = None) -> dict:
    """Write a GDAL virtual mosaic of tiles that share one pixel size. Returns its bounds."""
    import rasterio

    infos = []
    for file in files:
        with rasterio.open(file) as ds:
            infos.append((file, ds.transform, ds.width, ds.height, ds.block_shapes[0]))
    px, py = infos[0][1].a, -infos[0][1].e
    for file, t, *_ in infos:
        if abs(t.a - px) > 1e-12 or abs(-t.e - py) > 1e-12:
            raise SystemExit(f"{file} has another pixel size than the first tile")
    west = min(t.c for _, t, *_ in infos)
    north = max(t.f for _, t, *_ in infos)
    east = max(t.c + w * px for _, t, w, _, _ in infos)
    south = min(t.f - h * py for _, t, _, h, _ in infos)
    xsize, ysize = round((east - west) / px), round((north - south) / py)
    rows = [
        f'<VRTDataset rasterXSize="{xsize}" rasterYSize="{ysize}">',
        '  <SRS>EPSG:4326</SRS>',
        f'  <GeoTransform>{west!r}, {px!r}, 0.0, {north!r}, 0.0, {-py!r}</GeoTransform>',
        f'  <VRTRasterBand dataType="{data_type}" band="1">',
        *([f'    <NoDataValue>{nodata}</NoDataValue>'] if nodata is not None else []),
    ]
    for file, t, w, h, block in infos:
        xoff, yoff = round((t.c - west) / px), round((north - t.f) / py)
        rows += [
            '    <SimpleSource>',
            f'      <SourceFilename relativeToVRT="0">{file}</SourceFilename>',
            '      <SourceBand>1</SourceBand>',
            f'      <SourceProperties RasterXSize="{w}" RasterYSize="{h}" DataType="{data_type}" '
            f'BlockXSize="{block[1]}" BlockYSize="{block[0]}"/>',
            f'      <SrcRect xOff="0" yOff="0" xSize="{w}" ySize="{h}"/>',
            f'      <DstRect xOff="{xoff}" yOff="{yoff}" xSize="{w}" ySize="{h}"/>',
            '    </SimpleSource>',
        ]
    rows += ['  </VRTRasterBand>', '</VRTDataset>', '']
    path.write_text("\n".join(rows))
    return {"files": len(files), "west": west, "south": south, "east": east, "north": north,
            "width": xsize, "height": ysize}


def write_square(path: Path, data: np.ndarray, raster: geodata.Raster) -> None:
    import rasterio
    from rasterio.transform import Affine

    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(path, "w", driver="GTiff", width=raster.rows, height=raster.rows, count=1, dtype="float32", crs="EPSG:4326", tiled=True, blockxsize=256,
                       blockysize=256, compress="deflate", transform=Affine(raster.cell, 0, raster.west, 0, -raster.cell, raster.north)) as ds:
        ds.write(data.astype(np.float32), 1)


def stage_sources(args) -> dict:
    """The mosaics, and what is not there. A square without a file is sea, or land abroad that the harvest does not have: beside that
    one the relief fades to flat land."""
    from shapely.geometry import box

    work, plan = args.work, Map.plan
    folder = work / "sources"
    folder.mkdir(parents=True, exist_ok=True)
    for old in (folder / "heights-90").glob("*.tif"):
        old.unlink()
    land = geodata.land_of(plan, work, Map.frame) if plan["natural_earth"] else None

    def is_land(square) -> bool:
        return land is None or land.intersection(square).area > 0.005 * square.area

    reader = geodata.Heights(plan)
    files, coarse = [], []
    for key in sorted(reader.squares):
        square = reader.squares[key]
        reader.raster(square)
        if square.metres == 90:
            data, raster = reader.as_fine(square)
            path = folder / "heights-90" / square.path.name
            write_square(path, data, raster)
            files.append(path)
            coarse.append(square.name)
        else:
            files.append(square.path)
    reader.close()
    west, south, east, north = Map.frame
    gaps = {"sea": [], "abroad": [], "inside": [], "flat_heights": [], "flat_cover": [], "cover_missing": []}
    if files:
        write_vrt(folder / "dem.vrt", files, "Float32")
        inner = box(*plan["country_frame"])
        for lat in range(math.floor(south), math.ceil(north)):
            for lon in range(math.floor(west), math.ceil(east)):
                if (lat, lon) in reader.squares:
                    continue
                square = box(lon, lat, lon + 1, lat + 1)
                if not is_land(square):
                    gaps["sea"].append(geodata.square_name(lat, lon))
                    continue
                gaps["inside" if square.intersection(inner).area > 0 else "abroad"].append(geodata.square_name(lat, lon))
                gaps["flat_heights"].append(square.bounds)
    if plan["cover"]:
        there = {geodata.cover_corner(Path(c["path"]).name): Path(c["path"]) for c in plan["cover"]}
        write_vrt(folder / "worldcover.vrt", [there[k] for k in sorted(there)], "Byte", NO_COVER)
        for lat in range(math.floor(south / 3) * 3, math.ceil(north), 3):
            for lon in range(math.floor(west / 3) * 3, math.ceil(east), 3):
                if (lat, lon) not in there:
                    gaps["flat_cover"].append(box(lon, lat, lon + 3, lat + 3).bounds)
                    if is_land(box(lon, lat, lon + 3, lat + 3).intersection(box(*Map.frame))):
                        gaps["cover_missing"].append(geodata.square_name(lat, lon))
    (folder / "gaps.json").write_text(json.dumps(gaps))
    configure(work)
    print(f"    squares of heights: {len(files)}, of them {len(coarse)} of 90 m; without a file: {len(gaps['sea'])} sea, {len(gaps['abroad'])} abroad, "
          f"{len(gaps['inside'])} on land inside the frame of the museum{': ' + ', '.join(gaps['inside']) if gaps['inside'] else ''}")
    print(f"    tiles of land cover: {len(plan['cover'])}; not there and on land: {', '.join(gaps['cover_missing']) or 'none'}", flush=True)
    return {"heights": len(files), "squares_90m": coarse, "cover": len(plan["cover"]), **{k: gaps[k] for k in ("sea", "abroad", "inside", "cover_missing")}}


# ----------------------------------------------------------------------------------------------------------
# Stage: mosaic (elevation)
# ----------------------------------------------------------------------------------------------------------

def gdal_env():
    import rasterio
    return rasterio.Env(GDAL_NUM_THREADS="1", GDAL_CACHEMAX=384, GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR")


def warp_elevation(work: Path, z: int, px: int, py: int, width: int, height: int, resampling: str) -> np.ndarray:
    """Elevation in metres on the grid of zoom z, for the pixel rectangle given."""
    import rasterio
    from rasterio.warp import Resampling, reproject

    out = np.zeros((height, width), np.float32)
    if not (work / "sources/dem.vrt").exists():
        return out
    with gdal_env(), rasterio.open(work / "sources/dem.vrt") as ds:
        reproject(rasterio.band(ds, 1), out, dst_transform=Grid(z).transform(px, py), dst_crs="EPSG:3857",
                  resampling=getattr(Resampling, resampling), num_threads=1)
    return out


def mosaic_block(job):
    work, block = job
    tx, ty, ntx, nty = block
    return block, warp_elevation(work, BASE_ZOOM, tx * TILE, ty * TILE, ntx * TILE, nty * TILE, "average")


def stage_mosaic(args) -> dict:
    dem = np.zeros(Grid(BASE_ZOOM).shape, np.float32)
    for (tx, ty, ntx, nty), data in run_pool(args.work, mosaic_block, [(args.work, b) for b in blocks()], args.workers,
                                             "elevation blocks"):
        dem[ty * TILE:(ty + nty) * TILE, tx * TILE:(tx + ntx) * TILE] = data
    write_pyramid(args.work, "dem", dem, 0.0, save=lambda z, a: save_elevation(args.work, z, a))
    return {"shape": list(dem.shape), "min_m": float(dem.min()), "max_m": float(dem.max())}


# ----------------------------------------------------------------------------------------------------------
# Stage: landcover
# ----------------------------------------------------------------------------------------------------------

def tile_masks(g: Grid) -> tuple[np.ndarray, np.ndarray]:
    """Two masks of the tiles of zoom 12. The first: the tile touches the country. That is the shape of `units` in the settings; a museum
    without one, or with one that OpenStreetMap drew, takes the box of `map.frame`, which says nothing about a border. The second: the
    whole tile has land cover."""
    import shapely
    from affine import Affine
    from rasterio.features import rasterize
    from shapely.geometry import box

    size = TILE * g.res
    transform = Affine(size, 0, g.left, 0, -size, g.top)
    shapes = [s for u in Map.plan["units"] if not u["osm"] for s in geodata.shapes_of(u)[0]]
    country = shapely.union_all(shapes).buffer(0.02) if shapes else box(*Map.plan["country_frame"])
    projected = shapely.transform(country, lambda c: np.column_stack(mercator(c[:, 0], c[:, 1])))
    allow = rasterize([(projected, 1)], out_shape=(g.ny, g.nx), transform=transform, all_touched=True, dtype=np.uint8).astype(bool)
    there = {geodata.cover_corner(Path(c["path"]).name) for c in Map.plan["cover"]}
    lons = longitude_of(g.left + np.arange(g.nx + 1) * size)
    lats = latitude_of(g.top - np.arange(g.ny + 1) * size)
    corner = np.array([[(math.floor(lat / 3) * 3, math.floor(lon / 3) * 3) in there for lon in lons] for lat in lats])
    return allow, corner[:-1, :-1] & corner[1:, :-1] & corner[:-1, 1:] & corner[1:, 1:]


def cover_rects() -> list[tuple[float, float, float, float]]:
    out = []
    for c in Map.plan["cover"]:
        lat, lon = geodata.cover_corner(Path(c["path"]).name)
        out.append((lon, lat, lon + 3, lat + 3))
    return out


def landcover_block(job):
    """Land cover fractions of one block at zooms 12, 11 and 10. Returns the cultivated and built shares per
    zoom 12 tile."""
    import rasterio
    from rasterio.warp import Resampling, reproject
    from rasterio.windows import from_bounds

    work, block, allow = job
    tx, ty, ntx, nty = block
    f = 2 ** (HI_ZOOM - BASE_ZOOM)
    west, south, east, north = block_lonlat(block)
    if not any(w < east and e > west and s < north and n > south for w, s, e, n in cover_rects()):
        empty = np.zeros((nty * f, ntx * f), np.float32)
        return block, np.zeros((len(LAYERS), nty * TILE, ntx * TILE), np.uint8), empty, empty
    g12 = Grid(HI_ZOOM)
    px, py, width, height = tx * f * TILE, ty * f * TILE, ntx * f * TILE, nty * f * TILE
    fractions = {}
    with gdal_env(), rasterio.open(work / "sources/worldcover.vrt") as ds:
        pad = 4 * ds.transform.a
        window = from_bounds(west - pad, south - pad, east + pad, north + pad, ds.transform)
        window = window.round_offsets().round_lengths().intersection(
            rasterio.windows.Window(0, 0, ds.width, ds.height))
        classes = ds.read(1, window=window)
        source_transform = ds.window_transform(window)
    present = np.flatnonzero(np.bincount(classes.ravel(), minlength=256))
    for layer in LAYERS:
        codes = [c for c in CLASSES[layer] if c in present]
        out = np.zeros((height, width), np.uint8)
        if codes:
            mask = classes == codes[0]
            for code in codes[1:]:
                mask |= classes == code
            source = mask.view(np.uint8) * np.uint8(255)
            with gdal_env():
                reproject(source, out, src_transform=source_transform, src_crs="EPSG:4326",
                          dst_transform=g12.transform(px, py), dst_crs="EPSG:3857",
                          resampling=Resampling.average, num_threads=1)
            del mask, source
        fractions[layer] = out
    del classes

    def tile_mean(a):
        return a.reshape(nty * f, TILE, ntx * f, TILE).mean(axis=(1, 3)) / 255.0

    cult, built = tile_mean(fractions["cult"]), tile_mean(fractions["built"])
    keep12 = allow & (cult + built >= HI_THRESHOLD)
    keep11 = keep12.reshape(nty * f // 2, 2, ntx * f // 2, 2).any(axis=(1, 3))
    stack12 = np.stack([fractions[layer] for layer in LAYERS])
    del fractions
    stack11 = np.stack([halve(a) for a in stack12])
    stack10 = np.stack([halve(a) for a in stack11])
    g11 = Grid(HI_ZOOM - 1)
    for z, grid, keep, stack, ox, oy in ((HI_ZOOM, g12, keep12, stack12, px, py),
                                         (HI_ZOOM - 1, g11, keep11, stack11, px // 2, py // 2)):
        path = hi_path(work, "landcover", z, block)
        path.unlink(missing_ok=True)
        if keep.any():
            write_npz(path, {
                f"{grid.x0 + ox // TILE + i}_{grid.y0 + oy // TILE + j}":
                    stack[:, j * TILE:(j + 1) * TILE, i * TILE:(i + 1) * TILE]
                for j, i in zip(*np.nonzero(keep))})
    return block, stack10, cult.astype(np.float32), built.astype(np.float32)


def stage_landcover(args) -> dict:
    work = args.work
    (work / "layers").mkdir(parents=True, exist_ok=True)
    allow, whole = tile_masks(Grid(12))
    allow &= whole
    for old in (work / "hi").glob("landcover-*.npz"):
        old.unlink()
    f = 2 ** (HI_ZOOM - BASE_ZOOM)
    jobs = []
    for block in blocks():
        tx, ty, ntx, nty = block
        jobs.append((work, block, allow[ty * f:(ty + nty) * f, tx * f:(tx + ntx) * f]))
    g10, g12 = Grid(BASE_ZOOM), Grid(HI_ZOOM)
    layers = np.zeros((len(LAYERS), *g10.shape), np.uint8)
    cult = np.zeros((g12.ny, g12.nx), np.float32)
    built = np.zeros((g12.ny, g12.nx), np.float32)
    for block, stack10, c, b in run_pool(args.work, landcover_block, jobs, args.workers, "land cover blocks"):
        tx, ty, ntx, nty = block
        layers[:, ty * TILE:(ty + nty) * TILE, tx * TILE:(tx + ntx) * TILE] = stack10
        cult[ty * f:(ty + nty) * f, tx * f:(tx + ntx) * f] = c
        built[ty * f:(ty + nty) * f, tx * f:(tx + ntx) * f] = b
    np.savez_compressed(work / "layers/hi-stats.npz", cult=cult, built=built, allow=allow)
    for i, layer in enumerate(LAYERS):
        write_pyramid(work, layer, layers[i], 0)
    masks = hi_masks(work, HI_ZOOM)
    wanted = int((allow & (cult + built >= HI_THRESHOLD)).sum())
    drawn = {str(z): int(m.sum()) for z, m in masks.items()}
    print(f"    tiles of zoom 12 with crops or built land: {wanted}; drawn: {drawn}, at most {Map.plan['detail_tiles']} together", flush=True)
    return {"zoom12_wanted": wanted, "drawn": drawn}


def most_built_first(wanted: np.ndarray, cult: np.ndarray, built: np.ndarray, most: int) -> np.ndarray:
    """The tiles of zoom 12 that are drawn. There are at most `most` tiles of zooms 11 and 12 together; when more are wanted, those with
    the most built land come first."""
    rows, cols = np.nonzero(wanted)
    order = np.lexsort((cols, rows, -cult[rows, cols], -built[rows, cols]))
    out = np.zeros_like(wanted)
    parents: set[tuple[int, int]] = set()
    count = 0
    for i in order:
        parent = (int(rows[i]) // 2, int(cols[i]) // 2)
        more = 1 + (parent not in parents)
        if count + more > most:
            break
        parents.add(parent)
        count += more
        out[rows[i], cols[i]] = True
    return out


def hi_masks(work: Path, max_zoom: int) -> dict[int, np.ndarray]:
    """The tiles of zooms 11 and 12 that are drawn: a boolean array for each zoom, indexed [tile row, tile column] from the corner
    of the grid."""
    if max_zoom < 11:
        return {}
    stats = np.load(work / "layers/hi-stats.npz")
    cult, built = stats["cult"], stats["built"]
    m12 = most_built_first(stats["allow"] & (cult + built >= HI_THRESHOLD), cult, built, Map.plan["detail_tiles"])
    ny, nx = m12.shape
    m11 = m12.reshape(ny // 2, 2, nx // 2, 2).any(axis=(1, 3))
    return {11: m11} if max_zoom == 11 else {11: m11, 12: m12}


# ----------------------------------------------------------------------------------------------------------
# Stage: hillshade
# ----------------------------------------------------------------------------------------------------------

# Vertical exaggeration per zoom. Wide pixels flatten the slopes, so low zooms need more.
EXAGGERATION = {0: 40.0, 1: 40.0, 2: 36.0, 3: 32.0, 4: 26.0, 5: 19.0, 6: 14.0, 7: 10.5, 8: 8.0, 9: 6.0, 10: 4.6, 11: 3.8, 12: 3.2}
# Light from the north-west, with weaker lights from the west and the north (azimuth in degrees, weight).
LIGHTS = ((315.0, 0.6), (270.0, 0.2), (0.0, 0.2))
SLOPE_SHADE = 0.14  # steep ground is a little darker whatever its direction


def relief(elevation: np.ndarray, ground: np.ndarray, k: float) -> np.ndarray:
    """Signed hill shading in -1..1 (0 is flat ground) for the inside of `elevation` (one pixel less on each
    side). `ground` is the ground size of a pixel in metres for each row of the inside."""
    e = elevation
    scale = (k / (2.0 * ground)).astype(np.float32)[:, None]
    gx = (e[1:-1, 2:] - e[1:-1, :-2]) * scale    # rises to the east
    gy = (e[:-2, 1:-1] - e[2:, 1:-1]) * scale    # rises to the north
    out = np.zeros(gx.shape, np.float32)
    for azimuth, weight in LIGHTS:
        a = math.radians(azimuth)
        out += np.float32(weight) * np.tanh(-(gx * np.float32(math.sin(a)) + gy * np.float32(math.cos(a))))
    out -= np.float32(SLOPE_SHADE) * np.tanh(np.float32(0.5) * np.hypot(gx, gy))
    return np.clip(out, -1.0, 1.0)


def to_byte(r: np.ndarray) -> np.ndarray:
    return np.clip(np.rint(128.0 + 127.0 * r), 1, 255).astype(np.uint8)


def ground_size(z: int, row0: int, rows: int) -> np.ndarray:
    """Ground metres per pixel for `rows` rows of the grid of zoom z, from row0."""
    g = Grid(z)
    my = g.top - (np.arange(row0, row0 + rows) + 0.5) * g.res
    return g.res / np.cosh(my / EARTH_RADIUS)


def shade_whole(work: Path, z: int) -> None:
    """Hill shading of a whole zoom (4 to 10) from the elevation raster of that zoom, in strips."""
    dem = load_elevation(work, z)
    out = np.empty(dem.shape, np.uint8)
    h, w = dem.shape
    strip = 2048
    for y0 in range(0, h, strip):
        y1 = min(h, y0 + strip)
        a0, a1 = max(0, y0 - 1), min(h, y1 + 1)
        part = np.pad(dem[a0:a1], ((int(y0 == a0), int(a1 == y1)), (1, 1)), mode="edge")
        out[y0:y1] = to_byte(relief(part, ground_size(z, y0, y1 - y0), EXAGGERATION[z]))
    save_layer(work, "shade", z, out)


def shade_block(job) -> int:
    """Hill shading of the drawn tiles of one block at zoom 11 or 12, warped straight from the 30 m tiles."""
    from scipy.ndimage import gaussian_filter

    work, z, block, tiles = job  # tiles: (x, y) of the tiles to shade, all inside the block
    g = Grid(z)
    xs, ys = [t[0] for t in tiles], [t[1] for t in tiles]
    px, py = (min(xs) - g.x0) * TILE, (min(ys) - g.y0) * TILE
    width, height = (max(xs) - min(xs) + 1) * TILE, (max(ys) - min(ys) + 1) * TILE
    halo = 8
    resampling, sigma = ("cubic", 1.1) if z == HI_ZOOM else ("bilinear", 0.6)
    e = warp_elevation(work, z, px - halo, py - halo, width + 2 * halo, height + 2 * halo, resampling)
    e = gaussian_filter(e, sigma)
    r = relief(e, ground_size(z, py - halo + 1, height + 2 * halo - 2), EXAGGERATION[z])
    shade = to_byte(r[halo - 1:halo - 1 + height, halo - 1:halo - 1 + width])
    write_npz(hi_path(work, "shade", z, block), {
        f"{x}_{y}": shade[(y - min(ys)) * TILE:(y - min(ys) + 1) * TILE, (x - min(xs)) * TILE:(x - min(xs) + 1) * TILE]
        for x, y in tiles})
    return len(tiles)


def hi_blocks(work: Path, max_zoom: int) -> list[tuple[int, tuple[int, int, int, int], list[tuple[int, int]]]]:
    """The drawn tiles of zooms 11 and 12 by work block: (zoom, block, [(x, y), ...])."""
    out = []
    for z, mask in hi_masks(work, max_zoom).items():
        g = Grid(z)
        f = 2 ** (z - BASE_ZOOM)
        for block in blocks():
            tx, ty, ntx, nty = block
            rows, cols = np.nonzero(mask[ty * f:(ty + nty) * f, tx * f:(tx + ntx) * f])
            if len(rows):
                out.append((z, block, [(g.x0 + tx * f + int(i), g.y0 + ty * f + int(j)) for j, i in zip(rows, cols)]))
    return out


def stage_hillshade(args) -> dict:
    work = args.work
    for z in range(Map.first_zoom, BASE_ZOOM + 1):
        shade_whole(work, z)
        print(f"    hill shading of zoom {z} done", flush=True)
    for old in (work / "hi").glob("shade-*.npz"):
        old.unlink()
    jobs = [(work, z, block, tiles) for z, block, tiles in hi_blocks(work, Map.last_zoom)]
    tiles = sum(run_pool(args.work, shade_block, jobs, args.workers, "hill shading blocks of zooms 11 and 12"))
    return {"blocks": len(jobs), "tiles": tiles}


# ----------------------------------------------------------------------------------------------------------
# Stage: water
# ----------------------------------------------------------------------------------------------------------

DEPTH_SIGMA_M = 2500.0  # the water turns from the shallow tint to the deep tint over about twice this distance
DEPTH_ZOOM = 8          # the depth tint is computed up to this zoom and enlarged for zooms 9 and 10


def project(geom):
    import shapely

    return shapely.transform(geom, lambda c: np.column_stack(mercator(c[:, 0], c[:, 1])))


def sea_raster(work: Path) -> np.ndarray:
    """Water at zoom 10, 0 to 255: from the land cover where there is a tile of it; else from the coast and the lakes of OpenStreetMap
    inside the box of the extract; else the sea of Natural Earth. Nothing of it is a border."""
    from rasterio.features import rasterize

    plan, g = Map.plan, Grid(BASE_ZOOM)
    water = np.zeros(g.shape, np.uint8)

    def burn(geoms) -> np.ndarray:
        shapes = [(project(x), 1) for x in geoms if not x.is_empty]
        return rasterize(shapes, out_shape=g.shape, transform=g.transform(), dtype=np.uint8) == 1 if shapes else np.zeros(g.shape, bool)

    if plan["natural_earth"]:
        west, south, east, north = Map.frame
        water[~burn([geodata.land_of(plan, work, (west - 1, south - 1, east + 1, north + 1))])] = 255
    if plan["osm"]:
        osm = geodata.osm_water(plan, work)
        at = g.rect(*plan["osm"]["box"])
        if osm["sea"] is not None:
            water[at] = np.where(burn(osm["sea"]), 255, 0)[at]
        water[burn([x for x in osm["lakes"]])] = 255
    if plan["cover"]:
        cover = load_layer(work, "water", BASE_ZOOM)
        for rect in cover_rects():
            at = g.rect(*rect)
            water[at] = cover[at]
    return water


def stage_water(args) -> dict:
    from PIL import Image
    from scipy.ndimage import gaussian_filter
    from shapely.geometry import box

    Image.MAX_IMAGE_PIXELS = None
    work, plan = args.work, Map.plan
    (work / "vectors").mkdir(parents=True, exist_ok=True)

    lines = list(geodata.osm_water(plan, work)["lines"]) if plan["osm"] else []
    if plan["natural_earth"]:
        outside = box(*Map.frame)
        if plan["osm"]:
            outside = outside.difference(box(*plan["osm"]["box"]))
        lines += [{"class": "outside_river", "coords": c} for c in geodata.rivers_of(plan, work, outside)]
    (work / "vectors/lines.json").write_text(json.dumps({"features": lines}))
    counts: dict[str, int] = {}
    for feature in lines:
        counts[feature["class"]] = counts.get(feature["class"], 0) + 1
    print(f"    lines: {counts}", flush=True)
    write_pyramid(work, "sea", sea_raster(work), 0)

    # Depth tint: 0 at the shore and in narrow water, 255 far from the shore.
    first, top_zoom = Map.first_zoom, max(DEPTH_ZOOM, Map.first_zoom)
    for z in range(first, top_zoom + 1):
        g = Grid(z)
        water = load_layer(work, "sea", z)
        mid_res = g.res / math.cosh((g.top - g.shape[0] / 2 * g.res) / EARTH_RADIUS)
        sigma = max(1.5, DEPTH_SIGMA_M / mid_res)
        blurred = gaussian_filter((water >= 128).astype(np.float32), sigma)
        depth = np.clip((blurred - 0.5) / 0.45, 0.0, 1.0)
        save_layer(work, "depth", z, np.rint(depth * 255).astype(np.uint8))
    base_grid = Grid(top_zoom)
    base = load_layer(work, "depth", top_zoom)
    for z in range(top_zoom + 1, BASE_ZOOM + 1):
        g = Grid(z)
        f = 2 ** (z - top_zoom)
        big = np.asarray(Image.fromarray(base).resize((base.shape[1] * f, base.shape[0] * f), Image.BILINEAR))
        left, top = (g.x0 - base_grid.x0 * f) * TILE, (g.y0 - base_grid.y0 * f) * TILE
        save_layer(work, "depth", z, big[top:top + g.shape[0], left:left + g.shape[1]])
        del big
    return {"lines": counts}


# ----------------------------------------------------------------------------------------------------------
# Stage: tiles (compose each theme, encode)
# ----------------------------------------------------------------------------------------------------------

# Line widths in tile pixels by class and zoom. A class is not drawn at a zoom that is not listed. A line is
# drawn at four times the size, so a width is rounded to a quarter of a pixel.
LINE_WIDTH = {
    "river_main": {3: 1.3, 4: 1.4, 5: 1.5, 6: 1.6, 7: 1.7, 8: 1.8, 9: 1.9, 10: 2.0, 11: 2.0, 12: 2.0},
    "river": {8: 0.8, 9: 1.0, 10: 1.2, 11: 1.5, 12: 1.8},
    "canal_main": {8: 0.9, 9: 1.1, 10: 1.3, 11: 1.7, 12: 2.0},
    "canal": {10: 0.7, 11: 1.0, 12: 1.4},
}
LINE_WIDTH["outside_river"] = LINE_WIDTH["river_main"]
LINE_OPACITY = {"river_main": 1.0, "river": 0.8, "canal_main": 0.8, "canal": 0.55, "outside_river": 1.0}
# At low zooms a valley is a few pixels wide and its green is thin. A power below 1 on the share of the crops makes a pixel that
# they cover in part greener, so that the valley stays visible on the map of the whole country.
CULTIVATED_GAMMA = {4: 0.6, 5: 0.6, 6: 0.65, 7: 0.7, 8: 0.8, 9: 0.9}
SUPERSAMPLE = 4

_cache: dict = {}


def hex_rgb(value: str) -> np.ndarray:
    return np.array([int(value[i:i + 2], 16) for i in (1, 3, 5)], np.float32)


def load_styles() -> dict:
    """The colours of the plan, which come from site/map-styles.json. There are no others."""
    if not Map.plan["colours"]:
        raise SystemExit("the plan has no colours: the museum has no site/map-styles.json, and this tool has no colours of its own")
    return {name: {key: ({k: hex_rgb(v) for k, v in value.items()} if isinstance(value, dict)
                         else hex_rgb(value) if isinstance(value, str) else value) for key, value in Map.plan["colours"][name].items()}
            for name in THEMES}


def line_index(work: Path):
    """The line features in Web Mercator with a spatial index, loaded once per process."""
    if "lines" not in _cache:
        from shapely import STRtree
        from shapely.geometry import LineString

        features = geodata.read_json(work / "vectors/lines.json")["features"]
        geoms, classes = [], []
        for feature in features:
            c = np.asarray(feature["coords"], np.float64)
            mx, my = mercator(c[:, 0], c[:, 1])
            geoms.append(LineString(np.column_stack([mx, my])))
            classes.append(feature["class"])
        _cache["lines"] = (STRtree(geoms), geoms, classes)
    return _cache["lines"]


def draw_lines(work: Path, z: int, x: int, y: int) -> dict[str, np.ndarray]:
    """Coverage 0..1 of each line class in one tile, drawn at four times the size and reduced."""
    from PIL import Image, ImageDraw
    from shapely.geometry import box

    tree, geoms, classes = line_index(work)
    res = resolution(z)
    left, top = -ORIGIN + x * TILE * res, ORIGIN - y * TILE * res
    margin = 6 * res
    frame = box(left - margin, top - TILE * res - margin, left + TILE * res + margin, top + margin)
    canvases: dict[str, tuple] = {}
    for i in tree.query(frame):
        cls = classes[i]
        width = LINE_WIDTH[cls].get(z)
        if width is None:
            continue
        clipped = geoms[i].intersection(frame)
        if clipped.is_empty:
            continue
        if cls not in canvases:
            image = Image.new("L", (TILE * SUPERSAMPLE, TILE * SUPERSAMPLE), 0)
            canvases[cls] = (image, ImageDraw.Draw(image))
        draw = canvases[cls][1]
        for part in getattr(clipped, "geoms", [clipped]):
            if part.geom_type != "LineString":
                continue
            c = np.asarray(part.coords)
            pts = np.column_stack([(c[:, 0] - left) / res, (top - c[:, 1]) / res]) * SUPERSAMPLE
            w = max(1, round(width * SUPERSAMPLE))
            draw.line([tuple(p) for p in pts], fill=255, width=w, joint="curve")
    out = {}
    for cls, (image, _) in canvases.items():
        small = image.reduce(SUPERSAMPLE)
        out[cls] = np.asarray(small, np.float32) * (LINE_OPACITY[cls] / 255.0)
    return out


def beside(rects, lon: np.ndarray, lat: np.ndarray) -> np.ndarray | None:
    """A weight 0..1 for the pixels of one tile: 0 inside the rectangles, 1 far from them. None stands for 1 everywhere."""
    out = None
    for west, south, east, north in rects:
        dx = np.maximum(np.maximum(west - lon, lon - east), 0.0)
        dy = np.maximum(np.maximum(south - lat, lat - north), 0.0)
        if dx.min() >= FADE_DEGREES or dy.min() >= FADE_DEGREES:
            continue
        near = ramp(np.hypot(dy[:, None], dx[None, :]) / FADE_DEGREES).astype(np.float32)
        out = near if out is None else np.minimum(out, near)
    return out


def ramp(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def fade_weights(z: int, x: int, y: int):
    """Three weights 0..1 for the pixels of one tile: of the relief beside a square that is not there, of the land cover beside a tile
    that is not there, and of the whole map against the background: 1 well inside the frame, 0 at its edge and outside. None stands
    for 1 everywhere."""
    res = resolution(z)
    lon = longitude_of(-ORIGIN + (x * TILE + np.arange(TILE) + 0.5) * res)
    lat = latitude_of(ORIGIN - (y * TILE + np.arange(TILE) + 0.5) * res)
    west, south, east, north = Map.frame
    # How far each pixel lies inside the frame, in degrees of latitude. The corners are round.
    fx = np.clip(1.0 - np.minimum(lon - west, east - lon) * Map.lon_scale / OUTER_FADE, 0.0, None)
    fy = np.clip(1.0 - np.minimum(lat - south, north - lat) / OUTER_FADE, 0.0, None)
    outer = None
    if fx.max() > 0 or fy.max() > 0:
        outer = (1.0 - ramp(np.hypot(fy[:, None], fx[None, :]))).astype(np.float32)
    return beside(Map.flat_heights, lon, lat), beside(Map.flat_cover, lon, lat), outer


def apply_fade(layers: dict[str, np.ndarray], z: int, x: int, y: int) -> dict[str, np.ndarray]:
    heights, cover, outer = fade_weights(z, x, y)
    if heights is not None:
        layers["relief"] = layers["relief"] * heights
    if cover is not None:
        for name in ("cult", "scrub", "built", "wet"):
            layers[name] = layers[name] * cover
    if outer is not None:
        layers["outer"] = outer
    return layers


def as_float(a: np.ndarray) -> np.ndarray:
    return a.astype(np.float32) / np.float32(255.0)


def enlarge(part: np.ndarray, f: int) -> np.ndarray:
    """Enlarge a raster f times with bilinear weights. `part` has a border of one pixel, which is cut off."""
    from PIL import Image

    h, w = part.shape
    big = Image.fromarray(part).resize((w * f, h * f), Image.BILINEAR)
    return np.asarray(big)[f:-f, f:-f]


def compose(style: dict, layers: dict[str, np.ndarray], lines: dict[str, np.ndarray], z: int) -> np.ndarray:
    """One tile in one theme: an array of 512 x 512 x 3 bytes."""
    r = layers["relief"][..., None]
    lit, dark = np.clip(r, 0, 1), np.clip(-r, 0, 1)
    land = style["land"]
    shading = (land["light"] - land["flat"]) * lit + (land["shadow"] - land["flat"]) * dark
    colour = land["flat"] + shading
    # Trees, shrubs and grass: a tint over the bare land that keeps the relief.
    colour = colour + (style["scrub"] - land["flat"]) * (layers["scrub"][..., None] * style["scrub_strength"])
    # Crops: a ramp of their own, with as much of the relief as the colours say.
    cult = style["cultivated"]
    k = style["relief_on_cultivated"]
    green = cult["flat"] + (cult["light"] - cult["flat"]) * (lit * k) + (cult["shadow"] - cult["flat"]) * (dark * k)
    a = layers["cult"][..., None]
    if z in CULTIVATED_GAMMA:
        a = a ** CULTIVATED_GAMMA[z]
    colour = colour * (1 - a) + green * a
    a = layers["wet"][..., None]
    colour = colour * (1 - a) + style["wetland"] * a
    a = layers["built"][..., None] * style["built_strength"]
    colour = colour * (1 - a) + (style["built"] + shading * 0.5) * a
    # Rivers and canals as lines, under the water bodies, so that a centre line does not show inside a lake.
    water = layers["water"][..., None]
    for cls, key in (("canal", "canal_line"), ("canal_main", "canal_line"), ("river", "river_line"),
                     ("outside_river", "river_line"), ("river_main", "river_line")):
        if cls in lines:
            a = lines[cls][..., None] * (1 - water)
            colour = colour * (1 - a) + style[key] * a
    depth = layers["depth"][..., None]
    water_colour = style["water_shallow"] * (1 - depth) + style["water_deep"] * depth
    colour = colour * (1 - water) + water_colour * water
    # The shore: a thin line where water meets land.
    edge = (4.0 * water * (1 - water)) * style["coast_strength"]
    colour = colour * (1 - edge) + style["coast_line"] * edge
    if "outer" in layers:
        colour = style["background"] + (colour - style["background"]) * layers["outer"][..., None]
    return np.clip(np.rint(colour), 0, 255).astype(np.uint8)


def encode(pixels: np.ndarray) -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    Image.fromarray(pixels, "RGB").save(buffer, "WEBP", quality=WEBP_QUALITY, method=6)
    return buffer.getvalue()


def render(work: Path, themes_wanted: list[str], z: int, x: int, y: int, layers: dict[str, np.ndarray]) -> list:
    if "styles" not in _cache:
        _cache["styles"] = load_styles()
    layers = apply_fade(layers, z, x, y)
    lines = draw_lines(work, z, x, y)
    return [(name, z, x, y, encode(compose(_cache["styles"][name], layers, lines, z))) for name in themes_wanted]


def tiles_row_job(job) -> list:
    """One row of tiles of a zoom from 4 to 10. The main process sends the rows of every layer."""
    work, themes_wanted, z, y, columns, rows = job
    out = []
    for x, offset in columns:
        part = {name: a[:, offset:offset + TILE] for name, a in rows.items()}
        layers = {name: as_float(part[name]) for name in ("cult", "scrub", "built", "wet")}
        layers["relief"] = (part["shade"].astype(np.float32) - 128.0) / 127.0
        layers["water"] = as_float(part["sea"])
        layers["depth"] = as_float(part["depth"])
        out += render(work, themes_wanted, z, x, y, layers)
    return out


def tiles_block_job(job) -> list:
    """The drawn tiles of one work block at zoom 11 or 12, from the files of that block."""
    work, themes_wanted, z, block, tiles, depth, depth_origin = job
    f = 2 ** (z - BASE_ZOOM)
    g = Grid(z)
    out = []
    with np.load(hi_path(work, "landcover", z, block)) as cover, np.load(hi_path(work, "shade", z, block)) as shade:
        for x, y in tiles:
            key = f"{x}_{y}"
            stack = cover[key]
            layers = {name: as_float(stack[i]) for i, name in enumerate(LAYERS)}
            layers["relief"] = (shade[key].astype(np.float32) - 128.0) / 127.0
            # The depth tint is smooth: enlarge the zoom 10 raster (sent with a border of one pixel).
            n = TILE // f
            by = ((y - g.y0) * TILE) // f - depth_origin[0]
            bx = ((x - g.x0) * TILE) // f - depth_origin[1]
            layers["depth"] = as_float(enlarge(depth[by:by + n + 2, bx:bx + n + 2], f))
            out += render(work, themes_wanted, z, x, y, layers)
    return out


class TileStore:
    """The drawn tiles of one theme: one file of tile bytes and an index, written in sequence."""

    def __init__(self, work: Path, style: str, trial: bool):
        self.base = work / "tiles" / (style + ("-trial" if trial else ""))
        self.base.parent.mkdir(parents=True, exist_ok=True)
        self.index: dict[str, list[int]] = {}
        self.handle = None

    def open_write(self) -> None:
        self.handle = open(self.base.with_suffix(".bin"), "wb")

    def add(self, z: int, x: int, y: int, data: bytes) -> None:
        self.index[f"{z}/{x}/{y}"] = [self.handle.tell(), len(data)]
        self.handle.write(data)

    def close_write(self) -> None:
        self.handle.close()
        self.base.with_suffix(".json").write_text(json.dumps(self.index))

    def read_all(self):
        """Yield (z, x, y, bytes) of every tile in the store."""
        index = json.loads(self.base.with_suffix(".json").read_text())
        with open(self.base.with_suffix(".bin"), "rb") as handle:
            for key, (offset, length) in sorted(index.items(), key=lambda item: item[1][0]):
                handle.seek(offset)
                z, x, y = (int(v) for v in key.split("/"))
                yield z, x, y, handle.read(length)


def in_boxes(z: int, x: int, y: int, boxes) -> bool:
    if not boxes:
        return True
    return any(x + 1 > tile_x(b[0], z) and x < tile_x(b[2], z) and y + 1 > tile_y(b[3], z) and y < tile_y(b[1], z)
               for b in boxes)


def tile_jobs(args):
    """Generate the jobs of the tiles stage. Each job carries the data that its worker needs."""
    work = args.work
    for z in [z for z in args.zooms if z <= min(BASE_ZOOM, Map.last_zoom)]:
        g = Grid(z)
        names = ("cult", "scrub", "built", "wet", "shade", "sea", "depth")
        data = None
        for j in range(g.ny):
            columns = [(g.x0 + i, i * TILE) for i in range(g.nx)
                       if tile_in_frame(z, g.x0 + i, g.y0 + j) and in_boxes(z, g.x0 + i, g.y0 + j, args.boxes)]
            if not columns:
                continue
            if data is None:
                data = {name: load_layer(work, name, z) for name in names}
            # Split a long row, so that one job is at most 16 tiles.
            for k in range(0, len(columns), 16):
                group = columns[k:k + 16]
                x0, x1 = group[0][1], group[-1][1] + TILE
                rows = {name: data[name][j * TILE:(j + 1) * TILE, x0:x1] for name in names}
                yield (work, args.themes, z, g.y0 + j, [(x, offset - x0) for x, offset in group], rows)
        del data
    hi = [(z, block, [t for t in tiles if in_boxes(z, t[0], t[1], args.boxes)])
          for z, block, tiles in hi_blocks(work, Map.last_zoom) if z in args.zooms]
    hi = [item for item in hi if item[2]]
    if hi:
        depth = load_layer(work, "depth", BASE_ZOOM)
        padded = np.pad(depth, 1, mode="edge")
        for z, block, tiles in hi:
            tx, ty, ntx, nty = block
            part = padded[ty * TILE:(ty + nty) * TILE + 2, tx * TILE:(tx + ntx) * TILE + 2]
            yield (work, args.themes, z, block, tiles, part, (ty * TILE, tx * TILE))


def tile_job(job) -> list:
    return tiles_row_job(job) if len(job) == 6 else tiles_block_job(job)


def expected_tiles(work: Path, max_zoom: int) -> set[tuple[int, int, int]]:
    """Every tile of a full build, as (z, x, y)."""
    out = set()
    for z in range(Map.first_zoom, min(BASE_ZOOM, max_zoom) + 1):
        g = Grid(z)
        out.update((z, g.x0 + i, g.y0 + j) for j in range(g.ny) for i in range(g.nx)
                   if tile_in_frame(z, g.x0 + i, g.y0 + j))
    for z, _, tiles in hi_blocks(work, max_zoom):
        out.update((z, x, y) for x, y in tiles)
    return out


def stage_tiles(args) -> dict:
    stores = {style: TileStore(args.work, style, args.trial) for style in args.themes}
    for store in stores.values():
        store.open_write()
    totals: dict[str, dict[int, list[int]]] = {style: {} for style in args.themes}
    jobs = tile_jobs(args)
    count = sum(1 for z, x, y in expected_tiles(args.work, Map.last_zoom)
                if z in args.zooms and in_boxes(z, x, y, args.boxes))
    done = 0
    start = time.time()
    print(f"    {count} tiles to draw in {len(args.themes)} theme(s)", flush=True)
    for results in run_pool(args.work, tile_job, jobs, args.workers, "tile jobs", total=0):
        for style, z, x, y, data in results:
            stores[style].add(z, x, y, data)
            entry = totals[style].setdefault(z, [0, 0])
            entry[0] += 1
            entry[1] += len(data)
        before = done
        done += len(results) // len(args.themes)
        if count and done * 20 // count != before * 20 // count:
            print(f"    tiles: {done}/{count} in {time.time() - start:.0f} s", flush=True)
    for store in stores.values():
        store.close_write()
    return {style: {str(z): {"tiles": v[0], "bytes": v[1]} for z, v in sorted(zs.items())}
            for style, zs in totals.items()}


# ----------------------------------------------------------------------------------------------------------
# Stage: pack
# ----------------------------------------------------------------------------------------------------------

def class_a(size: int) -> int:
    """The writes that one upload costs (tools/deploy/lib/store.mjs has the same formula)."""
    return 1 if size <= 64 * 2 ** 20 else math.ceil(size / (32 * 2 ** 20)) + 2


def stage_pack(args) -> dict:
    from pmtiles.tile import Compression, TileType, zxy_to_tileid
    from pmtiles.writer import Writer

    args.out.mkdir(parents=True, exist_ok=True)
    plan, report = Map.plan, {}
    credit = plan["credits"]["land"]
    if not credit:
        raise SystemExit("the plan has no credit: no archive is written without one")
    wanted = None if args.trial else expected_tiles(args.work, Map.last_zoom)
    for theme in args.themes:
        store = TileStore(args.work, theme, args.trial)
        tiles = {(z, x, y): data for z, x, y, data in store.read_all()}
        if wanted is not None and set(tiles) != wanted:
            raise SystemExit(f"{theme}: the tile store holds {len(tiles)} tiles and a full build has {len(wanted)}: run the stage tiles again without --bbox and --zooms")
        entries = sorted((zxy_to_tileid(z, x, y), z) + ((z, x, y),) for z, x, y in tiles)
        per_zoom: dict[int, list[int]] = {}
        name = plan["archives"][theme]
        target = args.out / (name.replace(".pmtiles", "-trial.pmtiles") if args.trial else name)
        part = target.with_suffix(".part")
        with open(part, "wb") as handle:
            writer = Writer(handle)
            for tile_id, z, key in entries:
                writer.write_tile(tile_id, tiles[key])
                entry = per_zoom.setdefault(z, [0, 0])
                entry[0] += 1
                entry[1] += len(tiles[key])
            west, south, east, north = Map.frame
            inner = plan["country_frame"]
            header = {
                "tile_type": TileType.WEBP, "tile_compression": Compression.NONE,
                "min_lon_e7": round(west * 1e7), "min_lat_e7": round(south * 1e7), "max_lon_e7": round(east * 1e7), "max_lat_e7": round(north * 1e7),
                "center_zoom": max(6, Map.first_zoom), "center_lon_e7": round((inner[0] + inner[2]) / 2 * 1e7), "center_lat_e7": round((inner[1] + inner[3]) / 2 * 1e7),
            }
            metadata = {
                "name": f"The land of the museum of {plan['country']}: {theme}",
                "description": "Relief, land cover, rivers and coast. No names and no borders.",
                "attribution": credit, "type": "baselayer", "format": "webp", "tile_size": TILE, "theme": theme,
                "background": plan["colours"][theme]["background"], "layers": [x for x in plan["layers"] if x != "units"],
                "squares_90m": [h["square"] for h in plan["heights"] if h["metres"] == 90],
                "full_zoom": min(BASE_ZOOM, Map.last_zoom), "version": "1",
            }
            writer.finalize(header, metadata)
        # A browser keeps the parts of an archive by its name, so a name never means other bytes.
        if target.exists() and not args.trial and hashlib.sha256(target.read_bytes()).digest() != hashlib.sha256(part.read_bytes()).digest():
            part.unlink()
            raise SystemExit(f"{target} is there with other bytes. An archive never changes under its name: give inputs.ts another day (--on), or take the old file away yourself if nobody has it yet")
        part.replace(target)
        size = target.stat().st_size
        report[theme] = {"file": str(target), "bytes": size, "tiles": len(entries), "class_a_operations": class_a(size),
                         "zooms": {str(z): {"tiles": v[0], "bytes": v[1]} for z, v in sorted(per_zoom.items())}}
    print(f"    {'zoom':>4} {'tiles':>7} " + " ".join(f"{t + ', bytes':>16}" for t in report))
    for z in next(iter(report.values()))["zooms"]:
        print(f"    {z:>4} {next(iter(report.values()))['zooms'][z]['tiles']:>7} " + " ".join(f"{r['zooms'][z]['bytes']:>16,}" for r in report.values()))
    for r in report.values():
        print(f"    {Path(r['file']).name}: {r['bytes']:,} bytes, {r['tiles']} tiles")
    print(f"    an upload: {sum(r['class_a_operations'] for r in report.values())} Class A operations")
    print(f"    credit: {credit}", flush=True)
    return {**report, "credit": credit}


# ----------------------------------------------------------------------------------------------------------
# Main
# ----------------------------------------------------------------------------------------------------------

STAGES = {
    "sources": stage_sources,
    "mosaic": stage_mosaic,
    "landcover": stage_landcover,
    "hillshade": stage_hillshade,
    "water": stage_water,
    "tiles": stage_tiles,
    "pack": stage_pack,
}


def stamp_of(work: Path, stage: str, trial: bool) -> Path:
    """The file that says from which plan a finished stage was made. The tiles of a trial are others than those of the map."""
    return work / "stages" / f"{stage}{'-trial' if trial and stage == 'tiles' else ''}.sha256"


def begin(args, stage: str, plan: dict) -> None:
    """Every stage before this one must be finished, with the plan of today. From here on this stage and the later ones are not."""
    names = list(STAGES)
    at = names.index(stage)
    for before in names[:at]:
        stamp = stamp_of(args.work, before, args.trial)
        if not stamp.exists() or stamp.read_text() != fingerprint(plan, before):
            raise SystemExit(f"the files of the stage {before} in the work folder are not finished or not made from this plan: run all stages again")
    if stage in ("tiles", "pack"):
        stamp_of(args.work, stage, args.trial).unlink(missing_ok=True)
        return
    for later in names[at:]:
        for trial in (False, True):
            stamp_of(args.work, later, trial).unlink(missing_ok=True)


def finish(args, stage: str, plan: dict) -> None:
    if stage != "pack":
        stamp = stamp_of(args.work, stage, args.trial)
        stamp.parent.mkdir(exist_ok=True)
        stamp.write_text(fingerprint(plan, stage))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--work", type=Path, default=None, help="the folder with inputs.json; the intermediate files go there too")
    parser.add_argument("--out", type=Path, required=True, help="the folder of the archives")
    parser.add_argument("--stages", default="all", help="names of stages with commas, or 'all'")
    parser.add_argument("--zooms", default=None, help="a trial: the zooms to draw, with commas")
    parser.add_argument("--bbox", default=None, help="a trial: west,south,east,north to draw; several boxes with ';' between them")
    parser.add_argument("--workers", type=int, default=4, help="processes, at most 4")
    args = parser.parse_args(argv)
    args.work = geodata.work_folder(args.work)
    configure(args.work)
    plan = Map.plan
    args.themes = list(THEMES)
    # With --zooms or --bbox, or with some layers alone, the stages tiles and pack make a trial: its files carry the suffix "-trial".
    args.trial = bool(args.zooms or args.bbox or plan["part"])
    args.zooms = [int(z) for z in args.zooms.split(",")] if args.zooms else list(range(Map.first_zoom, Map.last_zoom + 1))
    args.boxes = [tuple(float(v) for v in b.split(",")) for b in args.bbox.split(";")] if args.bbox else None
    if not plan["colours"]:
        load_styles()
    names = list(STAGES) if args.stages == "all" else args.stages.split(",")
    for name in names:
        if name not in STAGES:
            parser.error(f"unknown stage {name}")
    geodata.outside_raw(args.out, plan.get("raw"))
    os.environ.setdefault("OMP_NUM_THREADS", "1")

    report_path = args.work / "report.json"
    report = json.loads(report_path.read_text()) if report_path.exists() else {}
    for name in names:
        print(f"stage {name}", flush=True)
        start = time.time()
        begin(args, name, plan)
        result = STAGES[name](args)
        finish(args, name, plan)
        seconds = round(time.time() - start, 1)
        report[name + ("-trial" if args.trial and name in ("tiles", "pack") else "")] = {"seconds": seconds, "result": result}
        report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
        print(f"stage {name} done in {seconds} s", flush=True)
    return 0


if __name__ == "__main__":
    # Every tool prints through the redactor of the hard block. It stands here, because the processes of a build and the tests need no museum.
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
    from museum import guarded  # noqa: E402

    sys.exit(guarded(main))
