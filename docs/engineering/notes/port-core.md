# The port of the engine core

Set 2, branch `set-02-engine-core`, 26 December 2026. Source: `morocco-museum` at `f00275f`. This note says what moved, what
stayed behind, how to use the result, and what is still open. "Morocco D21" and "Egypt D358" name decisions of those museums.

## 1. How to run it

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript, no output files |
| `npm test` | every test, against `fixture/` (a few against `tests/fixtures/many/`) |
| `npm run fixture:build` | builds the test museum into `fixture/dist/` |
| `npm run fixture:check` | the 30 checks of records and sources |
| `MUSEUM_ROOT=<museum> node bin/museum.ts build` | `--out --only --limit --sample --with --assets` |
| `… museum.ts check [name …]` | all checks of records and sources, or the named ones |
| `… museum.ts check:built` | 11 checks of `dist/` |
| `… museum.ts check:browser` | the pages of `site/check-pages.json` in Chromium. Install it with `PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium` |
| `… museum.ts check:launch` | the 4 checks before a public opening; writes `derived/coverage.json` |
| `… museum.ts serve` | needs `tools/deploy/` and `workers/site/` (the deploy set) |
| `MUSEUM_ROOT=fixture node tools/ingest/base.ts && MUSEUM_ROOT=fixture node tests/lib/fixture.ts` | writes the records of Testland again |

`MUSEUM_ROOT` may be left out inside a museum. A build needs a git commit or `MUSEUM_EDITION_DAY` for its edition day.

## 2. Results

Read from the runs of 26 December 2026 on this branch.

| Run | Result |
|---|---|
| typecheck | passes |
| `npm test` | 957 tests: 947 pass, 0 fail, 10 skipped |
| `fixture:check` | 30 of 30 pass |
| `fixture:build` | 115 pages, 251 files; two builds are the same byte for byte (`diff -r`) |
| `check:launch` | 4 of 4 pass |
| `check:browser` | no problem: Chromium 161, 20 pages × 14 sizes, 2 scripted pages × 3 states |
| `check:built`, this branch alone | **10 of 11 pass. `manifest` fails**, because `tools/deploy/manifest.mjs` belongs to the deploy set |
| this branch merged with `set-03-engine-deploy` at `c5baa7a` (a trial on this machine, not pushed) | no conflict; typecheck passes; `check:built` 11 of 11; `serve` answers; 1,223 tests: 1,216 pass, 0 fail, 7 skipped |

The skipped tests: three wait for `tools/deploy/` and `workers/site/`; three need material that is not in the repository (a clone of
islam.museum, the harvested labels, the list of honorific names); four read the records of a museum and run in the second
test museum, which has none. `npm run ci` ends with `check:built`, so it fails until the deploy set is merged.

## 3. What a museum exports

`site/museum.ts` has one default export of the type `Museum` (`site/kit/museum.ts`).

| Field | Needed | Meaning |
|---|---|---|
| `styles` | yes | `sheet`: files joined into `/assets/site.css`; `own`: files served alone for one page family |
| `firstFonts` | yes | families that every page preloads; empty for system typefaces |
| `engineScripts` | yes | client scripts of the engine to serve |
| `themeColour` | yes | the browser frame in the dark and the light theme |
| `pages(ctx)` | yes | writes every page. `/` and `404.html` must exist |
| `vendor`, `site`, `classIndex`, `sharedNames`, `longView`, `llms`, `derive` | no | see the comments in the file |

`Ctx` has `store, museum, config, out, page(), notFound(), count(), records(), partial`.

Files a museum must have, with no fallback: `museum.json`, and in `schema/`: `sources`, `periods`, `areas`, `names-guard`,
`gaps`, `caution`, `closed-sites`, `living`, `contrast`; for an import from Commons also `belong`, `commons-places`,
`commons-us-grounds`. `site/check-pages.json` names one page of each family and the pages that a script fills.

Floors that `museum.json` states. A tool that needs a missing one stops and names it: `connections, same_point,
chapter_words, chapter_citations, chapter_pages, cornerstone_accounts, major_accounts, stories, guides, start_people,
typed_queries, min_nodes`.

## 4. The kit

`site/kit/views.ts` returns plain data and no HTML:

- `recordView`: everything that the page of one record has to say.
- `listView`: a list of records cut into pages. `azView`: the A–Z index of a list.
- `chapterView`, `areaView`, `crossingView`: a chapter, an area, one area in one chapter.
- `timelineView`: records under their chapters in the order of time.
- `rowOf`: one record as a row. `connections`: its related records in groups. `sourceRows`: its numbered sources.
- `chapterYears`, `hijriOf`: years in words. `distance`, `nearOf`: kilometres, and the nearest places and monuments.
- `homeOf`: the museum that owns a record. `letterOf`: the letter of a record. `repositoryUrl`: the link to the source code.
- `GROUP_CAP` 12, `GALLERY_CAP` 11, `PER_PAGE` 100: sizes of a page, which a caller can override.

`site/kit/parts.ts` returns HTML with classes that begin with `m-`:

- `figure`: a picture with alt text, caption, credit and licence. Holds the rules of section 5.
- `thumb`: the small picture of a list. `withheld`: the notice in the place of a picture.
- `credit`, `captionLicence`, `originalFile`: maker, exact licence, address of the original.
- `name`: a string of another script, marked and isolated. `honorific`, `hijri`: honorifics and Hijri years.
- `cites`: the note numbers. `sourceLine`: one row of the list of sources.

`site/kit/head.ts`, `head`: the whole head in a fixed order (`tests/head.test.ts` holds it).

## 5. The two picture rules

- A picture flagged `prophet-depiction`, or a record flagged `no-depiction`, never shows an image. No review mark opens it.
- `human-remains` and `image-withheld` wait. No file is made, packed or shown until the list `seen` of
  `schema/media-review/*.json` says who looked and when. Then human remains stand behind `<details>` with a blurred preview,
  and the sharp picture is a link, so it works without JavaScript.
- No record with one of these flags gets a preview card.

Tests from both sides: `figure`, `no-depiction`, `media-review`, `check-media-review`, `check-media`, `pack-plan`, `checks`.

## 6. File map

249 files have the same path as in Morocco. These moved:

| Morocco | Engine |
|---|---|
| `tools/ingest/lib/paths.ts` | `tools/lib/paths.ts` (`ENGINE`, `ROOT`, `DATA`, `RAW`, `WORK`); Python: `tools/lib/museum.py` |
| `tools/ingest/lib/country.ts`, `site/config/site.json` | `config()`, `country()`, `hosting()`, `family()` of `tools/lib/config.mjs` |
| direct reads of `schema/*.json` | `tools/lib/schema.ts` (`schema`, `museumSchema`, `mergeSchema`) |
| script ranges in `html.ts` and the font tools | `site/lib/scripts.ts` |
| `/${cls}/${slug}/` in many files | `site/lib/address.ts` |
| `site/templates/record.ts, lists.ts, axes.ts, shell.ts` | data: `site/kit/views.ts`; head: `site/kit/head.ts`; plain pages: `site/reference/` |
| `site/templates/parts.ts` | `site/kit/parts.ts`, `site/lib/labels.ts` |
| rulers of `site/templates/calendar.ts` | `site/lib/rulers.ts` |
| cards by picture, `tools/media/share.ts` | cards by record, `site/lib/cards.ts`: `/media/cards/<class>/<slug>.jpg` |
| `site/config/openings.json`, halls, doors, lands | `store.chapters`, `store.areas`, `inChapter`, `inArea`, `inCrossing` |
| `unflaggedProphet` in `tools/check/records.ts` | `tools/ingest/lib/no-depiction.ts` |

New: `bin/museum.ts`, `site/lib/{floor,search-rules}.ts`, `site/reference/`, `tools/lib/floors.ts`, `tools/fonts/ranges.ts`,
`tests/serve.test.js`, the checks `claims, scripts, positions, floor, ledes, engine-pin, own-design, registry, depiction, coverage,
places-complete, focus-ring`, `fixture/`, `tests/fixtures/many/`.

## 7. What did not come over

| Removed | Why |
|---|---|
| `tools/ingest/lib/tifinagh.ts` and its test | a transcription for one country |
| `tools/check/territory.ts`, `site/templates/territory.ts`, the Western Sahara points of the launch check | one country's question |
| `tools/check/residue.ts` | looked for words of the museum before Morocco |
| `site/lib/turns.ts`, `site/lib/openings.ts`; templates `doors, halls, home` | Morocco's own design ideas |
| templates and scripts `connections, model, room, show, surprise, today, av, calendar, exhibit, library, about, arabic, story`; all styles | page modules and look. The libraries below them stayed (`calendar.ts`, `succession.ts`, `story.ts`) |
| `tools/library/` (`ocr-queue.py, ocr-vision.py, two_readings.py, modern-documents.json`), `tools/cite/fetch-cited.py` | the engine downloads no source and runs no OCR (founder, 26 December 2026; decision E12) |
| `tools/dev/share-card.ts`, `tools/making-of/board.mjs` | drew Morocco's card; made Morocco's journal page |
| `tools/maps/tile-list.mjs` | **not ported, and in nobody's list of this set**: see section 10 |
| tests `arabic, check-residue, check-territory, connections, faces, model-viewer, name-plate, ocr-queue, openings, room, states-page, tifinagh`, `tests/library/` | their subject is not here |
| browser check: Room mode, story shows, remote control, the line "where and when" | the same |
| base schema: classes `hall, door, land`; licence `morocco-pd`; 13 Wikidata types; kinds such as `taifa, caidat, douar, ksar, medina, mellah, zawiya, riad, dahir` | words of one country. A museum adds its own |

## 8. The founder's rules, and where they are

**A copied engine carries what no search for the old country's name finds.** The instances, with the old value:

| Morocco, file and line | Old value | Now |
|---|---|---|
| `tools/check/launch.ts:22` | stories 20, guides 50, people 40, typed queries 12 | `floors.stories, guides, start_people, typed_queries` |
| `tools/ingest/lib/chronology.ts:23` | first sure year 40 | `first_sure_year` in `schema/periods.json` |
| `tools/ingest/lib/chronology.ts:32` | first dated year −264 | `first_dated_year`, the same file |
| `tools/ingest/lib/chronology.ts:59` | first days of chapters | `first_days`, the same file |
| `tools/ingest/lib/odd-facts.ts:20–21` | Arabic not before 600 | `later_languages`, the same file |
| `tools/ingest/lib/odd-facts.ts:31–34` | politicians only after the chapter of the conquest | `public_life_from`, the same file |
| `site/scripts/search-keys.js:101–111` | `skeleton()`: one fixed rule for Arabic names in French spelling | `FOLDS`; the museum selects rows in `schema/search-folds.json` |
| `site/scripts/search-keys.js:272` | titles such as "moulay", "lalla" | `own.titles`, the same file |
| `site/lib/search.ts`, `provincesOf` | provinces and prefectures | `unitsOf` with the `levels` of `schema/admin.json` |
| `site/config/site.json`, `long_view` | shares of a long view | `longView` of `site/museum.ts` |
| `schema/{start-objects,first-rank,to-see,search-guides}.json` | start lists, guides, typed queries | files of the museum; the engine has none |
| `site/lib/calendar.ts:598` | "surprise" list, 8 for each chapter | a parameter, `most`, without a default |
| `site/scripts/show.js:153` | a slide every 20 seconds | not ported |
| `tools/check/browser.ts` | a list of Morocco's pages | `site/check-pages.json` of the museum |
| `tools/ingest/lib/flags.ts:71` | "Egyptian mummy" was known, "Nubian mummy" was not | any word for a people |
| `tools/ingest/lib/commons-media.ts:148` | public-domain templates of a list of countries | list with Indonesia, Pakistan and Yemen added, and always the home country |

Limits that stayed because they hold for any museum: page weight (`tools/check/built.ts:16`), search result ranks 200, 10 and
20 (`tools/check/search.ts`), 12 pictures for a record, 200 pixels as the least side, 60 names in a search file, 180 ms before
a search starts. No workflow timer was in the files of this set. Decision numbers in comments name their museum.

**Page head.** `site/kit/head.ts`, `tests/head.test.ts`. **Browser.** 14 sizes with 740 × 360 and 844 × 390, the slow network,
three states for each scripted page: `tools/check/browser.ts`, `tests/browser.test.ts`.

**Focus ring (Egypt, pull request 43).** `tools/check/focus-ring.ts` takes four pictures of a control, alone and in company,
with and without the focus, and compares the pixels of the ring. `tests/fixtures/focus/covered.html` must fail and
`clear.html` must pass. The rule itself is in `site/reference/styles/base.css`.

**A flag needs a check with other eyes.** (a) The review mark: section 5. (b) `flagBeforeRules` runs first in `recordLine`
(`tools/ingest/lib/jsonl.ts`), and `wdEntities` keeps the marks of a statement that a rule leaves out (`never`).
(c) `candidates` in `tools/check/depiction.ts` reads titles, tags, descriptions and subject terms with a word list of its own.
Each hit is flagged, or cleared by name with a reason: `clear` in `schema/media-review/`, `cleared` in `schema/no-depiction.json`.

**One importer (E12).** `tools/ingest/lib/manifest.ts` reads the manifests line by line and knows a withdrawn line.
Removed ids: `lib/formerids.ts`, `tools/ingest/former.ts`, `schema/former.json`. There is no ledger yet: the lead designs it.
The word "frozen" is gone.

**Workflow versions (E13).** `engine-pin` asks for the pinned version, and for `main` in the three callers of E13.

## 9. Faults that the tests found in the port, now repaired

- The lines "written by an AI model", "changed by an AI model" and "built by AI agents", and the note in the open data, had lost those words.
- "Old Arabic" counted as the Arabic of today.
- A museum without rulers, first ranks, English titles or `content/` stopped the build.

## 10. Open points

1. `check:built` needs the deploy set for `manifest`. Merge this branch after `set-03-engine-deploy`, or accept a red `npm run ci` in between.
2. `tools/maps/tile-list.mjs` has no owner in the new engine.
3. The task names `Claude Fable 5.2` for the commit line. The model that did this work is Claude Opus 5.6.
4. My readings, to confirm: a date `ka` holds the year itself (`-300000`); a withdrawn manifest line has `_withdrawn`;
   `registry/subjects.json` is `{ "subjects": [{ "id", "home" }] }`; the review mark lives in `schema/media-review/`, list `seen`.
5. `tools/lib/config.mjs` does not check the added keys of `museum.json`: `map.outside`, `letters` of a `latn` script, the names of `floors`.
6. The page of a shared subject links to `https://<home>.islam.museum/<class>/<slug>/`. It breaks if the home museum has its own word for that class.
7. A record below the floor has no page; its address leads to its row in the A–Z list.
8. `ledes` finds raw descriptions by their form only. `depiction` sees a Wikidata statement only when it is a fact on the record.
9. `flagsFor`, `flagsOf` and `imFlags` are library functions. No entry point in the engine calls them: the importer must.
10. `tools/fonts/fetch-text.py` downloads typefaces, and `tools/media/transcribe.py` drafts captions from sound. Both stayed; neither reads a source.
11. `tools/ingest/quran-*` and `honorifics.ts` read a local clone of islam.museum (`IM_REPO`).
12. `LONG_AGO` in `living.ts` and `properNames` in `house-style.ts` hold historical words of the wider region.
13. Films, sounds and models are shown with the browser's own player or a link; there is no 3D viewer.
14. `tools/dev/graph-local.mjs`, the check `ready` and `min_nodes` wait for `tools/graph/`.
15. Four tests over a museum's records run on an empty museum and are skipped. They should also run on Testland.
