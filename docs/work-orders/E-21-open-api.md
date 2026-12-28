# E-21 · The open API and the MCP server of every museum

| | |
|---|---|
| Museum | engine |
| Needs | nothing |
| May run beside | orders that do not touch `site/lib/meta.ts`, `site/kit/head.ts`, the two Workers or the smoke test |
| Model | Opus |
| Size | 85 to 145 files of the API for each museum on 27 December 2026 |
| Second reader | yes: the shape of the answers, the limits of the MCP server, and that nothing withheld comes out |

## Goal

Every record that a museum publishes can be read by a program at an address of its own, and an AI can ask the museum. Decision E36 has the founder's words.

## Read

`docs/engineering/02-architecture.md` (section 7d), `04-hosting-and-deploy.md` (4a, 4b, 6c, 10), `05-graph.md` (section 10).

## Inputs

The pinned engine, the museum’s about-page template, its English strings and address lock, and the graph plan for the same revision. Use the published records of that museum for the API comparison.

## Steps

1. Built in the engine: the files, the two Workers, the links in head, footer and header, the check `api`, the smoke test, the documents.
2. In each museum, with its move to the version that has this: the four steps of section 7d. Proved in copies of Turkey (`site/theme/about.ts`) and Algeria (`site/templates/about.ts`).
3. A deploy of each museum. The founder starts it. The graph Worker goes first: it gets a binding to the bucket.
4. After the first deploy: connect one real AI program to `/v1/graph/mcp` of one museum, and write what it did under the row of `STATE.md`.

## Rules of this order

Keep withheld records out of the API and MCP responses. Check the limits and response shapes against the contract before release. Only the founder starts the deployment or graph sync.

## Done when

- `npm run ci` is green; in each museum `check`, `check:built` and `check:browser` are green with the page `/about/api/`.
- The smoke test of each deploy passes its lines "the open API" and "the MCP server".


## Hand back

Record the museum revision, the results of the three site checks and the graph plan. After the founder’s deployment, add the smoke-test results and the first MCP client check to the E-21 row of `STATE.md`.
