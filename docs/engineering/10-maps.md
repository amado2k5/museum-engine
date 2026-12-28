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

### 3.1 Syria, the whole land, twice

Syria was built twice on 27 December 2026, with two processes. The two runs were byte-for-byte equal. Their SHA-256 hashes were `da2649751dc5428cfb01c87595afbbc90737a247668f011b958598523b166daa` for light and `6090bab182c210be5b6619934915f576073c5a2bf8a5a97f4c8a3f8936a23744` for dark. Each run drew 5,523 tiles per theme. The light archive has 37,148,928 bytes (35.428 MiB), the dark one 34,069,452 bytes (32.491 MiB); both are below 64 MiB. An upload of both costs 2 Class A operations. `tile-list.mjs` read the same credit from the metadata of both archives of both runs.

| Stage | First run | Second run |
|---|---:|---:|
| sources | 3.2 s | 31.4 s |
| mosaic | 83.6 s | 313.6 s |
| landcover | 352.7 s | 684.8 s |
| hillshade | 154.7 s | 463.8 s |
| water | 53.2 s | 86.4 s |
| tiles | 459.0 s | 552.4 s |
| pack | 2.6 s | 20.3 s |
| **together** | **1,109.0 s (18 min 29.0 s)** | **2,152.7 s (35 min 52.7 s)** |

| Zoom | Tiles | Light bytes | Dark bytes |
|---:|---:|---:|---:|
| 4 | 1 | 4,312 | 4,072 |
| 5 | 4 | 14,078 | 12,804 |
| 6 | 9 | 43,354 | 39,092 |
| 7 | 25 | 149,040 | 132,564 |
| 8 | 81 | 548,408 | 495,122 |
| 9 | 272 | 1,924,908 | 1,726,022 |
| 10 | 960 | 6,383,204 | 5,732,254 |
| 11 | 941 | 7,552,760 | 6,956,340 |
| 12 | 3,230 | 20,648,110 | 19,098,482 |

The source stage found 79 squares of heights and no missing square on land inside the frame. Four tiles of land cover are absent from the harvest and from the copy: N30 E039, N30 E042, N33 E042 and N36 E033. The stage drew 941 detail tiles of zoom 11 and 3,230 of zoom 12, within the limit of 6,000. The water stage read 174 main rivers, 1,379 other rivers, 176 main canals, 1,459 other canals and 15 rivers abroad.

### 3.2 Eastern Turkey, relief of 90 m

The trial frame in the east of Turkey (42°E to 45°E, 39°N to 41°N) was built from `--layers heights` on 27 December 2026. Its six squares of heights include three of 90 m at the edge. It drew 125 tiles per theme, through zoom 10. The light archive has 291,733 bytes (0.278 MiB), the dark one 234,278 bytes (0.223 MiB); an upload of both costs 2 Class A operations. Their hashes are `46fd50cdf6c7ad5e31e8b2dd9db51028475046b086904a6b0e0230346841adeb` (light) and `988a8d6cd116ef259cc4add5b04aa88d2f7d4bcf3dc1b6d3896563fe28e5552e` (dark). The credit in both archives has the sentences of WorldDEM-30 and WorldDEM-90, and `tile-list.mjs` read it without a difference.

| Stage | Seconds |
|---|---:|
| sources | 13.8 |
| mosaic | 2.8 |
| landcover | 1.1 |
| hillshade | 0.9 |
| water | 3.5 |
| tiles | 7.0 |
| pack | 0.0 |
| **together** | **29.1** |

| Zoom | Tiles | Light bytes | Dark bytes |
|---:|---:|---:|---:|
| 4 | 2 | 1,186 | 1,154 |
| 5 | 2 | 1,432 | 1,362 |
| 6 | 2 | 2,312 | 2,052 |
| 7 | 4 | 6,742 | 5,546 |
| 8 | 9 | 20,536 | 16,690 |
| 9 | 25 | 69,054 | 55,944 |
| 10 | 81 | 215,582 | 176,640 |

### 3.3 What the eye saw

The contact sheets of Syria show Palmyra, the Euphrates, the coast and the Golan at zooms 6, 9 and 12 in the light and dark themes. Relief, water, the fade at the edge and the detail of crops and built land are visible; no border, name or road is drawn. The Turkey sheets show the sparse relief of the six trial squares in both themes, including the 90 m edge squares.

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

`tests/maps.test.ts` (the plan, the credit, the colours) runs with `npm test`. `uv run tests/maps/test_maps.py` builds the whole land of Testland, a small country over the equator that is made up in `tests/fixtures/maps/make.py`, and needs about a minute. GitHub runs both; it takes the packages of the second from `tests/maps/ci-requirements.txt`, each pinned by its hash.
