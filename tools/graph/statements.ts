// Every statement that the sync can send to the database. There is no other Cypher in the tools.
//
// Each text is a constant. A label or a relationship type cannot be a parameter in Cypher, so there is one text for each
// label and each type, made from the closed lists of the schema (readGraphSchema in project.ts holds their form). What a
// record says enters a statement only as a parameter: `$rows`, `$ids`, `$after`, `$limit`.
import { STAMP } from '../../workers/graph/src/statements.js';
import type { GraphSchema } from './project.ts';

/** Whose database this is. The graph Worker and the deploy ask with the same text. */
export const READ_STAMP = STAMP;
/** What the last sync wrote beside the stamp, and whether the database holds a node that no sync of ours writes. */
export const READ_STATE = `OPTIONAL MATCH (m:Meta {id: 'sync'}) RETURN m.engine AS engine, m.commit AS commit, m.rev AS rev, m.nodes AS nodes, m.rels AS rels, COUNT { (n) WHERE NOT n:Meta } AS others`;

/**
 * An empty database is claimed before the first row goes in: the stamp stands alone, without a revision, so the graph Worker
 * still says that no sync has run. A run that breaks off can then go on in the next one, and another museum cannot enter.
 */
export const CLAIM = `MERGE (m:Meta {id: 'sync'}) ON CREATE SET m.stamp = $stamp RETURN m.stamp AS stamp`;
/** The full stamp, written last. */
export const WRITE_STAMP = `MERGE (m:Meta {id: 'sync'}) SET m = $meta RETURN m.rev AS rev`;

/** What the questions of the graph Worker need: a record by its id, and a label by its start or by a word in it. */
export const CONSTRAINTS = Object.freeze([
  `CREATE CONSTRAINT record_id IF NOT EXISTS FOR (n:Record) REQUIRE n.id IS UNIQUE`,
  `CREATE CONSTRAINT meta_id IF NOT EXISTS FOR (m:Meta) REQUIRE m.id IS UNIQUE`,
  `CREATE TEXT INDEX record_key IF NOT EXISTS FOR (n:Record) ON (n.key)`,
]);

/** The hashes that the database holds, page by page, in the order of the ids. */
export const READ_NODES = `MATCH (n:Record) WHERE n.id > $after RETURN n.id AS id, n.h AS h ORDER BY n.id LIMIT $limit`;
/** The relationships of a page of records, each with the record that holds it. */
export const READ_RELS = `
MATCH (a:Record) WHERE a.id > $after
WITH a ORDER BY a.id LIMIT $limit
OPTIONAL MATCH (a)-[r]->(b:Record)
WITH a, collect(CASE WHEN r IS NULL THEN null ELSE {type: type(r), b: b.id, h: r.h} END) AS rels
RETURN a.id AS id, rels ORDER BY id`;
export const COUNT_ROWS = `RETURN COUNT { (:Record) } AS nodes, COUNT { (:Record)-[r]->(:Record) } AS rels`;

/** Takes away relationships by their hash, and nodes by their id. The type is compared as a value, so one that the schema no longer has goes too. */
export const REMOVE_RELS = `
UNWIND $rows AS row
MATCH (a:Record {id: row.a})-[r]->(b:Record {id: row.b})
WHERE type(r) = row.type AND coalesce(r.h, '') = row.h
DELETE r`;
export const REMOVE_NODES = `UNWIND $ids AS id MATCH (n:Record {id: id}) DETACH DELETE n`;

export type Statements = { nodes: Record<string, string>; rels: Record<string, string> };
/** The writing statements: one for each class, one for each relationship type. */
export function writeStatements(s: Pick<GraphSchema, 'labels' | 'types'>): Statements {
  const word = (w: string, form: RegExp): string => { if (!form.test(w)) throw new Error(`"${w}" cannot stand in a statement`); return w; };
  return {
    nodes: Object.fromEntries(Object.entries(s.labels).map(([cls, label]) => [cls,
      `UNWIND $rows AS row MERGE (n:Record {id: row.id}) SET n = row, n:${word(label, /^[A-Z][a-z0-9]*$/)}`])),
    rels: Object.fromEntries(Object.values(s.types).map((type) => [type,
      `UNWIND $rows AS row MATCH (a:Record {id: row.a}) MATCH (b:Record {id: row.b}) MERGE (a)-[r:${word(type, /^[A-Z][A-Z0-9_]*$/)} {h: row.props.h}]->(b) SET r = row.props`])),
  };
}
