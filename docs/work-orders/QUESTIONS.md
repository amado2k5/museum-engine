# Questions of the engine's orders

An order that seems to need a decision is a fault of the order. Write the question here, stop that order, and take
the next one that does not depend on it. Fable answers; a question that only the founder can answer is passed on.

Form of a question:

```markdown
## <date> · <order id> · <one line>

**The case.** <file, line, what the order says, what was found. A matched entry of the hard block is given by its number only.>
**The options.** <each with what follows from it>
**What the work does meanwhile.** <the stricter reading, or "this order waits">
**Answer.** <empty until answered, then the answer with its date and who gave it>
```

| Date | Order | Question | Who answers | Answer |
|---|---|---|---|---|
| 27 December 2026 | E-15 | May a page link to a view of the moving map? | Fable | Yes, by option (b): 27 December 2026, session eight-countries |
| 27 December 2026 | E-09 | Syria's dark map fades into a ground that is no longer the page's | Fable | |
| 27 December 2026 | E-09 | The manifest lines of the extracts of Sudan and Algeria are missing | the ground work | |
| 27 December 2026 | E-09 | Syria's order S-60 gives an overlay a sentence as its `name` | Fable | |

## 27 December 2026 · E-15 · May a page link to a view of the moving map?

**The case.** `contracts/maps.md`, section 6a, gives a view an address: `/map/#8/34.5522/38.2695`, and a museum's own form such as `/map/#coast`.
The check `links` refuses both as a link in a page: `fragmentLinks` in `tools/check/built.ts` (line 218) passes over `:~:` and `q=` alone, and
`fragmentProblems` then asks for an element with that id. The order names neither the check nor such a link.
**The options.** (a) The check passes over `<zoom>/<lat>/<lon>` on the page with `data-fills="map"`; the museum's own form stays refused.
(b) It also asks the museum's `readAddress` whether the form is one of its own: a wrong word is then still found. (c) It stays as it is:
no page links to a view, and a view is shared from the address bar alone.
**What the work does meanwhile.** The stricter reading, (c). The check is unchanged, and the reference theme links to `/map/` only.
**Answer.** (b). On the page with `data-fills="map"` a link may lead to `<zoom>/<lat>/<lon>`, with or without `/<group>`, when its numbers lie inside the
bounds of the map, or to a form that the museum's own `readAddress` accepts. A wrong word is still an error, and every other page keeps the old rule.
The rule stands in `contracts/maps.md`, section 6a. Answered by the session eight-countries, 27 December 2026.

## 27 December 2026 · E-09 · Syria's dark map fades into a ground that is no longer the page's

**The case.** In `/Volumes/country-build/work/design/map-styles/syria.json` the dark `background` is `#212325`. Pull request 45 made the dark ground of
`registry/designs/syria.json` `#574A3F` (Syria's decision D14). Rule 3 of `map-styles` asks that the two are one colour, because the map fades into the page.
The files are decided, and E-09 may change no colour. The other seven museums pass.
**The options.** (a) The lead gives Syria's dark theme a `background` of `#574A3F` and looks at the other dark colours again: `point` must keep its contrast of 3
against twelve colours, the new ground among them. (b) The map keeps `#212325` as a frame of its own: then rule 3 needs an exception, and the edge of the map shows on the page.
**What the work does meanwhile.** The stricter reading. The check fails for Syria, and `inputs.ts` draws no archive for it. The trial of E-09 used Syria's design
of before pull request 45. `tests/maps.test.ts` names this one fault; its row goes with the answer.
**Answer.**

## 27 December 2026 · E-09 · The manifest lines of the extracts of Sudan and Algeria are missing

**The case.** The raw folders `sudan-museum-raw` and `algeria-museum-raw` are there, and neither has `manifests/harvest_manifest-osm.jsonl`. The six other museums have it.
`inputs.ts` stops for these two and names the line. The ground work writes one line into each, in the form of Syria's:

| | Sudan | Algeria |
|---|---|---|
| `source` | `openstreetmap` | `openstreetmap` |
| `source_id` | `planet-261221/sudan` | `planet-261221/algeria` |
| `sha256` | `85c6ca523a952e01c41b8c0cb23440eeb8a0e325f51b23b3e4f6d2f73b24c8cc` | `a916f48735bc960b87214abf940729c219d716efde12bf09dbcc9a730a232521` |
| `file_size_bytes` | 376355477 | 869495713 |

`local_path`, `source_url`, `license`, `license_class` and `timestamp_utc` are as in Syria's line, with the name of the country. Both hashes and sizes are those of the list
of the extracts; E-09 did not read the two files again.
**The options.** The ground work writes the two lines; or the two maps are built without `osm`, with the great rivers of Natural Earth alone.
**What the work does meanwhile.** Nothing for these two. Everything else of them reads as open: 415 squares of heights for Sudan and 458 for Algeria.
**Answer.**

## 27 December 2026 · E-09 · Syria's order S-60 gives an overlay a sentence as its `name`

**The case.** The page finds the file of an overlay by `name`: `derived/geo/overlays/<name>.json` (`site/kit/atlas.ts`, small letters, digits and dashes). S-60 writes the words
for the visitor there.
**The options.** (a) A key of its own for the words. (b) The tool makes the name of the file from the words: then a changed word moves the file.
**What the work does meanwhile.** (a): the new key `label` (`contracts/maps.md`, section 9). `inputs.ts` stops at a sentence in `name` and says so. S-60 needs one more key, no other change.
**Answer.**
