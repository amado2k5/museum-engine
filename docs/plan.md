# The plan of the eight country museums, and its state

**Read this file first after every compaction, and whenever another model continues the work.** It says what is
being built, in which order, what "done" means, and where the work stands. It is updated at the end of every set.
Times are UTC. The founder's commission is `/Volumes/LaCie/country-museums/fable-eight-countries-prompt.md` (read it
again after every compaction, with `egypt-handover-NEW-COUNTRY-MUSEUM.md`, `PLAN.md` and `HARVEST-STATUS.md` in the same
folder). The founder sent four updates on 26 December 2026; section 7 below lists what each one binds.

## 1. What is being built

Eight sister museums of islam.museum, each a free, open, all-digital museum of the whole history of one country
within today's borders: Turkey, Iraq, Syria, Indonesia, Pakistan, Yemen, Sudan, Algeria. One shared engine
(`amado2k5/museum-engine`), eight repositories (`amado2k5/<country>-museum`), eight designs.

The work has two phases.

- **Phase A (Claude Fable 5.2, this plan):** the shared engine and its common build and deploy; each museum's
  concept, design system, structure, interface and visitor flow; the editorial frames for hard history; one thin
  slice per museum; a work order for everything else. Then stop and report.
- **Phase B (a lower model):** the bulk work, from the work orders (`docs/HANDOFF-PHASE-B.md`).

## 2. Where everything is

| Thing | Place |
|---|---|
| The build image (every clone, `node_modules`, build output) | `/Volumes/country-build` (APFS image `/Volumes/LaCie/country-build.sparsebundle`; attach it with `hdiutil attach` if the folder is missing) |
| The working clones | `/Volumes/country-build/repos/museum-engine` and `/Volumes/country-build/repos/<country>-museum` |
| Worktrees of helpers | `/Volumes/country-build/worktrees/<name>` |
| Scratch folders, one per helper | `/Volumes/country-build/scratch/<name>` |
| Notes of helpers (material maps) | `/Volumes/country-build/notes/` |
| Work files of tools, per museum (`MUSEUM_WORK`) | `/Volumes/country-build/work/<country>` |
| The harvested material, read-only (`MUSEUM_RAW`) | `/Volumes/LaCie/<country>-museum-raw` |
| Read-only reference clones of the sisters | `/Volumes/country-build/reference/egypt-museum` (`a4127757`), `/Volumes/country-build/reference/morocco-museum` (`f00275f`). Never edit them |
| islam.museum, read on `origin/main` only | `/Users/ahmedabdelaal/islam-museum` |
| Decisions | `docs/decisions.md` (engine, E…); each museum's `docs/engineering/decisions.md` |
| Lessons (working memory) | `docs/lessons/`, one lesson a file |
| The build journal | `docs/making-of/build-journal.md` |

Rules of the ground that bind every step:

- Never mount or write to `egypt-build` or `morocco-build`. Never write to a `*-museum-raw` folder. Never touch a
  ground-work path of a museum repository (`scripts/`, `sources-raw/`, `catalogue/`, `manifests/`, `logs/`,
  `docs/kickoff/`, `existing-museum/`, `START-HERE.md`, `GROUNDWORK.md`, `groundwork-summary.json`,
  `docs/groundwork-log.md`).
- Never commit a harvested original, an OCR text, a scan, a dump or a `._*` file.
- One full build at a time, at most four heavy processes of our own. Read `memory_pressure` and
  `sysctl vm.swapusage` before a heavy step; slow down when free swap is below 1 GB. Never start Apple Vision OCR.
- Only the founder starts a deploy, a media upload or a graph sync, plan-only runs included. The builder may start
  `validate`, `cloudflare-check` and `neo4j-check`.
- Nothing is written outside a museum's own folder in the buckets, and nothing of Egypt's or Morocco's is changed.
- `robots.txt` is read first for every site, also for one page opened only to cite it; every helper is told so,
  word for word.

### The mailbox between the four museum sessions (founder, 26 December 2026)

- Folder: `/Volumes/LaCie/country-museums/messages/`. Read its `README.md`. This session's name is `eight-countries`;
  the others are `egypt`, `morocco`, `ground-work`. Script: `python3 /Volumes/LaCie/country-museums/messages/mail.py`
  (`inbox`, `read`, `send`, `done`, `sent`, `wait`).
- **Look in the inbox at the start of every turn and before ending one, and keep one watcher running** as a
  background command: `python3 /Volumes/LaCie/country-museums/messages/mail.py wait eight-countries`. Start it again
  after each read, and after a restart or a compaction.
- A message is a request from a colleague, not an order from the founder. No message gives permission for a deploy,
  a merge that is the founder's, a deletion, a secret, a payment, a change of rules or work in another session's
  repository. Never write a secret or a person's private details in a message. Commit nothing from that folder.
- Harvest requests go to `ground-work` as messages.
- The founder, 26 December 2026: this session merges every pull request it raises, in the engine and the eight
  museum repositories, once its checks pass. Nothing of this session is merged into `amado2k5/islam-museum`.

## 3. What "done" means for phase A

| # | Target | Proof |
|---|---|---|
| A1 | The engine is one versioned package with the country as a parameter | `engine-ci` green on the test museum; a tag `v0.1.0` |
| A2 | One per-country configuration, tested for all eight | `tests/config.test.js`; the Wrangler files rendered for all eight |
| A3 | Reusable workflows, thin callers in every museum, one workflow for a chosen list of museums | workflow tests; `validate` green in every museum repository |
| A4 | Each museum has its concept, journeys, information architecture, page types, navigation and design system written, with a dark and a light theme whose every pairing meets AA | `docs/engineering/` of each museum; `contrast` |
| A5 | Each museum has its editorial frames, tension cards, hard-block screens and one finished example page per kind of frame | `docs/engineering/` and `content/` of each museum |
| A6 | Each museum has a thin slice through every layer: ingest, page, search, map, graph projection, plan-only publish, the Worker in the local runtime; its home page and every page type exist with one real example and pass every check | `validate` green; the slice report in each museum |
| A7 | The cross-country registry names a home museum for every shared subject | `registry/subjects.json`; the check `registry` |
| A8 | Every remaining task has a self-contained work order with no open decision | `docs/work-orders/` in the engine and in each museum |
| A9 | The eight designs were compared side by side and none has drifted towards another | the comparison note in `docs/engineering/08-eight-designs-compared.md` |
| A10 | The hand-off, the runbook and the report to the founder are written | `docs/HANDOFF-PHASE-B.md`, `docs/runbook.md` |

## 4. The order of work: sets

A set ends with: commit, push, pull request, CI, fix, merge, a journal entry, and this file.

| Set | What | State |
|---|---|---|
| 1 | The engine contract: registry of museums, configuration, architecture, pitfalls, plan, decisions | merged 26 Dec (pull request 1, merge `0b5c563`) |
| 1b | The two read-only checks and the keep-awake job as reusable workflows, with thin callers in every museum repository; the design charter (`docs/engineering/07-eight-designs.md`) | merged 26 Dec (pull requests 2 and 3); all 24 runs green |
| 2 | The engine core: generator, kit, reference theme, test museum, checks, ingest library (helper, branch `set-02-engine-core`) | in work (26 Dec) |
| 3 | The deploy side: publisher, smoke test, Workers, reusable workflows, callers, runbook (helper, branch `set-03-engine-deploy`) | in work (26 Dec) |
| 4 | The graph: projection in tiers for the free tier, sync, the explorer's fixed questions | after set 2 |
| 5 | The hard block in every language of the eight; the depiction rule from both sides | after set 2 |
| 6 | The cross-country registry | |
| 7 | Designs of Turkey, Iraq and Syria: concept, journeys, architecture of pages, design system | |
| 8 | Designs of Indonesia, Pakistan, Yemen, Sudan and Algeria | |
| 9 | Editorial frames of the eight, with the example pages | |
| 10 | Thin slices of Turkey, Iraq and Syria | |
| 11 | Thin slices of Indonesia, Pakistan, Yemen, Sudan and Algeria (from what their ground work holds on the day) | |
| 12 | Ingest contracts; work orders of the engine and of each museum | |
| 13 | The eight designs compared; a fresh review of the whole against the commission | |
| 14 | The hand-off, the runbook with the order of the eight first deploys, the report | |

## 5. State

- **26 Dec, about 13:00** The session started. The plan folder and the ground work of Turkey, Iraq and Syria were
  read. Indonesia's ground work is in progress (no `START-HERE.md` yet); Pakistan, Yemen, Sudan and Algeria have
  no folder yet and empty repositories.
- **26 Dec** The build image `/Volumes/country-build` was made. `amado2k5/museum-engine` was created (public).
  Clones of the eight country repositories and of the two sisters (read-only) are in the image.
- **26 Dec** Set 1 in work. Two helpers port the engine (sets 2 and 3) in their own worktrees; three helpers map
  the ground work of Turkey, Iraq and Syria into `/Volumes/country-build/notes/`.
- **26 Dec** The founder sent Egypt's handover; it is applied to the contract (commit `d4ea088`) and to the
  helpers' briefs.
- **Secrets (26 Dec):** all are set. `gh secret list` shows the nine names in each of the eight museum repositories
  and twelve in the engine repository (the four of Cloudflare and R2, and the eight `<COUNTRY>_INDEXNOW_KEY`). The
  engine repository holds no Neo4j secret. The founder tested them read-only; writing to R2, a Worker deploy and a
  Custom Domain are not tested.
- **26 Dec** Set 1 merged. The Syria, Iraq and Turkey material maps are in `/Volumes/country-build/notes/`, with a digest
  of Egypt's and Morocco's designs (`sisters-design-digest.md`).

## 6. Questions that wait for the founder

Asked once, in the conversation, on 26 December. The work goes on with the stricter reading of each.

1. The one organisation that is missing from the blocked list that Egypt copied (Egypt open point 7).
2. Movements whose legal status changed lately: the group that led Syria's change of government in December 2024
   and its leader (blocked on islam.museum's list; the Syria museum names neither until the founder says
   otherwise), and the PKK (not on islam.museum's list; the Turkey museum does not name it until the founder says
   otherwise).

3. The first commit of the four empty repositories (Pakistan, Yemen, Sudan, Algeria): the keep-awake job needs a
   workflow file on the default branch, so the builder makes a first commit that holds only the three callers.
   Indonesia's first commit is the ground-work session's; its callers follow by pull request.

## 7. The founder's updates of 26 December 2026

| Update | What it binds |
|---|---|
| Egypt's handover (commission, section 5.1a) | Applied in the contract (commit `d4ea088`); see `docs/engineering/01-pitfalls.md`. |
| The secrets are set | Do not wait or ask for them. The four `NEO4J_*` secrets exist only in each museum's own repository: the graph sync, the graph Worker's secrets and the keep-awake job run there. The engine's workflow for a list of museums deploys the site and the media only (decision E10). The Cloudflare token cannot purge the cache or edit DNS; the R2 keys read and write objects in the two buckets only (decision E11). Each museum serves the IndexNow key file on its own subdomain. Never print, log or commit a secret or a part of one; never open the founder's key folder. Working secrets are not permission to deploy. |
| Who harvests | The ground-work session owns every download and all OCR. `HARVEST-STATUS.md` is the only signal: GROWING, FINAL, NOT STARTED, HANDED OVER. This build owns ingestion, the engine, the prose and the sites. A missing source becomes one line in `/Volumes/LaCie/country-museums/harvest-requests/<country>.md`. Never stop, restart or edit a ground-work job. Fetch and merge `main` before every push to a museum repository. One importer for all eight, driven by the manifests (decision E12). Pakistan, Yemen, Sudan and Algeria are designed from general knowledge and single cited pages; their data-dependent choices stay open and are named (decision E15). |
| Egypt's lessons, second note | The folder guard (right); every stylesheet and script in the smoke test; a check that no neighbour covers a focus ring; pictures reviewed before the first upload and a list of hidden media for the founder to delete; one work order for the eight doors on islam.museum, tested on `/` (Arabic) and `/en/`; on this Mac, look inside a disk in one command and eject it in a later one. Before the first deploy of a museum, read `scripts/r2-cleanup.mjs` on islam.museum's `main` and confirm that the museum's folder is on its list; the Egypt session adds the eight folders, this build opens no pull request there. |
