# Notes on the port of the deploy tools, the Workers and the workflows

Set 3 of the engine, 26 December 2026. The source is the museum of Morocco at commit f00275f; its engine came from the
museum of Egypt.

## 1. Old file, new file

| Source | Here |
|---|---|
| `tools/deploy/{publish,publish-media,publish-tiles,manifest,smoke,smoke-parts,indexnow}.mjs`, `lib/*` | the same paths |
| `workers/site/wrangler.{production,uat}.toml` | `workers/site/wrangler.template.toml` + `tools/deploy/wrangler-config.mjs` |
| `workers/graph/wrangler.{production,uat}.toml` | `workers/graph/wrangler.template.toml` + the same tool |
| `workers/{site,graph}/src/*` | the same paths |
| `.github/workflows/{validate,deploy,deploy-uat,media,neo4j-sync}.yml` | the same names, now `workflow_call`; callers in `museum-template/` |
| `.github/workflows/{neo4j-awake,neo4j-check,cloudflare-check}.yml` | not in this set: the lead wrote them (`neo4j-check`, `keep-awake`, `cloudflare-check`, `tools/workflows/callers.mjs`) |
| `tests/deploy/serve-smoke.test.js` | `tests/deploy/smoke.test.js` |
| `tests/workers/site-workerd.test.js` | `tests/workers/workerd.test.js` |
| `tests/graph-worker.test.js`, `tests/graph-fake.ts`, `tests/graph-fixture.ts` | `tests/workers/graph-worker.test.js`, `graph-fake.js`, `graph-fixture.js` |
| `docs/engineering/06-hosting-and-deploy.md` | `docs/engineering/04-hosting-and-deploy.md`, `docs/runbook.md` |
| — | new: `tools/deploy/{facts,countries,hidden-media,wrangler-config}.mjs`, `tools/roll/roll.mjs`, `museum-template/`, `deploy-countries.yml`, `engine-ci.yml` |
| — | new tests: `wrangler-config`, `run-tools`, `roll`; `local-host.js` (a stand-in for the local server) |

## 2. Every place where one country was a constant

Line numbers are those of the source.

### Hosts, folders, names

| File and line | Old value | Now |
|---|---|---|
| `tools/deploy/lib/environments.mjs` 16 | repository `amado2k5/morocco-museum` | `hosting(slug).repository` |
| the same, 24–28, 35–39 | hosts, origins, 4 Worker names, configuration paths, buckets | `hosting(slug).environments`; paths are `--out` |
| `workers/site/src/route.js` 16 | `PREFIX = 'morocco/'` and 6 constants made from it | `env.PREFIX` through `layout(prefix)` |
| `workers/graph/src/service.js` 18 | licence address `https://morocco.islam.museum/about/licences/` | `env.HOST` |
| `workers/site/wrangler.*.toml` 7–13, 30, 41 | names, routes, service | the template |
| `workers/graph/wrangler.*.toml` 10–12, 25, 34, 29, 43 | names, `MUSEUM`, `ALLOWED_ORIGINS` | the template |
| `deploy.yml` 192, 196, 217, 247 | `MOROCCO_INDEXNOW_KEY` | `secrets[format('{0}_INDEXNOW_KEY', upper)]` or `INDEXNOW_KEY` |
| `deploy.yml` 220, 236–237; `deploy-uat.yml` 199, 215–216 | hosts and `morocco/_meta/deploys/` | `--environment`; the outputs of `facts.mjs` |
| the `concurrency` groups `deploy-production`, `deploy-uat`, `media-<env>`, `neo4j-sync` | one name for one museum | the museum is in the name |

### Values that no search for the old name finds

| Kind | File and line | Old value | Now |
|---|---|---|---|
| Timer | `workers/graph/wrangler.production.toml` 28, `.uat.toml` 22 | `23 4 * * *`, `53 4 * * *` | `heartbeatCron` |
| Rate-limit counter | the same, 54 and 35 | `7321`, `7322` | `rateLimitNamespace` |
| Database id | the same, 40 and 28 | `e2acaa1c` | `graph.instance` of `museum.json` |
| Budget of writes | `publish.mjs` 56, 200, 282 (and the media tool) | `20_000` | `floors.max_writes` or `--max-writes`; none: the tool stops |
| the same | `deploy.yml` 22, `deploy-uat.yml` 21, `media.yml` 30 | `"20000"` | empty |
| Least pages | `publish.mjs` 200, 282, 427 | `1` | `floors.min_pages`; none: the tool stops |
| Least nodes | `neo4j-sync.yml` 93 | `'15000'` | `floors.min_nodes` or `min_nodes`; none: the run stops |
| Example queries | `workers/graph/src/handlers.js` 53, 65, 83, 126, 153 | sijilmasa, fez, almohad-caliphate, almoravid-dinar | URI templates, no record |
| the same | `params.js` 26 | `place/sijilmasa` in an error | a neutral form |
| Fixed question | `smoke-parts.mjs` 35 | `period/almoravids` | `graph.record` of `site/promises.json` |
| Search word | `smoke-parts.mjs` 28 | `Atlas` | `texts.word` |
| Page of the atlas | `smoke-parts.mjs` 20 | `/land/atlas/` | `atlas.page` |
| Kinds of media | `smoke-parts.mjs` `MEDIA_KINDS` | all four asked of everybody | `media` of the promises |
| Predicate | `statements.js` `IN_LAND` | `in_land` | `in_area` |
| Decision numbers | `route.js`, `handler.js`, `smoke.mjs` | D14 | Egypt D358 |

Kept, because they are no museum's number: 20 pages in a sample, 300 seconds for an edge copy, 48 hours before an old
heartbeat is a warning, 600 seconds of waiting, 2% deletes, the compatibility date.

No call that purges a cache, writes a DNS record, creates or lists a bucket, or sets a rule of one was in the source, and
none is here. Nothing here downloads a source or runs text recognition.

## 3. Inputs and secrets of the reusable workflows

All take `country`, `repository` and `ref`, empty by default. Every secret is declared with `required: false`; the second
step stops the run and names what is missing.

| Workflow | Inputs | Secrets |
|---|---|---|
| `validate.yml` | — | none |
| `deploy.yml` | `plan_only`, `max_writes`, `allow_deletes`, `announce_all` | the four shared, `INDEXNOW_KEY` or `<COUNTRY>_INDEXNOW_KEY`, the four `NEO4J_*` (not in a run of the engine) |
| `deploy-uat.yml` | `plan_only`, `max_writes`, `allow_deletes` | the four shared, the four `NEO4J_*` (the same) |
| `media.yml` | `environment`, `plan_only`, `max_writes` | `CLOUDFLARE_ACCOUNT_ID`, the two `R2_*` |
| `neo4j-sync.yml` | `dry_run`, `allow_large_delete`, `min_nodes` | the four `NEO4J_*` |

The four shared ones: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.

## 4. Tests

Read from the runs on the Mac, Node 25.4.0: **320 tests, 318 pass, 0 fail, 2 wait**.

| File | Tests | Pass | Wait |
|---|---|---|---|
| `tests/deploy/guard.test.js` | 12 | 12 | 0 |
| `tests/deploy/indexnow.test.js` | 10 | 10 | 0 |
| `tests/deploy/manifest.test.js` | 6 | 6 | 0 |
| `tests/deploy/publish-media.test.js` | 19 | 19 | 0 |
| `tests/deploy/publish-tiles.test.js` | 7 | 7 | 0 |
| `tests/deploy/publish.test.js` | 41 | 41 | 0 |
| `tests/deploy/roll.test.js` | 5 | 5 | 0 |
| `tests/deploy/run-tools.test.js` | 4 | 4 | 0 |
| `tests/deploy/s3-store.test.js` | 16 | 16 | 0 |
| `tests/deploy/smoke-parts.test.js` | 10 | 9 | 1 |
| `tests/deploy/smoke.test.js` | 17 | 17 | 0 |
| `tests/deploy/workflows.test.js` | 45 | 45 | 0 |
| `tests/deploy/wrangler-config.test.js` | 6 | 6 | 0 |
| `tests/workers/graph-worker.test.js` | 42 | 41 | 1 |
| `tests/workers/site-route.test.js` | 27 | 27 | 0 |
| `tests/workers/site-worker.test.js` | 43 | 43 | 0 |
| `tests/workers/workerd.test.js` | 10 | 10 | 0 |

The two that wait need `schema/predicates.json` and `site/scripts/search-text.js` of the core set. With the files of
`origin/set-02-engine-core` of 26 December beside them, both pass.

`actionlint` 1.7.12 (with shellcheck) finds nothing in the reusable workflows and in the callers. The guards, the checks
of the secrets and the reading of the pin are run in a shell by `workflows.test.js`. **No workflow has run on GitHub.**

Both Workers start in the local Workers runtime from the four files that `wrangler-config.mjs` writes for the test
museum, and answer there: pages, headers, the binding to the graph Worker, the heartbeat.

In the smoke test the list of stylesheets and scripts is every `.css`, `.js` and `.mjs` entry of
`dist/_meta/manifest.json`. The small site of these tests has two: `/assets/site.css` and `/assets/site.js`.

### Left out of the port, with the reason

- Tests of the local server and its folder bucket (`tools/dev/`): they belong to the core set.
- `tests/graph-instance.test.js`, and the parts of the graph tests that compare the Worker with `tools/graph/` (the stamp
  of the sync, `NOT_THIS_MUSEUM`, `namesInstance`): they need `tools/graph/`. **They must come back with that set**: the
  Worker and the tools must read the instance of an address in the same way.
- "The list names exactly the archives that the pages ask for", and the tile archives in the Workers runtime: they need a
  museum's atlas.
- The test over a real `derived/media/`.

## 5. Open points

1. **`secrets: inherit` between repositories of a personal account.** GitHub's documentation speaks of repositories of one
   organisation or enterprise. If it does not pass here, every run stops in its second step with the name of the missing
   secret; the callers then name each secret, which the reusable workflows accept without a change.
2. **The core set must follow a change of `route.js`.** `SITE_PREFIX`, `MEDIA_PREFIX`, `TILES_PREFIX` and `META_PREFIX`
   are gone, because the folder is a setting. `tools/dev/bucket.mjs` needs `layout(hosting(slug).prefix)`, and
   `tools/dev/serve.mjs` must give the Worker `PREFIX` and `HOST`; without them it answers 500.
3. **`neo4j-sync.yml` calls `.engine/tools/graph/sync.ts`**, which comes with a later set. Until then it fails in its last
   step.
4. **The first deploy of a museum cannot start in the engine**: the site Worker binds the graph Worker by name, and a run
   of the engine leaves the graph Worker alone.
5. **Two repositories, two queues** (04, section 7). Nothing on GitHub stops a run in both at once.
6. A queue of GitHub holds one waiting run; a third run replaces the second.
7. `hidden-media.mjs` also lists sizes that no page uses. It keeps a file off the list when its path appears anywhere in
   the build. If a museum builds an address of a picture in a script from parts, that picture would be listed although it
   is shown: write whole paths in the data.
8. The media manifest keeps the entry of a file that was deleted by hand. The same name is therefore not uploaded again.
9. The template's `uses:` lines name `v0.1.0`, a tag that must exist before a museum calls them.
10. A museum repository whose `.gitignore` begins with `/*` ignores `museum.json` until it is listed.
11. `engine-ci.yml` needs `package-lock.json`, `bin/museum.ts` and `fixture/` of the core set.
12. `neo4j-check.yml` does not print the id of the database, so the founder reads it in the Aura console and it is written
    in `museum.json` by hand.
13. GitHub's own behaviour could not be tried: the names of a called workflow in the queue, the dynamic
    `secrets[format(…)]`, the matrix of called workflows, and the skipped `media` job before a deploy. They were compared
    with GitHub's documentation and with `actionlint` only.
