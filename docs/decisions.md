# Decisions of the shared engine

One entry per decision: what was decided, why, what was set aside, and how to reverse it. Decisions of one museum
are in that museum's `docs/engineering/decisions.md`. Egypt's decisions are cited as "Egypt D…", Morocco's as
"Morocco D…". Times are UTC.

## E1 · The engine is a checkout in `.engine/`, not an npm dependency (26 December 2026)

**Decided.** A museum repository gets the engine as a git checkout in the folder `.engine/`, at the tag that
`museum.json` names. The engine's dependencies are installed inside it.

**Why.** The engine is TypeScript that Node runs directly by stripping the types. Node refuses to strip types for
a file under `node_modules`. A package would need a compile step and a published build, which adds a place where
the source and the running code can differ.

**Set aside.** An npm package installed from GitHub (needs a `prepare` build on every install); git submodules
(a second pin that moves apart from `museum.json`, and a checkout that helpers get wrong); a monorepo of all
museums (the founder decided one repository per country).

**To reverse.** Add a build step that emits JavaScript, publish the package, and change `tools/engine.mjs` and the
reusable workflows to install it. No museum file other than `package.json` and `museum.json` changes.

## E2 · The engine starts from Morocco's engine at `f00275f` (26 December 2026)

**Decided.** The code is ported from `amado2k5/morocco-museum` at `f00275f`, and the modules that Morocco set aside
(the atlas, the map tools) from `amado2k5/egypt-museum` at `a4127757`.

**Why.** Morocco's engine is Egypt's at `a4127757` (pull request 42, with the edge-copy stamp that Egypt's handover
requires) with the country already made a parameter, Egypt's words removed, and 1,249 tests. Starting from Egypt's
would repeat that work.

**Set aside.** Egypt's repository as the base. A new engine written from the architecture.

**To reverse.** Not needed: both ancestors are the same code line.

## E3 · The engine decides nothing that a visitor sees (26 December 2026)

**Decided.** Every page, style, script and typeface of a museum is in that museum's repository. The engine gives
the store, the kit (view models that return data, and a few rule-bound parts), the emitters and the checks. A
museum's `site/museum.ts` is the whole surface between the two. The engine's plain reference theme is for the test
museum only; the check `own-design` fails if a museum imports from it or ships a file of it.

**Why.** The founder asked for eight museums, not one site in eight colours, and for one engine that never limits a
museum's look or flow. A shared set of templates with tokens would produce exactly the one site in eight colours.

**Set aside.** One template set with per-country tokens and slots. A component library with a shared look.

**To reverse.** A museum may always copy a kit view model into its own code; nothing forces it through the kit
except the rule-bound parts.

## E4 · Hosting follows from the slug and from nothing else (26 December 2026)

**Decided.** `hosting(slug)` computes the bucket folder, the hosts, the Worker names, the repository, the name of
the IndexNow secret, the rate-limit namespace and the heartbeat minute. No option, environment variable or museum
file can change them. The slug must be in `registry/countries.json`. `egypt/` and `morocco/` are closed.
`ownsKey()` is the one guard for bucket keys.

**Why.** All museums share two buckets and one Cloudflare account. A wrong folder would overwrite another museum
(Egypt's handover, section 7). A value that is written in two places differs one day.

**Set aside.** Wrangler files in each museum repository (eight copies of four files, each a place for a wrong
name). A per-museum `environments.mjs`.

**To reverse.** A museum that must leave the pattern (a different zone, for example) needs a field in the registry
and a change of `hosting()`, with its test.

## E5 · Rate-limit namespaces and heartbeat minutes (26 December 2026)

**Decided.** The namespace of a museum's graph Worker is 7300 + 10 × its order in the family + 1 (production) or
2 (UAT): Turkey 7331 and 7332, … Algeria 7401 and 7402. The heartbeat runs at 04:(23 + order) UTC in production
and 04:(53 + order, modulo 60) on UAT.

**Why.** Egypt holds 7311 and 7312, Morocco 7321 and 7322 (their Wrangler files, read on 26 December 2026): the
pattern continues theirs, so a namespace is never shared. The copied timers would have made ten museums ask their
databases in the same minute.

**To reverse.** Change the formula in `hosting()`; the test fixes the values.

## E6 · A class has an id and a path (26 December 2026)

**Decided.** The class of a record id is the same in every museum (`area/java`). The first part of the page
address is the museum's own word, from its `schema/classes.json` (`/island/java/`).

**Why.** The cross-country registry, the graph and the open data need one meaning for one id. A museum's own words
in its addresses are part of its design.

**Set aside.** Free class names per museum (the registry and the shared ingesters would need a mapping for every
museum). One fixed address scheme for all (eight sites with the same addresses read as one site).

**To reverse.** Remove the `path` of a class: its addresses return to the id. The redirect table covers the change.

## E7 · A shared subject has one home museum (26 December 2026)

**Decided.** `registry/subjects.json` names, for every subject that several museums tell, the museum where its
centre lay. Only the home museum writes the record and its account. The others keep a short record of the same id
with `own: "<home>"` and their own edges, and link to the home museum. islam.museum's records keep `own: "im"`
and are never forked.

**Why.** Two accounts of the Umayyads in two museums would contradict each other within a week (Egypt's handover,
section 4: writers who do not see each other's pages contradict each other).

**To reverse.** Change the home of a subject in the registry; the check `registry` then asks the old home to add
`own` and the new home to write the account.

## E8 · No default number tuned for one museum stays in the engine (26 December 2026)

**Decided.** `min_pages`, `min_nodes`, the floors of coverage and the write budget are a museum's own numbers, in
its `museum.json` (`floors`) or a workflow input, measured from its own build. A tool without its number stops and
names it.

**Why.** Morocco found Egypt's `MIN_NODES` of 15,000 in its copied workflow while its museum had 43 nodes
(Morocco's lesson `a-copied-engine-brings-its-timers-and-its-examples`).

**To reverse.** Not advised.

## E9 · The blocked list is islam.museum's, and the stricter reading holds until the founder answers (26 December 2026)

**Decided.** `tools/safety/blocked.ts` is islam.museum's list (`scripts/lib/extremism.ts` on `origin/main`), with
the same non-matches, extended with the names and acronyms of the same groups in Arabic, Urdu, Persian, Turkish,
Indonesian and French. Two open questions were put to the founder on 26 December 2026 (`docs/plan.md`, section 6).
Until he answers, the museums name neither the group that led Syria's change of government in December 2024 nor
its leader, and the Turkey museum does not name the PKK.

**Why.** A name that is left out can be added in one line when the founder allows it. A name that is published
cannot be taken back from caches and indexes.

**To reverse.** The founder's answer; then one change in the frames of the museum concerned.

## E10 · Graph work runs from the museum's own repository (26 December 2026)

**Decided.** The graph sync, the graph Worker's secrets and the keep-awake job run only from workflows of the
museum's own repository (thin callers of the engine's reusable workflows). The engine's workflow for a chosen
list of museums deploys the site Worker, the site files and the media, and nothing of the graph.

**Why.** The founder set the four `NEO4J_*` secrets only in each museum's repository, because their names are the
same everywhere. A workflow in the engine repository cannot read them, and its own token cannot start a workflow
in another repository.

**Set aside.** Secrets named `<COUNTRY>_NEO4J_…` in the engine repository (the founder decided against it). A
cross-repository start, which needs a fine-grained token with `actions: write` on the eight repositories: only the
founder can create it, and the runbook says so.

**To reverse.** With such a token as a secret of the engine repository, add one job that starts each museum's
`neo4j-sync` workflow.

## E11 · Nothing in the engine needs a cache purge or a DNS call (26 December 2026)

**Decided.** No tool, Worker or workflow of the engine calls Cloudflare's cache purge or its DNS records. A stale
copy at the edge is handled by the time stamp that the site Worker writes into each copy. A subdomain is made by
the Worker's Custom Domain in its Wrangler file. Taking a hidden picture off the edge is a step of the founder in
the runbook, from a list that a tool prints.

**Why.** The founder's token has the "Edit Cloudflare Workers" permissions with its zone limited to islam.museum.
It cannot purge and cannot edit DNS. The R2 keys read and write objects in the two buckets only.

**To reverse.** Not without a wider token, which is the founder's decision.

## E12 · One importer for all eight, driven by the manifests; the engine never harvests (26 December 2026)

**Decided.** The engine holds no tool that downloads a source or runs OCR. One importer reads
`<MUSEUM_RAW>/manifests/harvest_manifest*.jsonl` line by line. It keeps a ledger of the lines it has imported in
the museum repository, takes only new or changed lines on the next run, skips a file that has no finished line,
and removes the record of a line that was withdrawn (with a redirect or a gap entry). Each museum's phase B starts
with one import and has a second import order for the day `HARVEST-STATUS.md` says FINAL. A source that is missing
becomes a line in `/Volumes/LaCie/country-museums/harvest-requests/<country>.md`.

**Why.** The founder, 26 December 2026: another session owns every download and all OCR, so that no work is done
twice. The material grows while the museums are built, so every import must be repeatable.

**To reverse.** The steps of "Taking over the harvest" in `HARVEST-STATUS.md`: the founder decides.

## E13 · The check and keep-awake callers follow the engine's `main` (26 December 2026)

**Decided.** A museum's `cloudflare-check.yml`, `neo4j-check.yml` and `keep-awake.yml` call the engine's reusable
workflows at `@main`. The keep-awake job asks once a day at 16:(23 + order) UTC, twelve hours from the heartbeat
of the museum's graph Worker. `tools/workflows/callers.mjs` writes the three files; a test compares them for all
eight museums. The build and deploy callers are pinned to the engine tag of `museum.json`.

**Why.** These three hold no build logic, they write nothing, and a repair of a check must reach every museum at
once. The free database pauses after 72 hours without a query and no graph Worker is live yet.

**To reverse.** Change `@main` to a tag in `callers.mjs` and write the files again.

## E14 · No part of a secret is printed, the graph instance included (26 December 2026)

**Decided.** A workflow prints no secret and no part of one. The plan to print the first label of `NEO4J_URI`, to
write a `graph.instance` into `museum.json`, is dropped. Where a Worker must prove which database it talks to, it
compares inside the Worker and answers yes or no.

**Why.** The founder's rule: never print, log or commit a secret value. A part of an address is still a part.

## E15 · The four museums whose harvest has not started (26 December 2026)

**Decided.** Pakistan, Yemen, Sudan and Algeria get their concept, design system, editorial frames and page types
in phase A from general knowledge and single pages opened to cite a fact (after reading `robots.txt`). Their thin
slices hold real records with sources, and no harvested picture. Every choice that depends on their material
(which objects, how many places, which typeface a script's real texts need) stays open and is named in the
museum's `docs/engineering/decisions.md` and in a work order that settles it when the material arrives.

**Why.** The founder, 26 December 2026: do not start their harvest yourself.
