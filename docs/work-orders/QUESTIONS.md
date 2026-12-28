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
| 27 December 2026 | E-09 | Syria's dark map fades into a ground that is no longer the page's | Fable | Option (a), 27 December 2026, the lead |
| 27 December 2026 | E-09 | The manifest lines of the extracts of Sudan and Algeria are missing | the ground work | asked of the ground work, 27 December 2026 |
| 27 December 2026 | E-09 | Syria's order S-60 gives an overlay a sentence as its `name` | Fable | The key `label`, 27 December 2026, the lead |
| 27 December 2026 | E-11 | Under which licence are the `summary` texts in `data/` of islam.museum? | the founder | |
| 27 December 2026 | E-02 | Who wrote the words of a copied record, when it cites books whose licence nobody read? | Fable | 27 December 2026 |
| 27 December 2026 | E-02 | A copied record that ends before it begins | Fable | 27 December 2026 |
| 27 December 2026 | E-02 | Relations of islam.museum that the contract drops and the engine could hold | Fable | 27 December 2026 |
| 2026-12-27 | E-13 | The copy of the contract on the disk of the country builds is older than the one in the repository | Fable | 27 December 2026 |
| 2026-12-27 | E-13 | A picture record has two keys more than the example of section 9.1 | Fable | 27 December 2026 |
| 2026-12-27 | E-13 | Princeton's 753 lines would pass the gate | Fable | 27 December 2026 |
| 2026-12-27 | E-13 | The Smithsonian's names of donors and makers have no fact key | Fable | 27 December 2026 |
| 2026-12-27 | E-13 | Chicago and Wellcome files give no page of the holder | Fable | 27 December 2026 |
| 2026-12-27 | E-13 | `Probably made in` of the Met with a country and a city | Fable | 27 December 2026 |
| 2026-12-27 | E-13 | The graph's hand-read statements do not hold `from_place` yet | a person | 27 December 2026 |
| 2026-12-27 | E-01 | A place whose only names are in Arabic letters: is it a record? | Fable | 27 December 2026 |
| 2026-12-27 | E-01 | Do pages that a program made say that a place is known? | Fable | 27 December 2026 |
| 27 December 2026 | E-11 | Iraq has 155,488 texts in Oracc, and the contract stops at 20,000 | Fable | |
| 27 December 2026 | E-11 | The content-safety rule holds one Old Javanese charter (entry 18) | a person | |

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
**Answer.** Option (a). The design is the truth: the dark `background` becomes `#574A3F`, and the other dark colours are looked at again. Done in amado2k5/syria-museum, pull request 33 (its decision D17); the copy in `tests/fixtures/maps/styles/syria.json` is the same file. Answered by the lead, Claude Opus 5.6, 27 December 2026.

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
**Answer.** The lead asks the ground work for the two lines, 27 December 2026. Until they are there `inputs.ts` stops for these two.

## 27 December 2026 · E-09 · Syria's order S-60 gives an overlay a sentence as its `name`

**The case.** The page finds the file of an overlay by `name`: `derived/geo/overlays/<name>.json` (`site/kit/atlas.ts`, small letters, digits and dashes). S-60 writes the words
for the visitor there.
**The options.** (a) A key of its own for the words. (b) The tool makes the name of the file from the words: then a changed word moves the file.
**What the work does meanwhile.** (a): the new key `label` (`contracts/maps.md`, section 9). `inputs.ts` stops at a sentence in `name` and says so. S-60 needs one more key, no other change.
**Answer.** Option (a), the key `label`. S-60 is changed in amado2k5/syria-museum, pull request 33. Answered by the lead, Claude Opus 5.6, 27 December 2026.

## 27 December 2026 · E-11 · Under which licence are the `summary` texts in `data/` of islam.museum?

**The case.** `contracts/im.md` said CC0 of them, and `site/lib/meta.ts` said CC BY-SA 4.0. The files of `amado2k5/islam-museum` can be read both ways. `LICENSE-CONTENT.md` puts `data/` under CC0 1.0 and calls it
"structured facts"; it puts `content/` under CC BY-SA 4.0 and calls it "prose, all languages". `docs/sources-policy.md` says that the museum's own text is CC BY-SA 4.0 and its data CC0. A `summary` is running
text of the museum, and it stands in `data/<class>/<slug>.yaml`. No file names it.
**The options.** (a) CC0, by the folder: the descriptions stay in the main data files, and the sentences on CC BY-SA in `site/lib/licence.ts` and `contracts/im.md` go. (b) CC BY-SA 4.0, because it is prose: then it is also to be
decided whether these records go into data files of their own, as section 1a of `contracts/inscriptions.md` asks of every other text under that licence. A place with a point from OpenStreetMap could then not carry
such a description. In both cases one line in `LICENSE-CONTENT.md` that names `summary` ends the doubt.
**What the work does meanwhile.** The stricter reading, (b), without files of their own: each data file that holds such a text says so in its licence, with the credit. No record of the eight museums has one today; order E-02 brings the first.
**Answer.**

## 2026-12-27 · E-13 · The copy of the contract on the disk of the country builds is older than the one in the repository

**The case.** `contracts/objects.md` (merged, #36) and `/Volumes/country-build/work/engine-docs/contracts/objects.md` differ: the older one turns `berlin-muenzkabinett` off and waits for the founder, the newer one turns it on with a cap of 12 (`contracts/objects.md:198`, `docs/decisions.md`).

**The options.** follow the repository; or copy the older file over it.

**What the work does meanwhile.** The importer follows the repository's copy, the order and the decision. Step 3 (copy the contract) was already done on `main`, so nothing was copied.

**Answer.** Answered by the session eight-countries, 27 December 2026. The contract of the repository holds. The copy on the disk is outdated and stays as it is.

## 2026-12-27 · E-13 · A picture record has two keys more than the example of section 9.1

**The case.** The example at `contracts/objects.md:488` has no `file.fmt`, which section 7 (step 3) asks for and the importer writes, and no `x.sha256`; the gate adds it to every media record (`tools/ingest/lib/gate.ts:765`). So the records cannot equal the example letter for letter.

**The options.** add the key to the example; or the gate leaves it off (it is what the second reader of a framed page rests on).

**What the work does meanwhile.** The gate is not touched. Every other key of the two records of 9.1 is compared.

**Answer.** Answered by the session eight-countries, 27 December 2026. Both keys stay. They stand in the example of section 9.1 now.

## 2026-12-27 · E-13 · Princeton's 753 lines would pass the gate

**The case.** Section 8 (`contracts/objects.md:457`) says these lines are refused; `Gate.mayUse` (`tools/ingest/lib/gate.ts:634`) lets a line of a class that may only be linked give facts and a link.

**The options.** the importer holds every record whose line may not be copied; or it takes facts from link-only lines, as the gate allows.

**What the work does meanwhile.** The importer holds them and lists them in the report (the stricter way).

**Answer.** Answered by the session eight-countries, 27 December 2026. The lines stay held. Section 8 stands.

## 2026-12-27 · E-13 · The Smithsonian's names of donors and makers have no fact key

**The case.** `contracts/objects.md:158` asks for `name` "as facts"; the list of fact keys in section 3 has no key for it, and the names are of living and dead persons.

**The options.** a new key (`maker`, `donor`); or leave them out.

**What the work does meanwhile.** Left out.

**Answer.** Answered by the session eight-countries, 27 December 2026. Donors stay out. Makers come later, as a wish of its own. Provenance and earlier owners are carried now (facts `provenance` and `previous owner`).

## 2026-12-27 · E-13 · Chicago and Wellcome files give no page of the holder

**The case.** Section 3 wants `src[0].url` to be the page at the holder; neither file has one.

**The options.** the address of the manifest line (the holder's programming interface); or an address built from the number.

**What the work does meanwhile.** The address of the manifest line. No address is built.

**Answer.** Answered by the session eight-countries, 27 December 2026. No machine address is shown as the page of the holder. One table of patterns (`PAGES` in `tools/ingest/lib/holders-read.ts`; contract, section 5) holds Chicago, Washington and Wellcome, each opened with two things. Without a page the object keeps the address of the manifest line as the source of its data; a picture without a page is held, because the check `records` asks for one.

## 2026-12-27 · E-13 · `Probably made in` of the Met with a country and a city

**The case.** `contracts/objects.md:233`: a wider place given without a doubt takes `from_place`. With `geographyType` "Probably made in" the words of doubt stand over all the place fields, so it is open whether the country is "given without a doubt".

**The options.** no edge at all; or `from_place` to the wider place.

**What the work does meanwhile.** No edge (the stricter way); the words stand in the fact.
**Answer.** Answered by the session eight-countries, 27 December 2026. No edge. The words stay in the fact.

## 2026-12-27 · E-13 · The graph's hand-read statements do not hold `from_place` yet

**The case.** Step 4 of the order names four files for `from_place` and asks for `npm test` without a failure. The graph has two more places: the list `REL_TYPES` of `workers/graph/src/statements.js` (a test compares it with the schema) and `tests/graph/statements.json`, which "is changed by hand, on purpose, after a person has read the new text as Cypher" (`tests/graph/statements.test.ts:4`).
**The options.** (a) A person reads the four texts and changes the file: under `relationships` a new row `FROM_PLACE`, the text of `MINTED_AT` with `FROM_PLACE` for `MINTED_AT`; in `PATH_DIRECT`, `PATH_HOLDER` and `PATH_ANY` of `worker`, `|FROM_PLACE` after `|MINTED_AT`. Nothing else differs. (b) `from_place` stays out of the graph, which its schema and its tests do not allow for today. Also open: whether `from_place` belongs in `PROVENANCE_TYPES`; the contract does not say, and it is not there.
**What the work does meanwhile.** `REL_TYPES` holds `FROM_PLACE`. `statements.json` is not changed, so one test fails until a person has read the texts: "every statement is, word for word, the one that a person has read".

**Answer.** Answered by the session eight-countries, 27 December 2026. Accepted. The second reader of the order, an AI model, read the four texts as Cypher and found the change right and safe; `tests/graph/statements.json` is changed exactly as option (a) says. Still open: whether `from_place` belongs in `PROVENANCE_TYPES`.

## 27 December 2026 · E-02 · Who wrote the words of a copied record, when it cites books whose licence nobody read?

**The case.** Since pull request 61 the check `sources` refuses a record whose words rest on a source without a known licence. A copied record cites up to twelve books and pages of islam.museum's own list, and none has a licence class. The check reads the notes of the dates, a long label and `x.im` as words of those books. On the harvest that is 586 of 958 copied records of Iraq and 279 of 436 of Turkey.
**The options.** (a) The record says that islam.museum wrote these words (`x.s.notes`, `x.s.im`), and the check believes it as it believes every other number in `x.s`. (b) Such dates lose the number of the book and rest on islam.museum alone; then the page no longer shows where the date is from. (c) A person reads the licence of every cited source first.
**What the work does meanwhile.** (a) for notes and `x.im`. A label has no number of a source, and a test of the check refuses one; so the 56 records with a label of more than 12 words name islam.museum alone. A record that does not say so is read as strictly as before, and nothing is taken out of the check. The words then count as islam.museum's, so the file stands under CC BY-SA 4.0.
**Answer.** Answered by the session eight-countries, 27 December 2026. (a), as it is built (decision E39).

## 27 December 2026 · E-02 · A copied record that ends before it begins

**The case.** Order E-02, step 9: such a record "is copied as it is, and stands in `im-suggestions.md`". The check `records` refuses every record with an end before its start. No published record of this commit has the fault; a later one could.
**The options.** (a) The import stays red until islam.museum corrects the record or `leave_out` of `ingest/im.json` names it. (b) The importer leaves both dates out and lists the record.
**What the work does meanwhile.** (a): the importer does what the order says, and the check is not changed.
**Answer.** Answered by the session eight-countries, 27 December 2026. (b). Both dates stay out of the record, and the row stands in `im-suggestions.md` with both dates and the source: an import must not stay red for one record of another museum. The check is not changed.

## 27 December 2026 · E-02 · Relations of islam.museum that the contract drops and the engine could hold

**The case.** `contracts/im.md`, section 3.2, drops every predicate that its table does not name. Among them are `made_in`, `influenced_by` and `commissioned`, for which `schema/predicates.json` has words.
**The options.** Three rows more in the table (`PRED` in `tools/ingest/lib/im-build.ts`); or they stay out.
**What the work does meanwhile.** They stay out, and `im.md` counts them by predicate.
**Answer.** Answered by the session eight-countries, 27 December 2026. `made_in` and `commissioned` come in. `influenced_by` comes in only with its source and with the doubt of islam.museum. No predicate whose meaning differs from ours is added.

## 2026-12-27 · E-14 · The sidecars of Iraq have no manifest line

**The case.** Iraq now has pictures of Commons: 7,594 lines, 6,641 files, 70 sets. None of their sidecars has a line. The contract stops the step then (section 4), and names the request to the ground work.
**The options.** (a) The ground work writes the lines, as it did for Turkey, where every sidecar has one today. (b) The importer reads the sidecar without a line, which the contract forbids.
**What the work does meanwhile.** It stops with the message. Until the lines are there, Iraq takes `wikimedia-commons` out of `sources`.

## 2026-12-27 · E-14 · A reason that stands only in the templates

**The case.** The contract writes the fact as `Public domain; Commons category: …`. With the field `templates` the reason often stands in no category at all, only in a template.
**The options.** (a) `Commons category: …` all the same, which is not true. (b) `Commons template: …`, by where the name stands.
**What the work does meanwhile.** (b). A name that stands in both is written as a category.

## 2026-12-27 · E-14 · "Licence Ouverte" and the pictures of DVIDS

**The case.** Both are open points of the contract (section 13, 6 and 7), and both wait for the founder.
**What the work does meanwhile.** No picture under "Licence Ouverte" is copied; the report lists them. DVIDS is off until a museum names it in `sources`.

## 2026-12-27 · E-14 · Templates that are on no list

**The case.** By their templates alone, 3,328 of the 9,857 files of Turkey that say "Public domain" name only the law of one country, or a template that the list does not have; 2,681 say "old" without an age. Common ones: `PD-old` 1,357, `PD-old-auto-expired` 933, `PD-France` 1,009, `PD-Ottoman Empire` 725, `PD-1923` 410, `PD-anon-expired` 102, `PD-USGov` 34.
**The options.** (a) They stay held. (b) The founder adds single names, for example `PD-USGov`, whose categories the group `government` already has in part.
**What the work does meanwhile.** (a). The importer adds no word. The report counts every such name.

## 2026-12-27 · E-01 · A place whose only names are in Arabic letters: is it a record?

**The case.** `contracts/places.md`, section 3: `label` comes from `en`, "mul", the English title or a kept language in Latin letters, and "without any: no record, counted". Section 4.2 counts 1,706 records for Iraq under rule A. The two do not fit. In the harvest of Iraq 1,794 places pass the floor; 1,351 of them have a label in Latin letters. Of the other 443, 433 have names in Arabic letters alone (276 in Arabic only, the rest in Kurdish or in both), and 10 have no kept name. Among the 433 are 248 mountains, 70 villages, 43 subdistricts, 31 towns and 11 cities; 335 stand on the list of what must not be missed, and 282 have a position. The order asks for 1,450 to 1,960 records. The numbers of the other museums in section 4.2 may be too high in the same way.
**The options.** (a) No record, as section 3 says; the report counts them, and the expected number becomes 1,351. (b) The label is the Arabic or Kurdish name in its own letters. Then the pages, the slugs and the search of a museum in English need a rule for such a label. (c) A label by a stated table of transliteration, marked as made by the museum. Arabic script writes few vowels, so such a spelling is often wrong. (d) The English name of a joined source: the list of Iraq's divisions has one for each unit, which would bring back some of the 45 units, with a source.
**What the work does meanwhile.** (a), the stricter reading. No spelling is invented. The recommendation is (d) for the units, in a later pull request, and (a) for the rest until a source names them.
**Answer.** Answered by the session eight-countries, 27 December 2026. No spelling is invented, and no city is missing for want of a label. The label is a published name of a source in the harvest: first by a number, then by the same letters at the same spot, last the one spelling that Wikidata has under the languages whose pages a program made. Without any, the place stays out and stands in a report for a tool. Contract, section 3.8; decision E42.

## 2026-12-27 · E-01 · Do pages that a program made say that a place is known?

**The case.** Rule d of the floor is the list of what must not be missed, and it seems ranked by the number of site links. In Iraq 275 of the 1,794 places that pass the floor pass by rules d or f alone and have pages only in the Cebuano, Swedish, Waray, Dutch or Egyptian Arabic Wikipedia, where a program made most pages about places. All 275 are mountains, from rank 653 on. Thirty were looked at, chosen by chance: each has a page in Egyptian Arabic and one in Cebuano, no picture, and no description but "mountain in Iraq" or the like.
**The options.** (a) These five do not count. (b) They count, and hundreds of hills crowd out towns.
**What the work does meanwhile.** The floor stays as it is.
**Answer.** (a). Answered by the session eight-countries, 27 December 2026. Contract, section 4.2, and decision E41 in docs/decisions.md. The ground work is asked to rank the lists again without the five.


## 2026-12-28 · E-01 · Iraq trial count

The original range of 1,450 to 1,960 was measured before E41. On the same 90 parts and settings, the old count of pages gives 1,596 records in Iraq. The current count gives 1,327. All 269 removed records have pages only in the five excluded editions. The remaining 192 unlabelled candidates are listed for a reader. The two current plans are identical. The original 1,000-place ranking was reproduced from the harvest. A new ranking needs a separate review before it replaces that list.

## 2026-12-27 · E-12 · Morocco's roads have another form

**The case.** Morocco's class `route` holds 28 stretches with a field `passes`. `contracts/routes.md` makes a road with `stops`. No field of the two is the same for the order of the places.
**The options.** (a) keep the contract; whoever compares the roads of the museums maps `passes` to `stops`. (b) give one form both names.
**What the work does meanwhile.** (a): the form of the contract.
**Answer.**

## 2026-12-27 · E-12 · A road with fewer than two places of the museum has no page

**The case.** The floor asks for two connections (`floors.connections`). A named point is none. So a road with one joined place, or none, has no page of its own, only a row in the lists; its stops are then nowhere to be read. Palmyra–Soura is such a road as long as the museum has Palmyra alone.
**The options.** (a) leave it: the places come with the museum's places, or a sentence of the museum gives the road an account. (b) a road with its stops is enough to read, and always has a page.
**What the work does meanwhile.** (a).
**Answer.**

## 2026-12-27 · E-12 · The page of a place does not show its roads

**The case.** The contract said that the build shows a road on the pages of its stops. It does not: `site/lib/store.ts` builds the ties of a record from `rel` alone. The order asks for an importer and a map tool, no new group on a place page.
**The options.** (a) a later change of the engine: a group "Roads through this place" from `stops`. (b) the road page alone lists the places.
**What the work does meanwhile.** (b). The road page links to each place.
**Answer.**

## 27 December 2026 · E-11 · Iraq has 155,488 texts in Oracc, and the contract stops at 20,000

**The case.** `contracts/inscriptions.md`, section 3.6, rule 6, says to count the P numbers with a find-spot in each country before the reader is written, and to stop over 20,000. Counted on 27 December 2026 from the archives (P numbers, each once):

| | Archives | With an open statement | P numbers | Naming a place | In the country | In more than one project |
|---|---|---|---|---|---|---|
| Syria | 11 | 11 | 2,150 | 2,078 | about 1,800 | 379 |
| Iraq | 197 | 197 (`epsd2-literary` is held all the same) | 201,306 | 160,422 | 155,488 by a word pattern; 108,039 of them with a text, 9,606 with a translation named | 133,595 |
| Turkey (eCUT) | 1 | its statement says CC0, the manifest line CC BY-SA 3.0: the stricter one wins | **0** (769 Q numbers, 336 X) | – | – | – |

The graph of one museum may take 170,000 records (`limits` in `derived/graph-plan.json`); the pages of so many texts were never measured.
**The options.** (a) Syria alone: about 1,800 records, with a table of about a dozen place words. (b) Also Iraq, with a cap: the 9,606 texts with a translation, or fewer (royal inscriptions first). A page without a translation says little to a visitor.
(c) All of Iraq: the pages, the search and the graph would need another design. (d) For eCUT a rule of its own: rule 2 (a Q number is no object) leaves out all of its texts. Whether each of its Q numbers is one stone was not checked.
**What the work does meanwhile.** The stricter reading: no text of Oracc or eCUT is read. The step counts the archives and says so in its report. The other four editions do not depend on it. The builder would take (a) now and (b) with the 9,606.
**Answer.**

## 27 December 2026 · E-11 · The content-safety rule holds one Old Javanese charter (entry 18)

**The case.** One inscription of DHARMA has a word in its text and its translation that entry 18 of the list matches. The gate holds the record back, as it must. It stands in the blocked report by its number alone.
**The options.** (a) It stays held: one record of 311. (b) A person who may read the list adds an exception for this one record, in the form that the list has for exceptions.
**What the work does meanwhile.** The stricter reading, (a).
**Answer.**
