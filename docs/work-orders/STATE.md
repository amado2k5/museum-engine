# State of the engine's orders

One line for each order: open, taken (by whom, since when), in review, merged (pull request), blocked (the
question). The agent that takes an order writes its line first, in a pull request of its own, so that two agents
never take the same order. Numbers that an order hands back are written under its line.

| Order | Title | State | By, since | Pull request | Numbers handed back |
|---|---|---|---|---|---|
| E-01 | places | in review: steps 1 to 12; the trial on Iraq goes on; step 18 (heights) is a later pull request | session eight-countries, 27 December 2026 | #58 | |
| E-02 | records of islam.museum | merged (#65); the answers of 27 December are built in the branch `e02-followup`; open: a trial import of Iraq with the step `places` before it, a second import that changes nothing, a new run of the tool for removed biographies, the second reader | session eight-countries, 27 December 2026 | #65 | 48 tests. Plans on the harvest, the contract's counts in brackets. **Iraq** 1,057 (1,085): person 902 (928), event 138 (138), building 4 (4), place 2 (2), polity 0 (2), work 7 (7), object 2 (2), group 2 (2). **Turkey** 504 (472): person 379 (348), event 69 (69), building 33 (33), place 14 (14), polity 2 (3), work 3 (3), group 4 (2). Sources 465 and 794; flags `no-depiction` 44 and 0, `contested` 22 and 4; persons who may be living 61 and 78; relations dropped 940 and 376 (the other record is not copied and has no Wikidata number: 742 and 274), waiting for a later step 2,245 and 1,154; rows of `im-suggestions.md` 21 and 11; held back by the private lists 0 and 1. The tool for removed biographies was not run again; its check says "found" twice |
| E-03 | Wikidata | open | | | |
| E-06 | the registry's missing identifiers | open | | | |
| E-07 | people who appear in more than one museum | open | | | |
| E-09 | maps | merged (#62); the seven findings of the second reader are repaired (#70); the guard of the printed maps knows the library by its address too (#72); the trial builds of Syria and of the 90 m relief of Turkey are open and follow in #63; the manifest lines of the extracts of Sudan and Algeria are missing | session eight-countries, 27 December 2026 | #62 | 56 map tests (24 in TypeScript, 32 in Python); plan of Syria: 1,352 tiles of zooms 4 to 10, 2 Class A operations, nothing held; scans of printed maps: accepted 62, 145, 75, 747, held 120, 23, 26, 29, `read-only` 0, 6, 0, 0; of the accepted ones 55, 36, 51, 103 wait for a note of the museum |
| E-10 | library | open | | | |
| E-11 | inscriptions (step 1: the rule for CC BY-SA; then the importer) | open; step 1 built (E29), read by its second reader, repaired (E37) | | step 1: #34; repairs: branch `wo/E-11-step-1-repairs` | |
| E-12 | routes | in review; the trial plans on Syria, Turkey and Iraq and the second reader follow in a second pull request | session eight-countries, 27 December 2026 | | on the files alone, before joins: Syria 45 roads (20 dated), Turkey 195 (141), Iraq 0; 2 and 10 fewer than the contract measured, by step 7; secondary segments 121 and 1,137 |
| E-13 | museum objects | merged (#49); repairs after the third reader in review | session eight-countries, 27 December 2026 | | repaired after the second reader; `npm run ci` green; each rule has a test that fails without it; the seven questions are answered |
| E-14 | Wikimedia Commons and other pictures | in review | session eight-countries, 27 December 2026 | #64 | built with 125 tests; a plan over 256 pictures of Turkey and all of NASA, ESA and Bell for Iraq (`docs/engineering/notes/port.md`); waits for a second reader and for the first whole import of a country |
| E-15 | the moving map in the browser | in review | session eight-countries, 27 December 2026 | #43 | scripts of the page: 60,837 bytes compressed, of 75,000; Testland: 4 points in 2 files, 9 records left out (8 not sure, 1 by `no_points`); layout shift 0 in the four states at 390 and 1440 px; 85 new tests |
| E-20 | doors on islam.museum | open | | | |
| E-21 | the open API and the MCP server | built (#55); repairs of the third reading in review | session eight-countries, 27 December 2026 | #55 and the branch `api-repairs` | files of the API: Turkey 145, Iraq 111, Syria 105, Algeria 97, Pakistan 95, Yemen 90, Indonesia 85, Sudan 85; first deploy 237 to 380 Class A operations |
