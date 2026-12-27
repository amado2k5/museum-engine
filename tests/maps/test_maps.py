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
"""The tests of the map tools in Python, on made-up squares of 50 x 50 cells (contracts/maps.md).

    uv run tests/maps/test_maps.py
"""
from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

ENGINE = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ENGINE / "tools" / "maps"), str(ENGINE / "tests" / "fixtures" / "maps")]
import geodata  # noqa: E402
import make  # noqa: E402


class InFolder(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="maps-")
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)

    def reader(self, *paths) -> geodata.Heights:
        h = geodata.Heights(make.plan(list(paths)))
        self.addCleanup(h.close)
        return h

    def stops(self, words: str, function, *args):
        with self.assertRaises(SystemExit) as stop:
            function(*args)
        self.assertIn(words, str(stop.exception))


class TheSquares(InFolder):
    def test_the_name_gives_the_south_west_corner_and_the_size(self):
        self.assertEqual(geodata.square_of_file(make.file_name(34, 38)), (34, 38, 30))
        self.assertEqual(geodata.square_of_file(make.file_name(-2, 109, 90)), (-2, 109, 90))
        self.assertEqual(geodata.square_of_file(make.file_name(20, -8)), (20, -8, 30))
        self.assertEqual([geodata.square_name(34, 38), geodata.square_name(-2, -9)], ["N34 E038", "S02 W009"])
        self.stops("no name of a square", geodata.square_of_file, "Copernicus_DSM_COG_20_N34_00_E038_00_DEM.tif")

    def test_a_point_is_read_with_the_eight_cells_round_it(self):
        h = self.reader(make.heights(self.dir, 1, 2, field=lambda lat, lon: 100 * lat + 0 * lon))
        got = h.around(1.5, 2.5)
        self.assertEqual((got.square, got.cell, got.values.shape), ("N01 E002", 30, (3, 3)))
        self.assertAlmostEqual(float(np.nanmedian(got.values)), 150, delta=2)
        self.assertGreater(got.values[0, 0], got.values[2, 0])

    def test_a_point_on_the_edge_of_two_squares_reads_both(self):
        h = self.reader(make.heights(self.dir, 1, 2), make.heights(self.dir, 1, 3))
        for lon in (2.985, 3.0, 3.005):
            values = h.around(1.5, lon).values
            self.assertFalse(np.isnan(values).any(), lon)
            self.assertAlmostEqual(float(values[1, 1]), float(make.slope(1.5, lon)), delta=4)

    def test_a_cell_without_a_square_or_a_value_has_no_number(self):
        h = self.reader(make.heights(self.dir, 1, 2))
        self.assertEqual(int(np.isnan(h.around(1.5, 2.985).values).sum()), 3)
        self.assertIsNone(h.around(1.5, 7.5))
        gone = make.heights(self.dir / "b", 1, 2, field=lambda lat, lon: np.where(lon > 2.5, -9999.0, 10.0 + 0 * lat), nodata=-9999.0)
        self.assertEqual(int(np.isnan(self.reader(gone).around(1.5, 2.5).values).sum()), 3)

    def test_south_of_the_equator_and_west_of_the_first_meridian(self):
        h = self.reader(*(make.heights(self.dir, lat, lon) for lat in (-1, 0) for lon in (-1, 0)))
        self.assertEqual(h.around(-0.5, -0.5).square, "S01 W001")
        values = h.around(0.0, 0.0).values
        self.assertFalse(np.isnan(values).any())
        self.assertAlmostEqual(float(values[1, 1]), float(make.slope(0, 0)), delta=4)

    def test_a_raster_that_does_not_fit_its_name_stops(self):
        wrong = make.heights(self.dir, 1, 2, 30, cells=25)
        self.stops("the name says 30 m", self.reader(wrong).around, 1.5, 2.5)
        moved = make.heights(self.dir / "b", 1, 2, name=make.file_name(1, 5))
        self.stops("does not lie where its name says", self.reader(moved).around, 1.5, 5.5)

    def test_a_square_of_90_m_counts_only_where_none_of_30_m_is(self):
        both = [make.heights(self.dir, 1, 2, 90, field=lambda lat, lon: 0 * lat + 0 * lon + 7), make.heights(self.dir, 1, 2, 30, field=lambda lat, lon: 0 * lat + 0 * lon + 5)]
        for paths in (both, both[::-1]):
            got = self.reader(*paths).around(1.5, 2.5)
            self.assertEqual((got.cell, float(got.values[1, 1])), (30, 5.0))
        alone = self.reader(both[0]).around(1.5, 2.5)
        self.assertEqual((alone.cell, float(alone.values[1, 1])), (90, 7.0))

    def test_a_square_of_90_m_comes_to_the_grid_of_30_m_without_a_jump(self):
        h = self.reader(make.heights(self.dir, 1, 1), make.heights(self.dir, 1, 2, 90), make.heights(self.dir, 1, 3))
        middle, raster = h.as_fine(h.squares[(1, 2)])
        self.assertEqual(middle.shape, (50, 50))
        self.assertAlmostEqual(raster.west, 2 - 0.01)
        left, right = h.read(h.squares[(1, 1)]), h.read(h.squares[(1, 3)])
        steps = np.abs(np.diff(np.hstack([left, middle, right]), axis=1))
        inside = np.delete(steps, [49, 99], axis=1).max()
        self.assertLessEqual(steps[:, [49, 99]].max(), inside * 1.05)
        true = make.slope(2 - np.arange(50)[:, None] / 50, 2 + np.arange(50)[None, :] / 50)
        # The last row lies beyond the last cells of 90 m, and there is no square in the south: there the edge goes on.
        self.assertLess(np.abs(middle - true)[:-1].max(), 0.5)


if __name__ == "__main__":
    unittest.main()
