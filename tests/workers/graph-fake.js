// A stand-in for Neo4j's Query API: a `fetch` that plays `POST /db/<database>/query/v2` over a graph kept in Maps.
//
// It knows the statements of the graph Worker (workers/graph/src/statements.js) by name. Each one is done in plain
// JavaScript on the stored nodes and relationships, with the same order of rows that the Cypher text asks for. A
// statement that it does not know is answered as Neo4j answers a syntax error, so a test fails loudly.
//
// The graph is loaded with load(): it lays the records out as the projection of tools/graph/ does (class, folded label,
// years, position, edges with a hash) and writes the Meta node of a sync. The sync itself has tests of its own.
import { createHash } from 'node:crypto';
import { foldLabel } from '../../workers/graph/src/fold.js';

const CARD = ['id', 'cls', 'kind', 'label', 'imp', 'start', 'end', 'lat', 'lon', 'own'];
const squeeze = (text) => text.replace(/\s+/g, ' ').trim();
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** Cypher puts null last in an ascending order. */
function byValue(a, b) {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  return typeof a === 'number' && typeof b === 'number' ? a - b : byText(String(a), String(b));
}
const order = (...pairs) => {
  for (const [a, b] of pairs) { const c = byValue(a, b); if (c) return c; }
  return 0;
};

const NOT_LOADED = ['source', 'media'];
const hashOf = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * options: username, password, database; `statements` (the STATEMENTS object of the Worker) and `lists` (the lists of the same module that
 * the path, lineage and provenance statements are made from).
 */
export class FakeNeo4j {
  /** The stored graph: id -> { labels, props }, id -> props, and { a, type, b, props }. */
  nodes = new Map();
  meta = new Map();
  rels = [];
  /** Nodes with a label that the sync does not write, as another museum's database has. */
  foreign = 0;
  calls = [];
  /**
   * Prepared failures. The next request consumes one instead of running its statement: { kind: 'network', code } or
   * { kind: 'timeout' } or { kind: 'status', status, body } or { kind: 'neo4j', code, message, status }.
   */
  failures = [];
  /** How many statements changed the stored graph. */
  writes = 0;
  #byText = new Map();
  #lists;

  constructor(options = {}) {
    this.username = options.username ?? 'reader';
    this.password = options.password ?? 'not-a-real-password';
    this.database = options.database ?? 'testdb';
    this.#lists = options.lists;
    for (const [name, text] of Object.entries(options.statements ?? {})) this.#byText.set(squeeze(text), name);
  }

  get authorization() {
    return 'Basic ' + Buffer.from(`${this.username}:${this.password}`, 'utf8').toString('base64');
  }

  /**
   * Puts records into the database, in place of what is there, and writes the mark of a sync. Returns { rev, nodes, rels }.
   * A record of a class that the graph does not hold is left out, and so is every edge to a record that is not there.
   */
  load(records, { stamp, commit = '0'.repeat(40), at = new Date().toISOString() }) {
    const kept = records.filter((r) => !NOT_LOADED.includes(r.id.split('/')[0]));
    const ids = new Set(kept.map((r) => r.id));
    this.nodes = new Map(kept.map((r) => {
      const cls = r.id.split('/')[0];
      const props = { id: r.id, cls, kind: r.kind, label: r.label, key: foldLabel(r.label), imp: r.imp ?? 3, start: r.start?.y, end: r.end?.y, lat: r.geo?.[0], lon: r.geo?.[1], own: r.own };
      return [r.id, { labels: new Set(['Record', cls[0].toUpperCase() + cls.slice(1)]), props: Object.fromEntries(Object.entries(props).filter(([, v]) => v !== undefined)) }];
    }));
    this.rels = kept.flatMap((r) => (r.rel ?? []).filter(([, b]) => ids.has(b)).map(([predicate, b, q = {}]) => {
      const props = Object.fromEntries(['from', 'to', 'role'].filter((k) => q[k] !== undefined).map((k) => [k, q[k]]));
      const type = predicate.toUpperCase();
      return { a: r.id, type, b, props: { h: hashOf([r.id, type, b, props]).slice(0, 12), ...props } };
    }));
    const rev = hashOf([[...this.nodes.values()].map((n) => n.props), this.rels]).slice(0, 16);
    this.meta.set('sync', { ...this.meta.get('sync'), id: 'sync', stamp, commit, rev, at, nodes: this.nodes.size, rels: this.rels.length });
    this.writes += 1;
    return { rev, nodes: this.nodes.size, rels: this.rels.length };
  }

  /** The `fetch` to hand to the Worker. */
  fetch = async (url, init = {}) => {
    const headers = new Headers(init.headers);
    const body = JSON.parse(String(init.body ?? '{}'));
    const statement = String(body.statement ?? '');
    this.calls.push({ url: String(url), statement, parameters: body.parameters ?? {}, authorization: headers.get('authorization') ?? '', maxExecutionTime: body.maxExecutionTime });
    const failure = this.failures.shift();
    if (failure?.kind === 'network') throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('getaddrinfo'), { code: failure.code ?? 'ECONNRESET' }) });
    if (failure?.kind === 'timeout') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    if (failure?.kind === 'status') return new Response(failure.body ?? '<html>upstream said no</html>', { status: failure.status });
    if (failure?.kind === 'neo4j') return this.#error(failure.status ?? 400, failure.code, failure.message);
    if (new URL(String(url)).pathname !== `/db/${this.database}/query/v2`) return this.#error(404, 'Neo.ClientError.Database.DatabaseNotFound', 'no such database');
    if (headers.get('authorization') !== this.authorization) return this.#error(401, 'Neo.ClientError.Security.Unauthorized', 'Invalid credential.');
    let rows;
    try {
      rows = this.#run(squeeze(statement), body.parameters ?? {});
    } catch (e) {
      return this.#error(400, 'Neo.ClientError.Statement.SyntaxError', e instanceof Error ? e.message : String(e));
    }
    const fields = rows.length ? Object.keys(rows[0]) : [];
    return new Response(JSON.stringify({ data: { fields, values: rows.map((r) => fields.map((f) => r[f] ?? null)) }, bookmarks: [] }),
      { status: 202, headers: { 'content-type': 'application/json' } });
  };

  #error(status, code, message) {
    return new Response(JSON.stringify({ errors: [{ code, message }] }), { status, headers: { 'content-type': 'application/json' } });
  }

  // ---------- the stored graph ----------

  #card(id, extra = {}) {
    const props = this.nodes.get(id).props;
    return { ...Object.fromEntries(CARD.map((k) => [k, props[k] ?? null])), ...extra };
  }
  #touching(id) {
    const out = [];
    for (const rel of this.rels) {
      if (rel.a === id) out.push({ rel, other: rel.b, dir: 'out' });
      else if (rel.b === id) out.push({ rel, other: rel.a, dir: 'in' });
    }
    return out;
  }
  /** The least number of steps from `start` to every record that `step` reaches, at most `max` steps. */
  #depths(start, max, step) {
    const depth = new Map([[start, 0]]);
    let frontier = [start];
    for (let d = 1; d <= max && frontier.length; d++) {
      const next = [];
      for (const id of frontier) for (const to of step(id)) if (!depth.has(to)) { depth.set(to, d); next.push(to); }
      frontier = next;
    }
    depth.delete(start);
    return depth;
  }

  // ---------- the statements ----------

  #run(text, p) {
    const name = this.#byText.get(text);
    if (!name) throw new Error(`fake: unknown statement: ${text.slice(0, 120)}`);
    return this.#worker(name, p);
  }

  #worker(name, p) {
    const lists = this.#lists;
    if (!lists) throw new Error('fake: the Worker statements need the lists of the statements module');
    switch (name) {
      case 'REVISION': {
        const m = this.meta.get('sync');
        return [{ found: Boolean(m), stamp: m?.stamp ?? null, rev: m?.rev ?? null, commit: m?.commit ?? null, at: m?.at ?? null }];
      }
      case 'HEALTH': {
        const m = this.meta.get('sync');
        return [{
          nodes: this.nodes.size + this.meta.size + this.foreign, rels: this.rels.length, found: Boolean(m), stamp: m?.stamp ?? null, commit: m?.commit ?? null, rev: m?.rev ?? null,
          synced: m?.at ?? null, records: m?.nodes ?? null, edges: m?.rels ?? null, heartbeat: this.meta.get('heartbeat')?.at ?? null,
        }];
      }
      case 'STAMP': {
        const m = this.meta.get('sync');
        return [{ found: Boolean(m), stamp: m?.stamp ?? null, commit: m?.commit ?? null, rev: m?.rev ?? null }];
      }
      case 'HEARTBEAT': {
        this.writes++;
        this.meta.set('heartbeat', { id: 'heartbeat', at: p.at });
        return [{ at: p.at }];
      }
      case 'SEARCH': {
        const rank = (key) => (key === p.q ? 0 : key.startsWith(p.q) ? 1 : 2);
        return [...this.nodes.values()].map((n) => n.props)
          .filter((n) => n.key.startsWith(p.q) || n.key.includes(p.word))
          .sort((x, y) => order([rank(x.key), rank(y.key)], [x.imp, y.imp], [[...x.key].length, [...y.key].length], [x.id, y.id]))
          .slice(0, p.limit).map((n) => ({ record: this.#card(n.id) }));
      }
      case 'RECORDS':
        return p.ids.map((id) => ({ id, record: this.nodes.has(id) ? this.#card(id) : null }));
      case 'NEIGHBOURS': {
        if (!this.nodes.has(p.id)) return [];
        const rows = this.#touching(p.id).map((t) => ({ ...t, m: this.nodes.get(t.other).props }))
          .sort((x, y) => order([x.m.imp, y.m.imp], [x.m.label, y.m.label], [x.m.id, y.m.id], [x.rel.props.h, y.rel.props.h]));
        const groups = new Map();
        for (const row of rows) {
          const key = `${row.rel.type} ${row.dir}`;
          const group = groups.get(key) ?? { type: row.rel.type, dir: row.dir, total: 0, items: [] };
          group.total++;
          if (group.items.length < p.limit) {
            const { id, cls, kind, label, imp, start, end } = this.#card(row.other);
            group.items.push({ id, cls, kind, label, imp, start, end, from: row.rel.props.from ?? null, to: row.rel.props.to ?? null, role: row.rel.props.role ?? null });
          }
          groups.set(key, group);
        }
        return [{ record: this.#card(p.id), groups: [...groups.values()] }];
      }
      case 'PATH_DIRECT':
      case 'PATH_HOLDER':
      case 'PATH_ANY': {
        if (!this.nodes.has(p.from) || !this.nodes.has(p.to)) return [];
        const out = name === 'PATH_ANY' ? [] : name === 'PATH_HOLDER' ? lists.HUB_TYPES : [...lists.HUB_TYPES, ...lists.KEPT_TYPES];
        const allowed = new Set(lists.REL_TYPES.filter((t) => !out.includes(t)));
        const step = (id) => this.#touching(id).filter((t) => allowed.has(t.rel.type));
        const depth = this.#depths(p.from, 6, (id) => step(id).map((t) => t.other));
        const length = depth.get(p.to);
        if (length === undefined) return [];
        depth.set(p.from, 0);
        // Every shortest path, relationship by relationship: walk back from the end through records one step nearer.
        const paths = [];
        const walk = (id, nodes, rels) => {
          if (id === p.from) { paths.push({ nodes: [id, ...nodes], rels }); return; }
          for (const t of step(id)) if (depth.get(t.other) === depth.get(id) - 1) walk(t.other, [id, ...nodes], [t.rel, ...rels]);
        };
        walk(p.to, [], []);
        return paths.slice(0, p.limit).map((path) => ({
          nodes: path.nodes.map((id) => this.#card(id)),
          steps: path.rels.map((r) => ({ type: r.type, a: r.a, b: r.b, from: r.props.from ?? null, to: r.props.to ?? null, role: r.props.role ?? null })),
          length,
        }));
      }
      case 'LINEAGE_BACK':
      case 'LINEAGE_FORWARD': {
        if (!this.nodes.has(p.id)) return [];
        const rows = [];
        for (const type of lists.LINEAGE_TYPES) {
          const next = (id) => this.#touching(id).filter((t) => t.rel.type === type && t.dir === (name === 'LINEAGE_BACK' ? 'out' : 'in')).map((t) => t.other);
          const found = [...this.#depths(p.id, 40, next)].sort((x, y) => x[1] - y[1] || byText(x[0], y[0])).slice(0, p.limit);
          for (const [id, depth] of found) {
            const { cls, kind, label, imp, start, end } = this.#card(id);
            rows.push({ type, id, cls, kind, label, imp, start, end, depth });
          }
        }
        return rows;
      }
      case 'LINEAGE_EDGES': {
        const ids = new Set(p.ids);
        return this.rels.filter((r) => lists.LINEAGE_TYPES.includes(r.type) && ids.has(r.a) && ids.has(r.b))
          .sort((x, y) => order([x.type, y.type], [x.a, y.a], [x.b, y.b], [x.props.h, y.props.h]))
          .map((r) => ({ type: r.type, a: r.a, b: r.b, from: r.props.from ?? null, to: r.props.to ?? null, role: r.props.role ?? null }));
      }
      case 'PROVENANCE': {
        if (!this.nodes.has(p.id)) return [];
        const up = (id) => this.#touching(id).filter((t) => t.dir === 'out' && lists.UPWARD_TYPES.includes(t.rel.type)).map((t) => t.other);
        const links = this.#touching(p.id).filter((t) => t.dir === 'out' && lists.PROVENANCE_TYPES.includes(t.rel.type))
          .sort((x, y) => order([x.rel.type, y.rel.type], [x.other, y.other], [x.rel.props.h, y.rel.props.h]))
          .map((t) => ({
            type: t.rel.type, from: t.rel.props.from ?? null, to: t.rel.props.to ?? null, role: t.rel.props.role ?? null, target: this.#card(t.other),
            chain: [...this.#depths(t.other, 8, up)].map(([id, depth]) => {
              const { cls, kind, label, imp, lat, lon } = this.#card(id);
              return { id, cls, kind, label, imp, lat, lon, depth };
            }),
          }));
        return [{ record: this.#card(p.id), links }];
      }
    }
    throw new Error(`fake: no stand-in for the statement ${name}`);
  }
}

/** A Workers cache kept in a Map: `match` and `put` by the address of the key request. */
export class FakeCache {
  store = new Map();
  async match(key) {
    return this.store.get(key.url)?.clone();
  }
  async put(key, response) {
    this.store.set(key.url, response);
  }
}
