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
