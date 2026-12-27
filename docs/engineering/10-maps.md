# The maps: how a museum builds its land

The contract is `contracts/maps.md`. This page says how the tools of `tools/maps/` are used, what they cost, and what to look at. They were built by order E-09 on 27 December 2026; the live map of the Egypt museum is the pattern.

## 1. The tools

| Tool | Reads | Writes |
|---|---|---|
| `inputs.ts` | `museum.json`, `ingest/maps.json`, `site/map-styles.json`, `site/design.json`, the manifests | `<work>/inputs.json`: the plan. It judges the licence of each file, compares each hash, and writes the credit |
| `build-basemap.py` | the plan | `<out>/light-<day>.pmtiles`, `<out>/dark-<day>.pmtiles`, `<work>/report.json` |
| `build-geo.py` | the plan | `schema/geo/units-<level>.json`, `schema/geo/water.json`, `derived/geo/overlays/<name>.json` |
| `build-locator.py` | the plan | `site/static/map-<country>.svg` |
| `tile-list.mjs` | the two archives | `derived/tiles/tiles.json`: the credit, the names, the sizes, the hashes |
| `simple.py` | – | nothing: makes shapes simpler within a limit in metres that is measured |
| `geodata.py` | – | nothing: the readers of the heights, of Natural Earth, of the extract and of the shapes. The step of the heights of the places uses its class `Heights` |
| `credit.ts` | – | nothing: the one place where the sentences of the licences stand |

The tools in Python read the plan and nothing else: what may be used is decided once, in `inputs.ts`.

## 2. A museum builds its map

```sh
# 1. once: the extract of OpenStreetMap to the Mac's own disk; its path, its hash and its day into ingest/maps.json
# 2. the plan; --copy brings the squares to the fast disk while their hash is taken
node .engine/tools/maps/inputs.ts --work <work> --copy <fast folder>
# 3. the land, the shapes, the locator
uv run .engine/tools/maps/build-basemap.py --work <work> --out <folder of the archives>
uv run .engine/tools/maps/build-geo.py --work <work>
uv run .engine/tools/maps/build-locator.py --work <work>
# 4. the list
node .engine/tools/maps/tile-list.mjs --from <folder of the archives>
```

- `<work>` and the fast folder belong on the Mac's own disk. `/Volumes/country-build` is an image on the slow drive.
- **A plan that is refused** names each group once: `held` (a licence), `missing` (a file or a line), `wrong` (a hash, a colour, a key), with the count and one example. Then nothing is written.
- **Some layers alone**: `--layers heights` is enough for the heights of the places, `--layers units` for the shapes. A land from such a plan is a trial, and so is one with `--zooms` or `--bbox`: its files end with `-trial`.
- **One stage again**: `--stages tiles,pack`. After a change of the plan all stages run again; the builder sees it, also when only some stages ran since. A change of the colours or of the credit alone needs `tiles,pack`.
- **The archives go out** by the six steps of section 6b of the contract. A builder hands over a folder and uploads nothing.
- **Never the harvest**: `--copy`, `--work` and `--out` that lead into a raw folder, also by a link, are refused.
- One build at a time, with at most four processes. The tools print at their end, all at once, because every line passes the redactor of the hard block. While a build runs, `<work>/report.json` shows the stages that are done.

## 3. What was measured

On 27 December 2026, on the Mac of the lead:

| | |
|---|---|
| Syria, the plan: 79 squares of heights, 8 tiles of land cover, the extract, Natural Earth | 31 to 34 seconds, most of it the reading of the manifests on the slow drive |
| Syria, the extract read once | 10 seconds: 1,553 lines of rivers, 1,635 of canals, 563 lakes |
| Syria, `schema/geo/water.json` | 256,948 bytes |
| Syria, the locator | 5,058 bytes |
| Testland, both archives, two processes | 145 tiles each, 100,324 and 99,374 bytes, about 19 seconds; a second build gives the same bytes |

**Not measured yet: a whole land of a country**, its seconds by stage, its tiles and its bytes. The trial builds of Syria and of the squares of 90 m in the east of Turkey wait for the shared lock of the machine; their numbers come here with a pull request of their own. Until then the sizes in section 4.3 of the contract are estimates.

## 4. What to look at

1. The screen: squares without a file. "On land inside the frame of the museum" must be 0; else ask the ground work for the square.
2. The shore at zoom 9 and 12: water comes from the land cover, and from the coast of the extract where there is no tile of it.
3. The edge: the map ends in the colour of the page in both themes, without a line.
4. The great rivers at the first zoom.
5. **No border, no name, no road.** The builder has no code for them: from the extract it takes `waterway`, `natural=water` and `natural=coastline`, and from Natural Earth the land as one shape.

## 5. Borders

The land and the locator have none, and no setting changes that. A border is an overlay, off at first. `ingest/maps.json` has one row for it, with all seven keys: the file, its year, the section of the museum's frames that allows it (`05-editorial-frames.md, section 2, The Golan`), the section that asks for it, the note, which stands beside the switch. `inputs.ts` and `build-geo.py` both refuse a row without one of them, a section or a row of a table that the museum's frames do not have, a year that is not that of the shapes, and shapes from OpenStreetMap or from a file that is made from it. `inputs.ts` prints the country, the level and the year of the shapes: read that line.

`build-geo.py` prints how far the lines moved. It stops above 300 m (contract, section 6). The shapes of `schema/geo/` serve the test whether a point lies in a unit and are never drawn; each file has one licence at its head.

## 6. The credit

`landCredit()` makes the line from the layers that are in the plan. A layer that is not drawn is not named. The builder writes the line into the metadata of both archives, `tile-list.mjs` reads it from there into `tiles.json`, and stops when it is missing or when the two archives differ. There is no short form. A square of 90 m brings the two sentences of its own licence.

## 7. The licence of the heights

Copernicus asks for a notice with the words "all rights reserved", and the reader of licences closes every file with these words. So the reader has one rule for the class `copernicus` alone: the notice of `schema/copernicus-notice.json`, letter for letter and once, closes nothing, and without it the line is held. The phrase "any use incl. commercial and derivatives" counts only in the whole statement as the harvests have it; another sentence around it is held (contract, section 3.0). Heights are data: they never pass as a picture.

## 8. The scans of printed maps

The University of Texas has one statement for all its scans, "most … are in the public domain", so the maker decides (section 7a of the contract). `schema/pcl-maps.json` has the ten agencies, the three closed series, the statement of the library and the few words that may stand beside a maker; any other word holds the line. Of 1,233 scans 1,029 are accepted, 198 held and 6 `read-only`. The held ones stand by series in `docs/work-orders/notes/pcl-maps-by-series.md`. A scan is a picture for a page; no line of the land comes from one.

The guard knows the library by the name of its source (`pcl-maps`, `ut-austin-pcl`) and by its address, `lib.utexas.edu`. Until 27 December 2026 it knew the first name alone, and Pakistan's one scan, `maps/kashmir/kashmir_disputed_2003.jpg`, would have passed without the guard and without a note on Kashmir. It is held now until a person has read it.

**245 of the accepted ones wait for a note of their museum**: 175 show land whose border is disputed, 70 have a doubtful date (section 7b of the contract). The museum writes its notes into `schema/map-notes.json`, and the import prints them with the maps.

## 9. The tests

`tests/maps.test.ts` (the plan, the credit, the colours) runs with `npm test`. `uv run tests/maps/test_maps.py` builds the whole land of Testland, a small country over the equator that is made up in `tests/fixtures/maps/make.py`, and needs about a minute. **GitHub does not run the second one**: the runner has no `uv`. Run it by hand after every change in `tools/maps/*.py`.
