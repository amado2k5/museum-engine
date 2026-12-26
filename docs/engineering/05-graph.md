# The graph: one free database for each museum

26 December 2026. This document fixes how a museum's records become a graph, how each museum stays inside the free
tier of Neo4j AuraDB, and what a page does when the graph service is away. The tools are `tools/graph/` and the
service is `workers/graph/` (engine work order E-04 builds them from Morocco's, with the changes below).

## 1. The limits

| | Free tier | The projection loads up to (85%) |
|---|---|---|
| Nodes | 200,000 | 170,000 |
| Relationships | 400,000 | 340,000 |

- A free database pauses after 72 hours without a query, and is deleted after 30 days paused (the founder, 26
  December 2026; the pricing page does not state it).
- Read from the eight databases on 26 December 2026 by `neo4j-check`: each holds 0 nodes and 0 relationships.
- Egypt ran out of relationships first, at 85% of the limit. Indonesia's Wikidata backbone alone has 716,103 items.
  So no museum can load everything, and the projection must choose.

## 2. What a record becomes

    record            ->  (:Record:<Class> {id, cls, kind, label, key, imp, start, end, lat, lon, own, period, area, h})
    edge of a record  ->  (a)-[:<PREDICATE> {from, to, role, h}]->(b)
    the stamp         ->  (:Meta {id: 'sync', stamp, commit, rev, at})

The projection is a pure function of `data/`: no database, no network, no clock. The same records give the same rows
in the same order. `h` is the hash of a row; the sync writes only rows whose hash changed.

## 3. Three rules that keep a museum inside the limits

**Rule 1. A fact that every record has is a property, not a relationship.** Every record has a period and an area.
In the sisters these were two relationships on every node, so a museum with 170,000 nodes would spend its whole
relationship budget on them. Here `period` and `area` are properties of the node. The fixed questions filter on the
property. The same holds for the material of an object and for "example of". A relationship is kept for a fact that
ties two particular records: ruled, succeeded, child of, teacher of, built, found at, made in, held by, located in,
part of, took part in, wrote, depicts, mentions.

**Rule 2. The museum states the order in which its records are loaded.** `schema/graph.json` of each museum lists
steps, most important first. The engine has no list of its own, because the kinds of place and the classes that
matter differ from country to country (decision E8). A step selects records by importance, class, kind, or a
property such as "has a find-spot". Example, from the test museum:

    { "steps": [
        { "name": "first rank",               "where": { "imp": [1, 2] } },
        { "name": "people, states, events",   "where": { "cls": ["person", "state", "event", "monument", "work", "group", "topic"] } },
        { "name": "objects with a find-spot", "where": { "cls": ["object"], "has": ["found_at"] } },
        { "name": "towns",                    "where": { "cls": ["place"], "kind": ["city", "town"] } },
        { "name": "other objects",            "where": { "cls": ["object"] } },
        { "name": "villages",                 "where": { "cls": ["place"] } } ],
      "never": ["media", "source"] }

**Rule 3. Both limits cut whole nodes, from the end of the order.** A node that is loaded has every relationship to
another loaded node. No limit takes one relationship away from a node that stays, so the graph never shows half of
what a record is tied to. The projection walks the steps, counts nodes and the relationships among them, and stops
before either number passes its limit.

`node tools/graph/project.ts` prints, and writes to `derived/graph-plan.json`: for each step, the records it selects,
how many are loaded and how many are left out; the totals; and the share of each limit. The method page of a museum
states these numbers from that file ("the graph holds N of M records"). A museum may set lower limits in
`museum.json`; it may not set higher ones.

## 4. The sync

- It runs only from the museum's own repository (decision E10), in the workflow `neo4j-sync`, which the founder
  starts. It has a plan-only mode that prints the counts and writes nothing.
- **It refuses a database that is not its own.** The stamp on `(:Meta {id: 'sync'})` names the museum. Before any
  write the sync reads it. An empty database is stamped. A database with another museum's stamp stops the run with
  an error, so a wrong address in a secret cannot overwrite a sister's graph. The Worker reads the same stamp for its
  health answer and answers yes or no; it prints no address and no part of one (decision E14).
- It writes in batches, only rows whose hash changed, and it removes rows that left the projection. The order is:
  constraints, nodes, relationships, removals, then the stamp, last.
- The order of a first launch is media, then the graph sync, then the site.

## 5. The service and its fixed questions

The graph Worker holds every statement as a constant (`workers/graph/src/statements.js`). A visitor's input enters a
statement only as a checked parameter. It reads only; its one write is the daily heartbeat. The questions are:
search by name, the neighbours of a record, the shortest paths between two records (at most six steps), a lineage
(at most forty steps), and the provenance of an object. A museum adds no Cypher of its own; it chooses which
questions its pages ask, and the floor `typed_queries` in its `museum.json` says how many example questions its
launch check wants.

With rule 1, a path can no longer run "through a period" or "through an area". That was noise in the sisters, which
had to leave those types out of a path search. The service is simpler for it.

Each museum's graph Worker has its own name, its own rate-limit namespace and its own minute for the daily
heartbeat, all computed from the slug (`hosting()`), and tested for all eight.

## 6. Every page works without the graph

- The page of a record carries its related records in its HTML, grouped and counted at build time (the kit's
  `connections`). The graph adds only what cannot be baked: a path between two records that the visitor chooses, and
  the wider neighbourhood.
- A part of a page that asks the graph has three designed and tested states: an answer; an empty answer ("These two
  are not tied in this museum's records"); and the service away ("The connections service is resting. Everything on
  this page is complete without it."). `check:browser` tests the three for every such part.
- A record that the projection left out has its page, its baked connections and its place in search. Only the path
  search does not reach it, and the page of the path search says how many records it covers.

## 7. Staying awake

A free database pauses after 72 hours without a query. Two things ask each database once a day, twelve hours apart:
the museum's `keep-awake` workflow (16:MM UTC), and, once the museum is live, the heartbeat of its graph Worker
(04:MM UTC). GitHub switches off a scheduled workflow in a public repository after 60 days without activity in the
repository; the go-live runbook names this, and the Worker's heartbeat does not depend on it. If a database is paused,
only the founder can resume it in the Aura console.

## 8. What a paid tier would add and cost (the founder decides)

Read from https://neo4j.com/pricing/ on 26 December 2026 (its `robots.txt` allows the page):

| Tier | Price on the page | What it adds over Free, as the page states it |
|---|---|---|
| AuraDB Free | 0 | Up to 200,000 nodes and 400,000 relationships; limited memory and CPU |
| AuraDB Professional | from 0.09 US dollars for each GB each hour; the smallest instance is 1 GB | Up to 128 GB memory and 2 TB storage for an instance; daily backups kept 7 days; AWS, Azure or Google Cloud; a 14-day trial |
| AuraDB Business Critical | from 0.20 US dollars for each GB each hour; the smallest instance is 2 GB | Several zones, an uptime promise of 99.95%, backups kept 30 days, support at all hours |

- Computed from the page's price, not stated on it: one Professional instance of 1 GB costs 0.09 × 24 × 30 = 64.80
  US dollars in a month of 30 days. Eight museums would cost 518.40 US dollars in such a month. The page says tax may
  apply.
- What a museum would gain: its whole set of records in the graph, with no cut by the steps of section 3; no pause
  after 72 hours; daily backups. What it would not gain: nothing on a page depends on the graph, so no page improves
  except the path search and the wider neighbourhood.
- When it would matter first: a museum whose `derived/graph-plan.json` shows that records of its second or third
  step are left out. Until the first import of each museum is counted, nobody knows which museum that is. The
  recommendation is to launch all eight on the free tier and to read the plan file of each before deciding.

## 9. What is not verified

No sync has run. The numbers of each museum's projection do not exist before its first import. The limits of the
free tier are the founder's and the pricing page's statements; `neo4j-check` reads only the counts.
