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

import contextlib
import hashlib
import importlib.util
import io
import json
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

ENGINE = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ENGINE / "tools" / "maps"), str(ENGINE / "tests" / "fixtures" / "maps")]
import geodata  # noqa: E402
import simple  # noqa: E402
import make  # noqa: E402


def tool(name: str):
    """A tool with a dash in its name, as a module. The workers of the builder find it under the same name."""
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), ENGINE / "tools" / "maps" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


base, geo, locator = tool("build-basemap"), tool("build-geo"), tool("build-locator")


def quiet(run, *args) -> str:
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        run(*args)
    return out.getvalue()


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


class TestPlaceHeights(InFolder):
    def test_the_median_uses_the_nine_cells_of_a_small_square(self):
        import heights
        reader = self.reader(make.heights(self.dir, 1, 2))
        point = {"id": "place/a", "kind": "city", "geop": "exact", "geo": [1.5, 2.5]}
        result, sourced, excluded, absent = heights.calculate([point], reader)
        self.assertEqual(result["place/a"]["square"], "N01 E002")
        self.assertEqual(result["place/a"]["cell"], 30)
        self.assertAlmostEqual(result["place/a"]["m"], make.slope(1.5, 2.5), delta=10)
        self.assertEqual((sourced, excluded, absent), (0, 0, 0))

    def test_four_values_do_not_give_a_height(self):
        import heights
        from types import SimpleNamespace
        region = geodata.Around(np.array([[1, 2, 3], [4, np.nan, np.nan], [np.nan, np.nan, np.nan]]), "N01 E002", 30)
        model = SimpleNamespace(around=lambda *_: region)
        point = {"id": "place/a", "kind": "city", "geop": "exact", "geo": [1.5, 2.5]}
        self.assertEqual(heights.calculate([point], model), ({}, 0, 0, 1))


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


class Folder(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir)

    def stops(self, words: str, run, *args):
        with self.assertRaises(SystemExit) as stop:
            quiet(run, *args)
        self.assertRegex(str(stop.exception), words)


class Land(unittest.TestCase):
    """One whole build of Testland, read back from its two archives."""

    @classmethod
    def setUpClass(cls):
        cls.dir = Path(tempfile.mkdtemp())
        cls.plan = make.world(cls.dir)
        make.write_plan(cls.dir / "work", cls.plan)
        cls.said = quiet(base.main, ["--work", str(cls.dir / "work"), "--out", str(cls.dir / "out"), "--workers", "2"])
        cls.report = json.loads((cls.dir / "work/report.json").read_text())

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.dir)

    def reader(self, theme="light", out="out"):
        from pmtiles.reader import MemorySource, Reader

        return Reader(MemorySource((self.dir / out / f"{theme}-20261227.pmtiles").read_bytes()))

    def colour(self, lon, lat, z=10, theme="light"):
        """The colour of the land at a place: the middle one of 5 by 5 pixels."""
        from PIL import Image

        x, y = base.tile_x(lon, z), base.tile_y(lat, z)
        data = self.reader(theme).get(z, int(x), int(y))
        self.assertIsNotNone(data, f"no tile at {lon}, {lat}, zoom {z}")
        px, py = min(509, max(2, int(x % 1 * 512))), min(509, max(2, int(y % 1 * 512)))
        return np.median(np.asarray(Image.open(io.BytesIO(data)).convert("RGB"))[py - 2:py + 3, px - 2:px + 3].reshape(-1, 3), axis=0)

    def near(self, got, wanted, most=14):
        self.assertLess(np.abs(np.asarray(got, float) - np.asarray(wanted, float)).max(), most, f"{got} and {wanted}")

    def test_the_colours_of_the_plan_stand_on_both_sides_of_the_equator(self):
        for theme in ("light", "dark"):
            s = self.plan["colours"][theme]
            for lat in (-0.12, 0.12):
                self.near(self.colour(11.24, lat, theme=theme), base.hex_rgb(s["cultivated"]["flat"]))
                self.near(self.colour(11.15, lat, theme=theme), base.hex_rgb(s["land"]["flat"]))

    def test_the_edge_of_the_frame_is_the_ground_of_the_page(self):
        for theme in ("light", "dark"):
            for lon, lat in ((9.62, 0.0), (12.58, 0.0), (11.0, 1.68), (11.0, -1.58)):
                self.near(self.colour(lon, lat, theme=theme), base.hex_rgb(self.plan["colours"][theme]["background"]), 5)

    def test_a_lake_and_the_sea_are_water(self):
        s = self.plan["colours"]["light"]
        blue = [base.hex_rgb(s[k]) for k in ("water_shallow", "water_deep")]
        for lon, lat in ((11.5, 0.15), (10.86, 0.0)):
            got = self.colour(lon, lat)
            self.assertLess(min(np.abs(got - b).max() for b in blue), 25, f"{lon}, {lat}: {got}")

    def test_no_border_of_the_extract_and_none_of_natural_earth_is_drawn(self):
        for lat in (-0.35, 0.35):
            here, beside = self.colour(11.5, lat), self.colour(11.47, lat)
            self.near(here, beside, 4)
        lines = json.loads((self.dir / "work/vectors/lines.json").read_text())["features"]
        self.assertEqual({x["class"] for x in lines}, {"river_main", "river", "canal_main", "canal", "outside_river"})
        self.assertNotIn("Great", (self.dir / "work/vectors/lines.json").read_text())

    def test_zooms_11_and_12_have_tiles_where_people_live_and_no_more_than_the_plan_allows(self):
        zooms = self.report["pack"]["result"]["light"]["zooms"]
        drawn = zooms["11"]["tiles"] + zooms["12"]["tiles"]
        self.assertGreater(self.report["landcover"]["result"]["zoom12_wanted"], drawn)
        self.assertLessEqual(drawn, self.plan["detail_tiles"])
        self.assertIsNotNone(self.reader().get(12, int(base.tile_x(11.3, 12)), int(base.tile_y(0.0, 12))), "the town")
        self.assertIsNone(self.reader().get(12, int(base.tile_x(11.15, 12)), int(base.tile_y(0.3, 12))), "bare land")

    def test_a_missing_square_is_sea_or_land_abroad(self):
        found = self.report["sources"]["result"]
        self.assertIn("N00 E009", found["sea"])
        self.assertEqual(found["abroad"], ["S01 E010", "N00 E012"])
        self.assertEqual(found["inside"], [])
        self.assertEqual(found["squares_90m"], ["S01 E012"])
        self.assertEqual(found["cover_missing"], ["S03 E012", "N00 E012"])
        flat = json.loads((self.dir / "work/sources/gaps.json").read_text())["flat_heights"]
        self.assertNotIn([9.0, 0.0, 10.0, 1.0], flat)

    def test_the_relief_and_the_land_cover_fade_beside_what_is_not_there(self):
        base.configure(self.dir / "work")
        z = 10
        heights, cover, _ = base.fade_weights(z, int(base.tile_x(12.0, z)), int(base.tile_y(0.5, z)))
        for weight in (heights, cover):
            self.assertEqual(float(weight.min()), 0.0)
            self.assertGreater(float(weight.max()), 0.0)
            self.assertLess(np.abs(np.diff(weight, axis=1)).max(), 0.02, "no step")
        heights, cover, _ = base.fade_weights(z, int(base.tile_x(11.4, z)), int(base.tile_y(0.5, z)))
        self.assertIsNone(heights)
        self.assertIsNone(cover)

    def test_the_metadata_has_the_credit_and_the_squares_of_90_m(self):
        for theme in ("light", "dark"):
            meta = self.reader(theme).metadata()
            self.assertEqual(meta["attribution"], make.CREDIT)
            self.assertEqual(meta["squares_90m"], ["S01 E012"])
            self.assertEqual(meta["background"], self.plan["colours"][theme]["background"])
        header = self.reader().header()
        self.assertEqual((header["min_zoom"], header["max_zoom"], header["min_lon_e7"]), (7, 12, 96000000))

    def test_the_tool_says_the_bytes_the_writes_and_the_credit(self):
        self.assertIn("an upload: 2 Class A operations", self.said)
        self.assertIn(f"credit: {make.CREDIT}", self.said)
        self.assertEqual([base.class_a(n) for n in (1, 64 << 20, (64 << 20) + 1, 100 << 20)], [1, 1, 5, 6])

    def test_two_builds_give_the_same_bytes_and_an_archive_never_changes_under_its_name(self):
        quiet(base.main, ["--work", str(self.dir / "work"), "--out", str(self.dir / "again"), "--workers", "3"])
        for theme in ("light", "dark"):
            a, b = (hashlib.sha256((self.dir / d / f"{theme}-20261227.pmtiles").read_bytes()).hexdigest() for d in ("out", "again"))
            self.assertEqual(a, b)
        other = self.dir / "other"
        other.mkdir()
        (other / "light-20261227.pmtiles").write_bytes(b"what a browser has kept")
        with self.assertRaisesRegex(SystemExit, "never changes under its name"):
            quiet(base.main, ["--work", str(self.dir / "work"), "--out", str(other), "--stages", "pack"])
        self.assertEqual((other / "light-20261227.pmtiles").read_bytes(), b"what a browser has kept")

    def test_a_changed_plan_is_built_from_the_first_stage_and_a_trial_has_its_own_name(self):
        work = self.dir / "changed"
        shutil.copytree(self.dir / "work", work)
        make.write_plan(work, {**self.plan, "detail_tiles": 4})
        with self.assertRaisesRegex(SystemExit, "run all stages again"):
            quiet(base.main, ["--work", str(work), "--out", str(self.dir / "x"), "--stages", "tiles,pack"])
        make.write_plan(work, self.plan)
        quiet(base.main, ["--work", str(work), "--out", str(self.dir / "trial"), "--stages", "tiles,pack", "--zooms", "8", "--workers", "1"])
        self.assertEqual(sorted(p.name for p in (self.dir / "trial").iterdir()), ["dark-20261227-trial.pmtiles", "light-20261227-trial.pmtiles"])

    def test_tiles_are_packed_only_with_the_plan_and_the_credits_that_they_were_drawn_from(self):
        def run(work, stages, *more):
            quiet(base.main, ["--work", str(work), "--out", str(self.dir / "never"), "--stages", stages, "--workers", "1", *more])
        # A plan without the extract, with its first stage alone, and then the tiles of the former plan.
        work = self.dir / "stale"
        shutil.copytree(self.dir / "work", work)
        make.write_plan(work, {**self.plan, "osm": None})
        run(work, "sources")
        for stages in ("tiles,pack", "pack", "hillshade"):
            with self.assertRaisesRegex(SystemExit, "run all stages again"):
                run(work, stages)
        # The first plan again: the stage that the other plan has begun is made again, and so are all after it.
        make.write_plan(work, self.plan)
        with self.assertRaisesRegex(SystemExit, "run all stages again"):
            run(work, "pack")
        colours = json.loads(json.dumps(self.plan["colours"]))
        colours["light"]["river_line"] = "#123456"
        for change in ({"colours": colours}, {"credits": {**self.plan["credits"], "land": "Another credit."}}):
            work = self.dir / f"stale-{next(iter(change))}"
            shutil.copytree(self.dir / "work", work)
            make.write_plan(work, {**self.plan, **change})
            with self.assertRaisesRegex(SystemExit, "run all stages again"):
                run(work, "pack")
        self.assertFalse((self.dir / "never").exists())

    def test_a_stage_that_broke_off_is_not_finished(self):
        work = self.dir / "broken"
        shutil.copytree(self.dir / "work", work)
        (work / "hillshade-is-broken").touch()
        was = base.STAGES["hillshade"]
        base.STAGES["hillshade"] = lambda args: (_ for _ in ()).throw(SystemExit("broke off"))
        self.addCleanup(base.STAGES.__setitem__, "hillshade", was)
        for stages, words in (("hillshade", "broke off"), ("pack", "run all stages again")):
            with self.assertRaisesRegex(SystemExit, words):
                quiet(base.main, ["--work", str(work), "--out", str(self.dir / "never"), "--stages", stages, "--workers", "1"])

    def test_the_most_built_tiles_come_first(self):
        wanted, cult, built = np.ones((2, 4), bool), np.zeros((2, 4)), np.array([[0, 0, 0, .5], [0, .9, 0, 0]])
        got = base.most_built_first(wanted, cult, built, 4)
        self.assertEqual([tuple(map(int, x)) for x in np.argwhere(got)], [(0, 3), (1, 1)])
        self.assertEqual(int(base.most_built_first(wanted, cult, built, 0).sum()), 0)


class Relief(Folder):
    def test_a_plan_of_the_heights_alone_gives_a_trial_of_the_relief(self):
        world = make.world(self.dir)
        make.write_plan(self.dir / "work", {**world, "layers": ["heights"], "part": True, "cover": [], "osm": None, "natural_earth": None, "units": [], "zooms": [8, 10]})
        quiet(base.main, ["--work", str(self.dir / "work"), "--out", str(self.dir / "out"), "--workers", "1"])
        self.assertEqual(sorted(p.name for p in (self.dir / "out").iterdir()), ["dark-20261227-trial.pmtiles", "light-20261227-trial.pmtiles"])
        make.write_plan(self.dir / "work", {**world, "colours": None})
        self.stops("no colours of its own", base.main, ["--work", str(self.dir / "work"), "--out", str(self.dir / "out")])


class Vectors(Folder):
    def test_the_land_of_natural_earth_is_one_shape_without_a_line_between_two_countries(self):
        plan = {"natural_earth": make.natural_earth(self.dir)}
        land = geodata.land_of(plan, self.dir, [9, -2, 14, 2])
        self.assertEqual((land.geom_type, land.bounds), ("Polygon", (10.9, -2.0, 14.0, 2.0)))
        self.assertAlmostEqual(land.length, 2 * (3.1 + 4))

    def test_a_slit_between_two_countries_is_land_and_a_sea_inside_the_land_stays_water(self):
        from shapely.geometry import Point

        # Three countries round a slit of about 330 m, as round Bir Tawil, and round a lake of 0.5 degrees.
        ring = lambda w, s, e, n: [[w, s], [w, n], [e, n], [e, s], [w, s]]  # noqa: E731
        rows = [[ring(9, -3, 11.5, 3)], [ring(11.503, -3, 16, 0)], [ring(11.503, 0, 16, 3), ring(13, 1, 13.5, 1.5)[::-1]], [ring(11.5, -3, 11.503, -1)], [ring(11.5, 1, 11.503, 3)]]
        plan = {"natural_earth": make.natural_earth(self.dir, rows)}
        for frame in ([9, -2, 14, 2], [9, -0.5, 14, 2]):
            land = geodata.land_of(plan, self.dir, frame)
            self.assertTrue(land.contains(Point(11.5015, 0.1)), frame)
            self.assertFalse(land.contains(Point(13.25, 1.25)), frame)
            self.assertAlmostEqual(land.bounds[1], frame[1])

    def test_the_sea_lies_on_the_right_of_the_coast_and_an_extract_without_a_coast_has_none(self):
        from shapely.geometry import box

        sea = geodata.read_extract(str(make.extract(self.dir / "a.osm.pbf")), box(*make.OSM_BOX))["sea"]
        self.assertEqual([tuple(round(v, 6) for v in s.bounds) for s in sea], [(9.6, -1.6, 10.9, 1.7)])
        self.assertIsNone(geodata.read_extract(str(make.extract(self.dir / "b.osm.pbf", coast=False)), box(*make.OSM_BOX))["sea"])

    def test_dry_rivers_and_ponds_are_left_out(self):
        from shapely.geometry import box

        got = geodata.read_extract(str(make.extract(self.dir / "a.osm.pbf")), box(*make.OSM_BOX))
        self.assertEqual(sorted(x["class"] for x in got["lines"]), ["canal", "canal_main", "river", "river_main", "river_main"])
        self.assertEqual(len(got["lakes"]), 1)


class Shapes(Folder):
    def run_with(self, **more) -> Path:
        plan = {**make.world(self.dir), **more}
        make.write_plan(self.dir / "work", plan)
        make.frames(Path(plan["root"]))
        self.said = quiet(geo.main, ["--work", str(self.dir / "work")])
        return Path(plan["root"])

    def overlay(self, **more) -> dict:
        shapes = make.units(self.dir / "o", level=0, **{k: more.pop(k) for k in ("licence", "source", "year", "osm") if k in more})
        return {"name": "test-line", "label": "A made-up line", "date": 2017, "frame": "05-editorial-frames.md, section 2, East Test", "asked_in": "museum.md, section 2", "note": "A made-up note.", "shapes": shapes, **more}

    def test_the_units_keep_one_common_line_and_have_their_source_at_the_head(self):
        value = json.loads((self.run_with() / "schema/geo/units-1.json").read_text())
        self.assertEqual([value[k] for k in ("v", "level", "licence", "year", "type")], [1, 1, "CC BY 4.0", 2017, "FeatureCollection"])
        self.assertIn("Test Survey", value["source"])
        self.assertIn("Test Survey", value["credit"])
        self.assertEqual([f["properties"] for f in value["features"]], [{"shape": "West Shape", "place": "Q1"}, {"shape": "East Shape"}])
        west, east = ({tuple(p) for p in f["geometry"]["coordinates"][0]} for f in value["features"])
        self.assertGreater(len(west & east), 2)

    def test_the_water_comes_from_one_source_and_says_which(self):
        value = json.loads((self.run_with() / "schema/geo/water.json").read_text())
        self.assertEqual((value["licence"], value["credit"], value["date"]), ("ODbL 1.0", "© OpenStreetMap contributors", "2026-12-21"))
        self.assertEqual({f["properties"]["kind"] for f in value["features"]}, {"river", "lake"})
        value = json.loads((self.run_with(osm=None) / "schema/geo/water.json").read_text())
        self.assertEqual((value["licence"], value["credit"]), ("public domain", "Made with Natural Earth."))

    def test_an_overlay_is_off_at_first_and_has_its_date_and_its_section(self):
        value = json.loads((self.run_with(overlays=[self.overlay()]) / "derived/geo/overlays/test-line.json").read_text())
        self.assertEqual([value[k] for k in ("v", "name", "date", "on", "frame", "note", "shapes")], [1, "A made-up line", 2017, False, "05-editorial-frames.md, section 2, East Test", "A made-up note.", 2])
        self.assertEqual(value["lines"]["type"], "MultiLineString")
        # The common line of the two shapes stands there once.
        ends = [tuple(sorted((tuple(x[0]), tuple(x[-1])))) for x in value["lines"]["coordinates"]]
        self.assertEqual(len(ends), len(set(map(str, value["lines"]["coordinates"]))))

    def test_an_overlay_without_its_date_its_frame_or_its_section_stops_and_nothing_is_written(self):
        for key in ("date", "frame", "asked_in", "note", "label"):
            row = self.overlay()
            del row[key]
            self.stops(f'has no "{key}"', lambda row=row: self.run_with(overlays=[row]))
        self.stops("and its shapes are of 2017", lambda: self.run_with(overlays=[self.overlay(date=2018)]))
        self.assertFalse((self.dir / "museum/schema").exists())

    def test_an_overlay_from_openstreetmap_stops(self):
        self.stops("no border is drawn from it", lambda: self.run_with(overlays=[self.overlay(osm=True)]))
        self.stops("no border is drawn from it", lambda: self.run_with(overlays=[self.overlay(source="OpenStreetMap, Wambacher")]))

        for source in ("Wambacher", "https://osm-boundaries.com", "osm_admin", "Open-Street-Map"):
            self.stops("no border is drawn from it", lambda source=source: self.run_with(overlays=[self.overlay(source=source)]))
        self.stops("no border is drawn from it", lambda: self.run_with(overlays=[self.overlay(licence="ODbL 1.0")]))

    def test_the_frame_of_an_overlay_is_a_section_of_the_museums_frames(self):
        for frame, words in (("x", 'has the frame "x"'), ("section 9", "there is none"), ("section 2, West Test", 'names the row "West Test"'), ("section 1, East Test", "names the row")):
            self.stops(words, lambda frame=frame: self.run_with(overlays=[self.overlay(frame=frame)]))
        self.run_with(overlays=[self.overlay(frame="section 2")])

    def test_two_licences_never_stand_in_one_file(self):
        row = lambda licence: {"source": "a", "licence": licence, "credit": "b"}  # noqa: E731
        with self.assertRaisesRegex(SystemExit, "two licences"):
            geo.head([row("ODbL 1.0"), row("CC BY 4.0")])
        self.assertEqual(geo.head([row("CC BY 4.0"), row("CC BY 4.0")])["licence"], "CC BY 4.0")

    def test_a_pair_with_a_shape_that_no_file_has_stops(self):
        self.stops("such as \"North Shape\"", lambda: self.run_with(pairs=[{"shape": "North Shape", "place": "Q2"}]))


class Simpler(unittest.TestCase):
    """The limit in metres is measured on the result; two neighbours keep one line; no island and no enclave goes (simple.py)."""

    @staticmethod
    def made_up():
        """Two units with a rough common line, an enclave of 90 m in the west one, an island of 60 m, and a spike of 900 m on the coast."""
        import numpy as np
        from shapely.geometry import MultiPolygon, Polygon, box

        rough = np.random.default_rng(7)
        y = np.linspace(0, 1, 3000)
        middle = [(1 + 0.02 * np.sin(9 * v) + r, v) for v, r in zip(y, rough.uniform(-0.0008, 0.0008, len(y)))]
        enclave = box(0.5, 0.5, 0.5008, 0.5008)
        west = Polygon([(0, 0), *middle, (0, 1), (0, 0.6002), (-0.0081, 0.6001), (0, 0.6)], [enclave.exterior.coords[::-1]])
        east = Polygon([(2, 1), *middle[::-1], (2, 0)])
        return [MultiPolygon([west, box(-0.5, 0.5, -0.4995, 0.5005)]), east, enclave]

    def test_no_line_moves_further_than_the_limit_and_the_units_still_fit(self):
        import shapely

        before = self.made_up()
        self.assertTrue(shapely.coverage_is_valid(before))
        after, far = simple.simpler(simple.Coverage(before), before, 110, 300)
        self.assertLessEqual(far, 125)
        self.assertLess(sum(map(shapely.get_num_coordinates, after)), sum(map(shapely.get_num_coordinates, before)) / 3)
        self.assertTrue(shapely.coverage_is_valid(after))
        self.assertTrue(all(shapely.is_valid(after)))
        self.assertEqual([shapely.get_num_geometries(s) for s in after], [2, 1, 1])
        self.assertEqual(len(after[0].geoms[0].interiors), 1)
        self.assertAlmostEqual(after[0].bounds[0], -0.5, places=3)
        self.assertLess(min(p[0] for p in after[0].geoms[0].exterior.coords), -0.007, "the spike of the coast is longer than the limit")

    def test_the_file_of_the_units_keeps_the_limit_too(self):
        import tempfile
        import zipfile

        from shapely.geometry import mapping, shape

        before = self.made_up()
        with tempfile.TemporaryDirectory(prefix="maps-") as folder:
            path = Path(folder) / "a.zip"
            features = [{"type": "Feature", "properties": {"shapeName": str(i)}, "geometry": mapping(s)} for i, s in enumerate(before)]
            with zipfile.ZipFile(path, "w") as z:
                z.writestr("geoBoundaries-TST-ADM1.geojson", json.dumps({"features": features}))
            row = {"path": str(path), "file": "TST-ADM1", "level": 1, "year": 2017, "source": "a", "licence": "CC BY 4.0", "credit": "a"}
            made = [shape(f["geometry"]) for f in geo.units(row, [])[0]["features"]]
        self.assertLessEqual(max(simple.shift(a, b) for a, b in zip(before, made)), 125)
        self.assertEqual(len(made[0].geoms), 2)

    def test_the_tool_stops_above_the_most(self):
        before = self.made_up()
        with self.assertRaisesRegex(SystemExit, "and the most is 50 m"):
            simple.simpler(simple.Coverage(before), before, 110, 50)

    def test_a_file_that_does_not_fit_within_the_limit_stops(self):
        tried = []
        with self.assertRaisesRegex(SystemExit, "no line moves by more than 300 m"):
            geo.fitted(lambda metres: tried.append(metres) or {"x": "y" * 100}, (110, 300), 50, "a file")
        self.assertEqual((tried[0], tried[-1]), (110, 300))


class Guards(Folder):
    def test_no_tool_works_or_writes_in_a_folder_of_the_harvest(self):
        plan = make.world(self.dir)
        raw = self.dir / "harvest"
        (raw / "manifests").mkdir(parents=True)
        (raw / "manifests" / "harvest_manifest-a.jsonl").touch()
        (self.dir / "link").symlink_to(raw)
        words = "a folder of the harvest: it is read only"
        for work in (raw / "work", self.dir / "link" / "work", self.dir / "x-museum-raw" / "work"):
            make.write_plan(work, plan)
            for run in (geo.main, locator.main):
                self.stops(words, run, ["--work", str(work)])
            self.stops(words, base.main, ["--work", str(work), "--out", str(self.dir / "out")])
        # The plan names a harvest that no file marks as one.
        make.write_plan(self.dir / "plain" / "work", {**plan, "raw": str(self.dir / "plain")})
        self.stops(words, geo.main, ["--work", str(self.dir / "plain" / "work")])
        make.write_plan(self.dir / "work", plan)
        self.stops(words, base.main, ["--work", str(self.dir / "work"), "--out", str(raw / "tiles")])
        (self.dir / "work" / "sources").mkdir()
        (self.dir / "work" / "sources" / "heights-90").symlink_to(raw)
        self.stops(words, base.main, ["--work", str(self.dir / "work"), "--out", str(self.dir / "out")])

    def test_an_archive_that_is_too_large_when_unpacked_stops(self):
        most = dict(geodata.MOST_UNPACKED)
        self.addCleanup(geodata.MOST_UNPACKED.update, most)
        geodata.MOST_UNPACKED.update(layer=10, shapes=10)
        self.stops("the most is 10", geodata.shapes_of, make.units(self.dir / "u"))
        self.stops("the most is 10", geodata.read_layer, make.natural_earth(self.dir)["countries"]["path"], self.dir)


class Locator(Folder):
    def test_the_drawing_has_the_coast_a_river_and_no_border_and_no_country(self):
        plan = {**make.world(self.dir), "country_frame": [10.5, -0.5, 12.5, 1.0]}
        make.write_plan(self.dir / "work", plan)
        said = quiet(locator.main, ["--work", str(self.dir / "work")])
        svg = (self.dir / "museum/site/static/map-testland.svg").read_text()
        self.assertLessEqual(len(svg.encode()), 40_000)
        self.assertIn("Made with Natural Earth.", svg)
        self.assertIn("Made with Natural Earth.", said)
        self.assertEqual(svg.count("<path"), 3, "water, land, rivers")
        self.assertIn('id="land"', svg)
        west, north, kx, ky = map(float, re.search(r'data-frame="([^"]+)"', svg)[1].split())
        self.assertEqual((west, north), (10.5, 1.0))
        land = re.search(r'evenodd" d="([^"]+)"', svg)[1]
        self.assertEqual(land.count("M"), 1, "one piece: the line between the two countries is not there")
        self.assertAlmostEqual((10.9 - west) * kx, float(re.match(r"M(-?[\d.]+)", land)[1]), delta=1.0)
        self.assertAlmostEqual(kx, ky, delta=1.0)


if __name__ == "__main__":
    unittest.main()
