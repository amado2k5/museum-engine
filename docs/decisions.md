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
