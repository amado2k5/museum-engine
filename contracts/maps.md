# Contract: maps

Tools: `tools/maps/build-basemap.py`, `tools/maps/build-geo.py`, `tools/maps/build-locator.py` and their shared library. They are **no importer** and no step of `ingest/order.json`: they make files and no records.

They make four things for a museum:

1. the land under the atlas: one archive of map tiles for each of the two themes;
2. the locator: one small drawing of the country, for the page of every record with a position;
3. the shapes of the units: for the point-in-polygon tests of the importers and for the lists of the atlas;
4. the overlays: borders with a date, routes. All of them are **off at first**.

All counts were measured on 26 December 2026. The harvest was still growing.

**Words.** A *tile* is one square picture of a map. *Zoom* 4 shows a continent, zoom 12 a town. *PMTiles* is one file that holds all tiles. *DEM* is a grid of heights. *OSM* is OpenStreetMap. *ODbL* is
its licence for data. A *Class A operation* is one write to the storage of the museums (R2).

**The most important facts.**

- The notice that Copernicus **requires** has the words "all rights reserved", and the engine closes every file whose statement has them. E-09 gives the licence reader a rule for this one notice (section 3.0).
- There is no extract of OpenStreetMap yet for any country (section 12).
- So today no museum can build its map. The tools can be written and tested.

The lead's rulings and the founder's decisions of 26 December 2026 are in the sections. Section 12 holds only what waits for somebody else.

## 1. What they read

| `source` | Turkey | Iraq | Syria | Indonesia | Class | Licence reader today | Use |
|---|---|---|---|---|---|---|---|
| `copernicus-dem`, `copernicus-dem-glo30` (30 m) | 184 | 138 | 79 | 541 | `copernicus` | **all held** until the rule of section 3.0 | relief |
| `copernicus-dem` (90 m, "GLO-90" in the line) | 9 | 4 | 0 | 0 | `copernicus` | the same | relief at the edge |
| `esa-worldcover` | 27 | 16 (15 tiles, 1 grid) | 9 (8, 1) | 74 (73, 1) | `cc-by` | passes | land cover, water |
| `natural-earth` | 6 | 6 | 6 | 9 | `pd` | passes in all four | sea, coast, land abroad |
| `geoboundaries` | 2 | 3 | 4 | 3 | `cc-by`, `cc-by-sa`, `odbl`, `pd`, `cc0` | passes in all four. Turkey's 2 are `cc-by-sa` 2.0 and `odbl` | shapes of the units |
| `iraq-admin-divisions` | 0 | 488 | 0 | 0 | `cc-by` | passes | names of units, not shapes |
| OpenStreetMap | – | – | – | – | – | **no manifest line, no extract** | rivers, canals, lakes, coast |
| `awmc` | 1 | 1 | 1 | 0 | `odbl` | passes as data | not read by default |
| routes of the museum | – | – | – | – | – | – | `derived/geo/routes.geojson`, `contracts/routes.md` |

**Files that look like maps and are not layers of the land**

| `source` | Lines (Turkey / Iraq / Syria / Indonesia) | What they are | Open? |
|---|---|---|---|
| `pcl-maps` | 182 / 174 / 101 / 776 | scans of printed maps, University of Texas | 1,045 accepted, 182 held, 6 `read-only`: section 7a |
| `pcl` | 0 / 5 / 0 / 0 | pages of an index | `read-only` |
| `icgc` | 26 / 8 / 0 / 0 | scans of old maps, Cartographic Institute of Catalonia | yes (`pdm`): `media` |
| `nasa` | 305 / 378 / 203 / 0 | photographs from space, with captions | yes (`us-gov`): `media` |
| `esa` | 18 / 8 / 10 / 0 | pictures from space, CC BY-SA 3.0 IGO | yes, share-alike: `media` |
| `usgs` | 580 / 246 / 389 / 1,686 | reports, grids and pictures of earthquakes | yes, but for 3 files: events and `media`. Never a layer of the land |
| `noaa-ghcn`, `noaa-ncei-hazards` | 60 / 7 / 18 / 110; 0 / 0 / 0 / 20 | weather series, lists of disasters | data for texts |
| `hdx` | 0 / 39 / 97 / 83 | population and displacement | 27 / 23 / 34 of Iraq, Syria and Indonesia say "CC BY-IGO" without a version: facts and a link, nothing copied (below). **Never** on a map without the frame of the museum |

**"CC BY-IGO" without a version is no open licence** (decided by the founder on 26 December 2026: some bodies of the United Nations use non-commercial licences). The class is `unknown`: facts and a link, nothing copied, and the report counts it as "IGO licence without a version". So the boundaries of OCHA on HDX (`places/hdx/cod-ab-…`) are never copied into a map. The shapes of `geoboundaries` that rest on OCHA name "CC BY 3.0 IGO" in full, and pass (Iraq 1 file, Syria 3, Indonesia 1).

**A map that somebody drew is never copied into the land.** The land is drawn from data only. No tile comes from a map service.

## 2. The shape of the files

### 2.1 Heights

Turkey: `datasets/elevation/copernicus-dem-glo30/`. The other three: `land/copernicus-dem-glo30/`. One file is one square degree: `Copernicus_DSM_COG_10_N35_00_E025_00_DEM.tif`; the name gives the **south-west** corner. A square that is all sea has no file.

**The edge.** Since 26 December 2026 the ground work also brings the squares around each country (`manifests/harvest_manifest-dem-margin.jsonl`): Turkey 50 more, Iraq 81, Syria 45, Indonesia 122. So the frame of section 9 has relief abroad too. Beyond the squares the land is flat; that is accepted.

**Two sizes of squares.** Some squares do not exist at 30 m. They come from the 90 m set:

| | 30 m | 90 m |
|---|---|---|
| Name of the file | `Copernicus_DSM_COG_10_…` | `Copernicus_DSM_COG_30_…` |
| Folder | `…/copernicus-dem-glo30/` | **the same folder**: only the name and the line tell them apart |
| Which | all the others | Turkey: N38 E045, N39 E044 and E045, N40 E043, E044 and E045, N41 E043, E044 and E045. Iraq: N38 E045, E046, E048 and E049 |

How a 90 m square is used beside 30 m squares:

1. The size comes from the name (`COG_10`, `COG_30`), and is compared with the size of the raster. When they differ, the tool stops.
2. A 90 m square is used only where no 30 m square of the same corner exists.
3. It is brought to the grid of the 30 m squares, bilinear, **before** the squares are joined and before the shading is computed. So the shading has no seam. Heights are never shaded at 90 m and joined after.
4. The two are not blended: the 30 m value stands up to the edge. A test on made-up squares shows that the shading does not jump at the edge more than it does inside a square.
5. The tiles of all zooms are drawn there. Land cover and rivers are as exact as elsewhere; only the relief is softer. `inputs.json` and the metadata of the archive list the 90 m squares.
6. The credit then names both sets (section 3.1).

### 2.2 Land cover

`ESA_WorldCover_10m_2021_v200_N33E024_Map.tif`: three degrees by three. The value of a pixel is a class: 10 trees, 20 shrubs, 30 grass, 40 crops, 50 built, 60 bare, 70 snow, 80 water, 90 wetland, 95 mangroves, 100 moss, 0 no data (open sea). `esa_worldcover_grid.geojson` is only the grid.

### 2.3 Natural Earth: `places/natural-earth/ne_10m_*.zip`

Shapefiles: `admin_0_countries`, `admin_0_disputed_areas`, `admin_1_states_provinces`, `coastline`, `populated_places`, `rivers_lake_centerlines`; Indonesia also `land`, `minor_islands`, `reefs`. There is **no file of lakes**: water comes from the land cover.
`disputed_areas` has rows for "Golan Heights" ("Admin. By Israel; Claimed by Syria"), "UNDOF Zone", "Shebaa Farms", "N. Cyprus" and "Cyprus U.N. Buffer Zone". No row names Papua. These are the words of Natural Earth, not of a museum: they are never printed.

### 2.4 Shapes: `places/admin-divisions/geoBoundaries-<ISO>-ADM<n>-all.zip`

Each has a `…_simplified.geojson` (`properties.shapeName`) and a `metaData.json` with the year, the source and the licence.

| File | Units | Year | Source | Licence in the file | What it says about a disputed place |
|---|---|---|---|---|---|
| TUR ADM1 | 81 | 2021 | OpenStreetMap | **CC BY-SA 2.0** (the manifest says "CC BY 4.0 / ODbL") | Hatay is a province |
| TUR ADM2 | 973 | 2021 | OpenStreetMap | **ODbL 1.0** | the same |
| IRQ ADM0 | 1 | 2021 | Natural Earth | public domain | – |
| IRQ ADM1 | 18 | 2022 | geoBoundaries, Wikimedia Commons | CC0 | Kirkuk is a unit; Halabja lies in Al-Sulaimaniyah |
| IRQ ADM2 | 101 | 2021 | Iraq's statistics office, OCHA | CC BY 3.0 IGO | – |
| SYR ADM0 | 1 | 2017 | OpenStreetMap | ODbL | **the Golan is outside** |
| SYR ADM1, 2, 3 | 14, 61, 272 | 2017 | United Nations and OCHA | CC BY 3.0 IGO | **the Golan is inside**, in Quneitra |
| IDN ADM0, ADM1 | 1, 34 | 2017 | OpenStreetMap | ODbL | Papua inside, Timor-Leste outside |
| IDN ADM2 | 519 | 2020 | Statistics Indonesia, WFP, OCHA | CC BY 3.0 IGO | the same |

Two files of one country can disagree on the outline of the country. Syria's do. The tools therefore never take "the outline of the country" from a file by themselves (section 5).

### 2.5 OpenStreetMap: `/Volumes/LaCie/country-museums/osm/`

`planet-261221.osm.pbf.part` was still being downloaded (46.5 GB at 12:46). When it is whole, the ground work cuts `extracts/<country>.osm.pbf` and writes `SHA256SUMS`. The box of each cut, west, south, east, north:

| Turkey | Iraq | Syria | Indonesia |
|---|---|---|---|
| 25.5, 35.7, 45.0, 42.3 | 38.6, 28.9, 48.8, 37.5 | 35.5, 32.2, 42.5, 37.4 | 94.7, -11.3, 141.3, 6.4 |

A box holds parts of the neighbours. The tools read these things only: `waterway` = river, canal; `natural` = water, coastline; relations of the type `waterway`. **They read no names, no roads, no buildings, no military or security object, and no border.**

## 3. The licence of each source, and its exact credit

### 3.0 The rule for the Copernicus notice in the licence reader

E-09 adds it to `classOfLine` (`tools/ingest/lib/licence-class.ts`). The notice is kept letter for letter in `schema/copernicus-notice.json`:

```json
{ "v": 1, "read_in": "copernicus-dem-licences-2025-02-21.pdf, article 6(a)", "notice": "© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved" }
```

1. Only for the class `copernicus`: the statement must begin with the name of the licence, as today, and must hold the notice, letter for letter. Without it the line is held: "the notice of Copernicus is missing or changed".
2. The reader takes the notice out and reads the rest as it does today. So the words "all rights reserved" **inside** the notice do not close the file; the same words anywhere else in the statement do.
3. In every other class nothing changes: the same notice there closes the file.

Tests: the exact notice passes, as data only; the notice with one word changed is held; the exact notice in the classes `cc-by`, `pd` and `cc0` is held; the exact notice with a second "all rights reserved" after it is held.
Tried on a line of Iraq: with the notice taken out the reader of today gives `copernicus`, data only. The corrected lines of all four countries hold the notice letter for letter (Turkey 193 of 193, Iraq 142, Syria 79, Indonesia 541), and they are in force.

### 3.1 Copernicus: checked in the licence itself

The credit that the engine had was written from memory. It was compared on 26 December 2026 with the licence text "Licence for Copernicus DEM instance COP-DEM-GLO-30-F Global 30m Full, Free & Open"
(`/Volumes/LaCie/morocco-museum-raw/datasets/elevation/licence/copernicus-dem-licences-2025-02-21.pdf`).

- Article 4 allows copying, distribution, communication to the public and adaptation. Article 5: free of charge.
- Article 6(a), data that was **not changed**: "© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved."
- Article 6(b), data that was **changed**. Relief shading is a change, so **this is the museums' line**:

  > produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved

- Article 6(c), to be added:

  > The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30

- Article 6(d): nothing may suggest that they endorse the museum. Article 6(e): who passes the data on, passes these duties on.

**The 90 m set has a licence of its own**, in the same document ("COP-DEM-GLO-90-F Global 90m Full, Free & Open"). Its article 6(a) is the same notice, so the rule of section 3.0 fits both. But its sentences 6(b) and 6(c), which a map needs, **name the other product**: "WorldDEM™-90" in the place of "WorldDEM-30". A map with a 90 m square in it adds these two:

  > produced using Copernicus WorldDEM™-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved

  > The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM™-90

Egypt's credit has 6(b) word for word. **The sentence of 6(c) was found nowhere in Egypt's map document and map tools.** Egypt should add it; that is a matter for the lead, not for E-09. Turkey's older lines said "Airbus 2017-2018", which is wrong; the corrected ones, now in force, say 2014-2018.

### 3.2 The credits

| Data | Licence | Credit, word for word |
|---|---|---|
| Copernicus DEM, 30 m; and 90 m where it is used | its own; data only | 6(b) and 6(c) above, for each set in the map |
| ESA WorldCover 2021 | CC BY 4.0 | "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium", with "CC BY 4.0" |
| OpenStreetMap | ODbL 1.0; data only | "© OpenStreetMap contributors", with a link to `https://www.openstreetmap.org/copyright`, and "ODbL 1.0" |
| Natural Earth | public domain ("All versions of Natural Earth raster + vector map data found on this website are in the public domain.") | "Made with Natural Earth." |
| geoBoundaries | by file, section 2.4 | "geoBoundaries", the source of the file and its licence |
| Itiner-e | CC BY 4.0 | the credit of `contracts/routes.md` |

The full line for the land:

> Relief: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30. Land cover: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium, CC BY 4.0. Rivers and coast: © OpenStreetMap contributors, ODbL 1.0. Seas and land abroad: made with Natural Earth.

**Where it stands.** In the metadata of each archive. On the page of the licences. On **every** map: the atlas, a map in a story, a still map. The locator has only Natural Earth, geoBoundaries and rivers: its credit names only what it holds.
A layer that is not in the map is not in its credit; the builder makes the line from the layers that it drew. **The whole line stands on every map. There is no short form**, on a narrow screen either: it may fold under the map, but its words are in the page and need no script.

**ODbL.** A file of shapes or lines that was made from OpenStreetMap is a database made from it. It stands in a file of its own, with the licence and the credit in its head, and is offered under ODbL. A **picture** with these lines in it needs the credit alone. No ODbL file is mixed with one of another licence.

**CC BY-SA.** Turkey's provinces (TUR ADM1) are under CC BY-SA 2.0. The rule is that of `contracts/inscriptions.md`, section 1a: the file `schema/geo/units-1.json` stands by itself under CC BY-SA 2.0, with that licence and the credit at its head, and is marked on the map that shows it. It is never joined with the districts (TUR ADM2, ODbL) in one file. That a place lies in a province is a fact and goes into its record.

## 4. The land

### 4.1 The model

Egypt's map, which is live. Its tools are the pattern: `/Volumes/country-build/reference/egypt-museum/tools/maps/` (`build_basemap.py`, `geodata.py`, `build_geo.py`, `build_placemap.py`, 2,676 lines with the small ones) and its document `docs/engineering/07-maps.md`. What they do for Egypt alone (the Nile, 27 governorates, latitude 22) becomes a setting or goes.

- Web Mercator; tiles of 512 × 512 pixels; WebP, quality 80; PMTiles version 3. Two archives, one for each theme.
- Layers from below: relief; scrub; cultivated land; wetland; built land; rivers and canals; water; shore. **No name, no border, no road, no point.** Egypt's step 7, the border, is left out for the eight museums: their law says that borders are overlays, off at first.
- The land abroad is drawn as flat land without relief, from Natural Earth. The map fades to the background of the page at the edge of its frame.
- The colours are the museum's own: `site/map-styles.json`, with a `background` that is the page's `--bg`. The engine has no colours of its own. The concepts of Turkey, Iraq and Syria name no map colours yet.

### 4.2 Zooms

- **Zooms 4 to 10** for the whole frame.
- **Zooms 11 and 12** only where people live. Egypt draws them where crops, trees and built land cover 0.4% of a tile. In Indonesia trees cover nearly everything, so that rule would draw every tile. The rule here: crops (40) and built land (50) only, **and** the tile touches the country, and at most `detail_tiles` tiles; when there are more, those with the most built land come first.
- No zoom 13 or more. The heights have 30 m; a finer map would be invented.

### 4.3 How many tiles, and what they cost

Computed from the boxes of section 2.5. Zooms 4 to 10 are exact for that box. Zooms 11 and 12 are an **estimate** with Egypt's shares (10.4% and 6.9% of the tiles of its frame). The sizes are an estimate from Egypt's bytes per tile (30.4 and 55.2 million bytes for 5,711 tiles).

| | Turkey | Iraq | Syria | Indonesia |
|---|---|---|---|---|
| tiles, zooms 4–10 | 2,021 | 1,290 | 557 | 9,416 |
| the same, with an edge of 2° and 1.5° | 3,353 | 2,256 | 1,352 | 11,778 |
| all tiles of zooms 11 and 12 | 27,454 | 17,346 | 7,430 | 134,925 |
| tiles of one archive, estimated | 4,100 | 2,600 | 1,100 | 19,700 |
| size of the two archives, million bytes | 22 and 40 | 14 and 25 | 6 and 11 | 105 and 191 |
| **Class A operations to upload both** | 2 | 2 | 2 | 14 |

A file up to 64 MiB is one Class A operation; a larger one is `ceil(size / 32 MiB) + 2`. **The number of tiles does not cost writes; the size of the archive does.** UAT and production are two uploads: 40 operations for all four museums, of about one million a month for the whole family.
A PUT that fails its condition still counts as an operation. So the upload is asked for once, by the founder, after the list was checked.

**Never upload tiles as single files.** Indonesia's would cost about 39,000 operations for each bucket.

An archive never changes under its name. A new build has a new name: `<theme>-<yyyymmdd>.pmtiles`. The old one stays in the bucket until a person deletes it.

Time: Egypt's build took about 29 minutes with four processes. For Indonesia nothing was measured.

## 5. Borders and disputed land

1. **The land and the locator have no border line.** The locator shows the coast and the rivers. When a museum wants the shape of the country in the locator, it names the file and the note in its settings; the engine has no default.
2. **A border is an overlay**, off at first, with its source and its date in its name: "Governorates of Syria, 2017, United Nations". The page is whole without it. **The year of the shapes stands on the map**, beside the name of the overlay and in the legend: Indonesia's has 34 provinces (2017), Iraq's has Halabja inside Al-Sulaimaniyah (2022).
3. **Only a border that the museum's frames allow.** `ingest/maps.json` has one row for each overlay, and each row names the section of `docs/engineering/05-editorial-frames.md` that allows it. Without that, the build stops.
4. The note stands beside the map as text, not in the picture, and is the same as on the pages.

**Overlays: none by default.** Each museum's map order takes its layers from its `03-information-architecture.md`. What the four documents ask for (read on 26 December 2026):

| Museum | Section | The map shows | Lines that a visitor may turn on | Note |
|---|---|---|---|---|
| Turkey | 2.22 | relief, rivers and coast; the places of one level; each region with a still map | borders, off at first; "each one names its source and date" | on a contested subject, the note of its page |
| Iraq | 2.22 | cities, tells and monuments; the list by the five parts, each with a small map | borders, off at first; each with source and date | disputed territories; block 5, on mass graves and sites |
| Syria | 2.23 | the drawing of the country; the places of the five lands, one file of points for each land | boundaries, off; each with source and date | the Golan, on every map, as text beside it and linked |
| Indonesia | 2.31 | the places by island group; seven still maps; seas and straits | "none at first. A visitor may turn boundaries on"; source and date | Papua, when Papua is in view |

So all four ask for one kind of overlay: the borders of today with a source and a date. **None asks for the lines of routes, for the secondary roads, or for the borders of a former state.** Those are built only when a museum's document asks for them.
In Indonesia "a point under a frame has a name and no picture".

The sentences below come from `05-editorial-frames.md` and `03-information-architecture.md` of each museum, and from `RULINGS-REVIEW-1.md` (point N3, for Papua). For Indonesia both were read in `/Volumes/country-build/work/concepts/indonesia/`. The builder copies a sentence from the museum's file of that day, not from this table.

| Museum | Place | What the museum's documents say | What the tools do |
|---|---|---|---|
| Syria | the Golan | on every map: "The Golan, which Israel has held since June 1967. The UN's term is “the occupied Syrian Golan”." | the note on every map. Overlays only from ADM1 to ADM3 (United Nations). SYR ADM0 is **never** used: it cuts the Golan off without a word |
| Syria, Turkey | Hatay | "the Sanjak of Alexandretta, today's Hatay in Turkey"; in Turkey "the Sanjak of Alexandretta, today's Hatay" | an overlay of the years before 1939 needs a source of its own; none is in the harvest |
| Turkey | Cyprus | outside the museum's borders | land abroad, no overlay |
| Iraq | "the territories that the constitution calls disputed" | that wording | no line around them: no file in the harvest has one |
| Iraq | mass graves, damaged sites | "This map does not show the places of mass graves. It leaves out details that could put a damaged or unguarded site at risk." | such points are dropped before a file is written, and counted; the sentence stands on the map |
| Indonesia | Papua | every map of Papua carries, and nothing more: "How this land became part of Indonesia is told on its own page, with the account of each side and the documents of the United Nations." | that sentence. It becomes a link when that page exists. No line around Papua, no word about its status |
| Indonesia | East Timor | on a map of East Timor: "the years of Indonesian rule, 1975 to 1999". It is told to 2002 and no further | outside in every file of today. It is land abroad, without an overlay |

5. Every still map and every list works **without scripts**. The atlas without scripts is the list of the areas, each with its still map.

## 6. What the tools write

| File | In git | Holds |
|---|---|---|
| `<out>/<theme>-<yyyymmdd>.pmtiles` | no; an asset of the release `media-packs` | the land; the credit in its metadata |
| `derived/tiles/tiles.json` | yes | name, size and hash of each archive (`tools/maps/tile-list.mjs`, which exists) |
| `site/static/map-<country>.svg` | yes, at most 40,000 bytes | the locator: coast, rivers, the frame. A page draws only its own point |
| `schema/geo/units-<level>.json` | yes, below 900 KB | the shapes of the units, made simpler by about 120 m, neighbours with one common line; `source`, `licence`, `credit`, `year` at the head |
| `schema/geo/water.json` | yes | the large rivers and lakes; ODbL when they come from OSM |
| `derived/geo/overlays/<name>.json` | yes | one overlay, with `source`, `licence`, `credit`, `date`, `note`, `frame` |

They write **no records**. The sources (`source/copernicus-dem`, `source/esa-worldcover`, `source/openstreetmap`, `source/natural-earth`, `source/geoboundaries`) stand in the museum's `schema/sources.json`, written by hand with the credits of section 3.

Joins: a shape is joined to a place record by an identifier only. geoBoundaries has none that the museums use, so `ingest/maps.json` holds the pairs `{ "shape": "Al-Sulaimaniyah", "place": "place/…" }`, made by a person or proposed by a tool and read by a person. The test: the point of the place lies in the shape. The name of a shape is never printed; the label of the place is.

A date on a map: the year of the data, as the file gives it. A file without a year is not used for an overlay.

## 7. What is left out, and why

- Every file that the licence reader holds. The tools ask `classOfLine` for each manifest line that they read, and stop with the list of what is held. No tool has its own idea of a licence.
- A withdrawn line, and a file whose hash is not that of its line.
- Names from OpenStreetMap and geoBoundaries: labels come from the museum's records, which passed the hard block and the name guard. **The hard block also reads the credits, sources and addresses that a file of the tools holds, at the door.**
- Bases, checkpoints, front lines, camps, and who holds a town today.
- Pictures of satellites, and every scan of a printed map (section 1).

## 7a. The scans of printed maps (`pcl-maps`): the series of the United States are accepted

1,233 scans of the University of Texas Libraries (Perry-Castañeda Library): 1,227 of the class `pd` or `us-gov`, and 6 of Iraq that are `read-only`. The library's own statement is **the same for every series**: "Most of the maps scanned by the University of Texas Libraries … are in the public domain". *Most* is no licence for one map. So the maker decides.

**Decided by the founder on 26 December 2026.** The series that agencies of the United States government made are accepted as public domain, as works of that government (`us-gov`). The series `historical`, and everything else, stays held until a person has looked at the sheet.

**The guard.** The tool reads the *maker's part* of the line: what stands after "credit 'University of Texas Libraries')". A line is accepted when **all five** are true:

1. Its class is `us-gov`, and its folder is not `historical`.
2. The maker's part has the word "Producer:".
3. After "Producer:" stands one of these names: "Army Map Service", "Defense Mapping Agency", "National Imagery and Mapping Agency", "National Geospatial-Intelligence Agency", "Central Intelligence Agency", "Director of Central Intelligence", "CIA" (as a word of its own), "Department of State", "Department of Defense", "U.S. Air Force". These are all the agencies in the lines of the four museums. No file name gives one, so the file name is not read.
4. The maker's part does not have the words "reproduced by". There the United States printed the sheet again, and another survey made it.
5. Its folder is not one of these three: `turkey-200k-k511` (Series K511, made by the British War Office), `turkey-800k` (Series K300, the same), `imw-1m` (the International Map of the World; no line names an agency as its maker). The folder is closed as a whole, because two museums describe the same sheets of `turkey-800k` in two ways: Syria's lines name the War Office, Turkey's name the Army Map Service.

Anything else is held, with the first test that failed as the reason.

| Museum | Accepted | Held | Of these held: `historical` | another maker, or none named | `read-only` |
|---|---|---|---|---|---|
| Turkey | 62 | 120 | 43 | 77 (`turkey-200k-k511` 60, `imw-1m` 10, `turkey-800k` 7) | 0 |
| Iraq | 145 | 23 | 23 | 0 | 6 |
| Syria | 75 | 26 | 22 | 4 (`turkey-800k` 3, `imw-1m` 1) | 0 |
| Indonesia | 763 | 13 | 13 | 0 | 0 |
| Together | 1,045 | 182 | 101 | 81 | 6 |

**What the accepted lines say about older surveys.** 747 lines of Indonesia name the Army Map Service as the maker and add that "many AMS sheets of the 1940s are reproductions of Dutch Topografische Dienst surveys"; they do not say which sheets. Iraq's 41 lines of `iraq-iran-253k-k501` name the Army Map Service and add "compiled from Survey of India and War Office sheets". They pass, because the maker that they name is the agency. The credit of such a map keeps these words.

An accepted map goes through `media`, never into the land. The engine's licence reader still holds all 1,227, because it stops at the words "not marked as copyrighted" in the library's statement: E-09, step 12, gives it this guard. For the 182 held scans E-09 writes `docs/work-orders/notes/pcl-maps-by-series.md`: each series with one example, the maker and the year where the lines have them, the reason, and the library's statement word for word.

| Series (folder under `maps/pcl/`) | Turkey | Iraq | Syria | Indonesia | Class in the lines | |
|---|---|---|---|---|---|---|
| `country` | 41 | 66 | 26 | 16 | `us-gov` | accepted |
| `historical` | 43 | 29 | 22 | 13 | `pd`; 3 of Indonesia `us-gov`; 6 of Iraq `read-only` | held |
| `city` | 0 | 5 | 2 | 0 | `us-gov` | accepted |
| `turkey-200k-k511` | 60 | 0 | 0 | 0 | `us-gov` | held |
| `iraq-iran-253k-k501` | 6 | 41 | 0 | 0 | `us-gov` | accepted |
| `iraq-jog-250k`, `syria-jog-250k` | 0 | 29 | 10 | 0 | `us-gov` | accepted |
| `syria-200k-k521` | 3 | 0 | 13 | 0 | `us-gov` | accepted |
| `sw-asia-250k-k502` | 0 | 4 | 10 | 0 | `us-gov` | accepted |
| `turkey-800k` | 7 | 0 | 3 | 0 | `us-gov` | held |
| `levant-500k-k421` | 0 | 0 | 7 | 0 | `us-gov` | accepted |
| `imw-1m` | 10 | 0 | 1 | 0 | `us-gov` | held |
| `onc-1m` | 0 | 0 | 1 | 0 | `us-gov` | accepted |
| `mediterranee-orientale-2m` | 4 | 0 | 2 | 0 | `us-gov` | accepted |
| `caucasia-253k-n561`, `europe-500k`, `tpc-500k` | 8 | 0 | 4 | 0 | `us-gov` | accepted |
| `ams-java_and_madura`, `…_100k` | 0 | 0 | 0 | 245 | `us-gov` | accepted |
| `ams-indonesia`, `ams-east_indies` | 0 | 0 | 0 | 200 | `us-gov` | accepted |
| `ams-sumatra`, `…_750k` | 0 | 0 | 0 | 73 | `us-gov` | accepted |
| `ams-borneo`, `…_250k`, `ams-southeastern_borneo`, `…_100k` | 0 | 0 | 0 | 119 | `us-gov` | accepted |
| `ams-new_guinea`, `…_500k` | 0 | 0 | 0 | 101 | `us-gov` | accepted |
| `ams-celebes` | 0 | 0 | 0 | 9 | `us-gov` | accepted |

## 8. A worked example

Syria, the frame of the thin slice, Palmyra (34.5522 N, 38.2695 E, Pleiades 668331).

The manifest line of the heights under it has this form (this one is from Iraq, `N29 E043`):

```json
{"source":"copernicus-dem-glo30","source_id":"Copernicus_DSM_COG_10_N29_00_E043_00_DEM","local_path":"land/copernicus-dem-glo30/Copernicus_DSM_COG_10_N29_00_E043_00_DEM.tif","license":"Copernicus DEM GLO-30 licence (free of charge, worldwide, any use incl. commercial and derivatives; required credit: '© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved'); copy on the AWS Open Data Registry bucket copernicus-dem-30m","license_class":"copernicus","file_size_bytes":37827489,"timestamp_utc":"2026-12-26T07:15:35Z","kind":"file"}
```

Palmyra lies in the squares `N34 E038` (heights) and `N33 E036` (land cover, 33 to 36 N, 36 to 39 E). With the engine of today, and the 45 squares of the edge, the build stops:

```
held: 79 files of the Copernicus heights: the class is "copernicus", and the statement closes the work
missing: extracts/syria.osm.pbf
nothing was written
```

With the rule of section 3.0 the first line goes. When the extract is there (section 12), the plan for Syria is:

```json
{"v":1,"country":"syria","frame":[33.5,30.7,44.5,38.9],"zooms":[4,12],
 "tiles":{"z4_10":1352,"z11_12":"by the land cover, at most detail_tiles"},
 "archives":["<dark theme>-20261227.pmtiles","<light theme>-20261227.pmtiles"],
 "class_a_operations":2,
 "note":"The Golan, which Israel has held since June 1967. The UN's term is “the occupied Syrian Golan”."}
```

One overlay, `derived/geo/overlays/governorates-2017.json` (its shapes are left out here):

```json
{"v":1,"name":"Governorates of Syria, 2017","date":2017,"on":false,
 "source":"geoBoundaries SYR ADM1: United Nations Cartographic Section and OCHA","licence":"CC BY 3.0 IGO",
 "credit":"geoBoundaries; United Nations Cartographic Section and OCHA; CC BY 3.0 IGO","frame":"05-editorial-frames.md, the Golan",
 "note":"The Golan, which Israel has held since June 1967. The UN's term is “the occupied Syrian Golan”.",
 "shapes":14}
```

## 9. Settings: `ingest/maps.json`

| Key | Default | Meaning |
|---|---|---|
| `frame` | `map.frame` of `museum.json` with an edge of 2° and 1.5° | west, south, east, north |
| `zooms` | `[4, 12]` | first and last |
| `detail_tiles` | 6,000 | the most tiles of zooms 11 and 12 |
| `osm` | none | the path of the extract, with its hash and the date of the planet |
| `units` | `[]` | the files of shapes that become `schema/geo/units-…` |
| `pairs` | `{}` | shape and place |
| `overlays` | `[]` | `{ "name", "from", "date", "frame", "asked_in", "note" }`; `asked_in` is the section of the museum's `03-information-architecture.md` |
| `notes` | `[]` | sentences for every map |
| `no_points` | `[]` | kinds and flags of records whose point is never given to a map |

An unknown key stops the tools.

## 10. The report

`<work>/report.json` and a table on the screen: files used and held, by source; squares without a file, with "sea" or "abroad"; squares of 90 m; tiles and bytes by zoom; Class A operations of an upload; the credit line; overlays with source and date; points that were dropped, as a number and never as a list of places.

## 11. What differs

| | Turkey | Iraq | Syria | Indonesia |
|---|---|---|---|---|
| Folder of the heights | `datasets/elevation/…` | `land/…` | `land/…` | `land/…` |
| Squares of 90 m | 9 | 4 | none | none so far |
| Folder of the land cover | `datasets/landcover/…` | `land/esa-worldcover-2021/` | the same | the same |
| Shapes pass today | yes | yes | yes | yes |
| Archive below 64 MiB | yes | yes | yes | no |
| Crosses the equator | no | no | no | yes: test names with S |
| What the land shows best | relief | rivers | relief, steppe | coast and islands |
| Note on every map | – | mass graves and sites at risk | the Golan | Papua, on its maps |

Do not build a land for Egypt or Morocco: they have their own.

## 12. Open points

Only what waits for somebody else. Everything else is decided above.

1. **Waits for the ground work: the extracts of OpenStreetMap**, and a manifest line for each (class `odbl`). They run. Without a line the ledger cannot say which planet a map rests on.
