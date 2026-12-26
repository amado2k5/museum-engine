// The sync, against the stand-in database of the graph Worker's tests, and then the Worker's own questions on what it left
// there. No test connects to a database: the driver is a stand-in too.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { GraphFailure, connect, kindOf, native } from '../../tools/graph/driver.ts';
import { graphSchema, project, projectData } from '../../tools/graph/project.ts';
import { namesOf, questionFaults } from '../../tools/graph/questions.ts';
import * as Q from '../../tools/graph/statements.ts';
import { LARGE_DELETE, Refused, main, notTheWorkflow, sync } from '../../tools/graph/sync.ts';
import { ENDPOINTS } from '../../workers/graph/src/handlers.js';
import { forgetRevision, handleRequest } from '../../workers/graph/src/service.js';
import * as S from '../../workers/graph/src/statements.js';
import { FakeNeo4j, PLAIN } from '../workers/graph-fake.js';
import { fixture } from '../workers/graph-fixture.js';

const STAMP = 'testland-museum';
const COMMIT = 'c0ffee0123456789c0ffee0123456789c0ffee01';
const AT = '2026-12-26T10:00:00Z';
const FREE = { nodes: 1000, relationships: 1000 };
const options = (more = {}) => ({ stamp: STAMP, engine: '9.9.9', commit: COMMIT, at: AT, ...more });
const database = () => new FakeNeo4j({ statements: S.STATEMENTS, lists: S });
const small = (records = fixture()) => project(records, PLAIN, FREE);
const writesOf = (fake, from = 0) => fake.sent.slice(from).filter((x) => x.mode === 'write');

test('a first sync: whose it is, a claim, the constraints, nodes, relationships, and the stamp last', async () => {
  const fake = database();
  const lines = [];
  const want = small();
  await sync(fake.driver(), want, PLAIN, options({ log: (l) => lines.push(l) }));
  assert.deepEqual([fake.nodes.size, fake.rels.length], [want.nodes.length, want.rels.length]);
  assert.equal(fake.sent[0].text, S.STAMP, 'the stamp is read before anything else, with the text of the Worker');
  const kinds = writesOf(fake).map(({ text }) => (text === Q.CLAIM ? 'claim' : Q.CONSTRAINTS.includes(text) ? 'constraint' : text === Q.WRITE_STAMP ? 'stamp' : /MERGE \(n:Record/.test(text) ? 'nodes' : 'relationships'));
  assert.deepEqual(kinds.filter((k, i) => k !== kinds[i - 1]), ['claim', 'constraint', 'nodes', 'relationships', 'stamp']);
  assert.deepEqual(fake.meta.get('sync'), { id: 'sync', stamp: STAMP, engine: '9.9.9', commit: COMMIT, rev: want.rev, at: AT, nodes: want.nodes.length, rels: want.rels.length });
  assert.equal(lines[0], 'the graph belongs to this museum: yes');
  // The questions of the Worker look a record up by its id and by its folded label.
  assert.deepEqual([...fake.schema].map((t) => /ON \(n\.(\w+)\)|REQUIRE \w\.(\w+) IS UNIQUE/.exec(t).slice(1).find(Boolean)), ['id', 'id', 'key']);
});

test('no record is ever a part of a statement: every text is one of a closed list, and the values are parameters', async () => {
  const hostile = "x'}) DETACH DELETE n //";
  const fake = database();
  await sync(fake.driver(), small([...fixture(), { id: 'person/hostile', kind: hostile, label: hostile, src: [], prov: { by: 't', v: 1 }, rel: [['related_to', 'person/sened', { role: hostile }]] }]), PLAIN, options());
  const texts = Q.writeStatements(PLAIN);
  const known = new Set([...Object.values(texts.nodes), ...Object.values(texts.rels), ...Q.CONSTRAINTS, Q.CLAIM, Q.WRITE_STAMP, Q.READ_STAMP, Q.READ_STATE, Q.READ_NODES, Q.READ_RELS, Q.COUNT_ROWS, Q.REMOVE_NODES, Q.REMOVE_RELS]);
  for (const { text, mode } of fake.sent) {
    assert.ok(known.has(text), text);
    assert.equal(/\b(CREATE|MERGE|SET|DELETE|REMOVE)\b/.test(text), mode === 'write', text);
  }
  assert.ok(fake.sent.some(({ params }) => JSON.stringify(params).includes('DETACH DELETE n //')), 'it went as a parameter');
  assert.equal(fake.nodes.get('person/hostile').props.label, hostile);
});

test('rows go in batches, and the reading goes page by page', async () => {
  const fake = database();
  const want = small();
  await sync(fake.driver(), want, PLAIN, options({ batch: 2, page: 3 }));
  for (const { params } of writesOf(fake)) assert.ok((params.rows ?? []).length <= 2);
  assert.deepEqual([fake.nodes.size, fake.rels.length], [want.nodes.length, want.rels.length]);
  const from = fake.sent.length;
  await sync(fake.driver(), want, PLAIN, options({ batch: 2, page: 3 }));
  assert.ok(fake.sent.slice(from).filter((x) => x.text === Q.READ_NODES).length >= want.nodes.length / 3);
  assert.equal(writesOf(fake, from).length, 0);
});

test('a second run on the same commit writes nothing; a new commit with the same records renews the stamp alone', async () => {
  const fake = database();
  await sync(fake.driver(), small(), PLAIN, options());
  let from = fake.sent.length;
  assert.equal((await sync(fake.driver(), small(), PLAIN, options({ at: '2027-01-01T00:00:00Z' }))).stamped, false);
  assert.deepEqual([writesOf(fake, from).length, fake.meta.get('sync').at], [0, AT]);
  from = fake.sent.length;
  await sync(fake.driver(), small(), PLAIN, options({ commit: 'd'.repeat(40) }));
  assert.deepEqual(writesOf(fake, from).filter((x) => x.params.rows || x.params.ids), []);
  assert.equal(fake.meta.get('sync').commit, 'd'.repeat(40));
});

test('a change writes only the rows that changed, and removes what left the projection', async () => {
  const fake = database();
  await sync(fake.driver(), small(), PLAIN, options());
  const from = fake.sent.length;
  // One label changes, one relationship goes, one record goes with its relationships.
  const next = small(fixture().filter((r) => r.id !== 'object/stela-of-sened').map((r) => (r.id === 'person/meret' ? { ...r, label: 'Meret II', rel: [] } : r)));
  const result = await sync(fake.driver(), next, PLAIN, options({ allowLargeDelete: true }));
  assert.deepEqual(result, { written: { nodes: 1, rels: 0 }, removed: { nodes: 1, rels: 5 }, stamped: true });
  assert.deepEqual(writesOf(fake, from).filter((x) => x.params.rows && /MERGE/.test(x.text)).flatMap((x) => x.params.rows.map((r) => r.id)), ['person/meret']);
  assert.deepEqual([...fake.nodes].map(([id, n]) => [id, n.props.h]).sort(), next.nodes.map((n) => [n.id, n.props.h]).sort());
  assert.deepEqual(fake.rels.map((r) => r.props.h).sort(), next.rels.map((r) => r.props.h).sort());
});

test('a relationship of a type that the schema no longer has is removed', async () => {
  const fake = database();
  await sync(fake.driver(), small(), PLAIN, options());
  fake.rels.push({ a: 'person/sened', type: 'OLD_TYPE', b: 'person/meret', props: {} });
  await sync(fake.driver(), small(), PLAIN, options());
  assert.equal(fake.rels.some((r) => r.type === 'OLD_TYPE'), false);
});

test('a database of another museum is refused before any write, and only "no" is said of it', async () => {
  const other = database();
  await sync(other.driver(), small(), PLAIN, options({ stamp: 'turkey-museum' }));
  // One that holds records and no stamp cannot say whose it is.
  const nameless = database();
  nameless.foreign = 12;
  for (const fake of [other, nameless]) {
    const [from, before, lines] = [fake.sent.length, JSON.stringify([...fake.nodes, ...fake.meta]), []];
    await assert.rejects(sync(fake.driver(), small(), PLAIN, options({ log: (l) => lines.push(l) })), (e) => e instanceof Refused && !/turkey/.test(e.message));
    assert.deepEqual(lines, ['the graph belongs to this museum: no']);
    assert.equal(writesOf(fake, from).length, 0);
    assert.equal(JSON.stringify([...fake.nodes, ...fake.meta]), before);
  }
  // The mark of the daily heartbeat is no record: a database that holds only that is empty.
  const awake = database();
  awake.meta.set('heartbeat', { id: 'heartbeat', at: AT });
  await sync(awake.driver(), small(), PLAIN, options());
  assert.equal(awake.meta.get('sync').stamp, STAMP);
});

test('a run that breaks off leaves the old revision or none, and the next run finishes it', async () => {
  const fake = database();
  const broken = { fail: ({ text }) => { if (/MERGE \(a\)-/.test(text)) throw Object.assign(new Error('host lost'), { code: 'ServiceUnavailable' }); } };
  await assert.rejects(sync(fake.driver(broken), small(), PLAIN, options()));
  assert.ok(fake.nodes.size > 0);
  assert.deepEqual(fake.meta.get('sync'), { id: 'sync', stamp: STAMP }, 'claimed, and with no revision: the Worker says that no sync has run');
  await sync(fake.driver(), small(), PLAIN, options());
  assert.deepEqual([fake.rels.length, fake.meta.get('sync').rev], [small().rels.length, small().rev]);
});

test('a large removal needs a word of a person', async () => {
  const fake = database();
  await sync(fake.driver(), small(), PLAIN, options());
  const less = small(fixture().slice(0, 10));
  const from = fake.sent.length;
  await assert.rejects(sync(fake.driver(), less, PLAIN, options()), /allow_large_delete/);
  assert.equal(writesOf(fake, from).length, 0);
  await sync(fake.driver(), less, PLAIN, options({ allowLargeDelete: true }));
  assert.equal(fake.nodes.size, less.nodes.length);
  assert.deepEqual({ ...LARGE_DELETE }, { nodes: 500, share: 0.02 });
});

test('the removals come last; where old and new would not fit together they come first', async () => {
  const kinds = async (limits) => {
    const fake = database();
    await sync(fake.driver(), small(), PLAIN, options());
    const from = fake.sent.length;
    const moved = fixture().filter((r) => r.id !== 'object/loose-bead');
    await sync(fake.driver(), small([...moved, { id: 'object/new-bead', kind: 'bead', label: 'New bead', src: [], prov: { by: 't', v: 1 } }]), { ...PLAIN, limits: { ...PLAIN.limits, ...limits } }, options({ allowLargeDelete: true }));
    return writesOf(fake, from).filter((x) => x.params.rows || x.params.ids).map((x) => (x.params.ids ? 'remove' : 'add'));
  };
  assert.deepEqual(await kinds({}), ['add', 'remove']);
  assert.deepEqual(await kinds({ nodes: 24 }), ['remove', 'add']);
});

test('a database that does not hold what was sent gets no new stamp', async () => {
  const fake = database();
  const db = fake.driver();
  const lossy = { ...db, write: async (text, params) => (/MERGE \(a\)-\[r:CHILD_OF/.test(text) ? [] : db.write(text, params)) };
  await assert.rejects(sync(lossy, small(), PLAIN, options()), /The stamp was not renewed/);
  assert.equal(fake.meta.get('sync').rev, undefined);
});

// ---------- the command ----------

const WORKFLOW = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REPOSITORY: 'amado2k5/testland-museum', GITHUB_REF: 'refs/heads/main' };
const SECRET = { NEO4J_URI: 'neo4j+s://zz9988.graph.example.test', NEO4J_USERNAME: 'user-zz9988', NEO4J_PASSWORD: 'pass-zz9988', NEO4J_DATABASE: 'base-zz9988' };
const WRITE = ['--write', '--at', AT, '--commit', COMMIT, '--min-nodes', '40'];
const never = async () => assert.fail('a plan opened a connection');
const command = async (argv, deps = {}) => {
  const lines = [];
  const code = await main(argv, { env: {}, open: never, log: (l) => lines.push(l), ...deps });
  return { code, text: lines.join('\n') };
};

test('without --write the command is a plan: it opens no connection and reads no secret', async () => {
  for (const argv of [['--min-nodes', '40'], ['--plan-only', '--min-nodes', '40']]) {
    const env = new Proxy({}, { get: (_t, name) => assert.fail(`the plan read ${String(name)}`) });
    const { code, text } = await command(argv, { env });
    assert.equal(code, 0);
    assert.match(text, /43 of 55 records[\s\S]*No database was asked, and nothing was written/);
  }
  const few = await command(['--min-nodes', '44']);
  assert.equal(few.code, 1);
  assert.match(few.text, /43 nodes; the least is 44/);
});

test('the command line: the least number, the time and the commit must be given', async () => {
  for (const [argv, says] of [[[], /--min-nodes is needed/], [['--write', '--min-nodes', '40'], /--at/], [['--write', '--at', AT, '--min-nodes', '40'], /--commit/], [['--write', '--at', 'now', '--min-nodes', '40'], /--at/],
    [['--write', '--plan-only', '--min-nodes', '40'], /exclude each other/], [['--dry-run', '--min-nodes', '40'], /unknown option/]]) {
    await assert.rejects(main(argv, { env: {}, open: never, log: () => {} }), (e) => e.usage === true && says.test(e.message));
  }
});

test('a run that writes happens in the workflow, on main, in the museum\'s own repository', async () => {
  assert.equal(notTheWorkflow(WORKFLOW, 'amado2k5/testland-museum'), null);
  for (const wrong of [{ GITHUB_ACTIONS: undefined }, { GITHUB_EVENT_NAME: 'push' }, { GITHUB_REF: 'refs/heads/x' }, { GITHUB_REPOSITORY: 'amado2k5/museum-engine' }]) {
    const { code, text } = await command(WRITE, { env: { ...SECRET, ...WORKFLOW, ...wrong } });
    assert.equal(code, 1);
    assert.match(text, /::error::a sync that writes/);
  }
});

test('a real run writes the test museum and its summary, and prints nothing of the connection', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'museum-sync-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const summary = join(folder, 'summary.md');
  const fake = database();
  const schema = graphSchema();
  const { code, text } = await command([...WRITE, '--summary', summary], { env: { ...SECRET, ...WORKFLOW }, open: async () => fake.driver({ schema }) });
  assert.equal(code, 0);
  assert.deepEqual([fake.nodes.size, fake.rels.length, fake.closed], [43, 63, true]);
  const { engine, at, commit, stamp } = fake.meta.get('sync');
  const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.deepEqual({ engine, at, commit, stamp }, { engine: version, at: AT, commit: COMMIT, stamp: STAMP });
  for (const said of [text, readFileSync(summary, 'utf8')]) {
    assert.match(said, /the graph belongs to this museum: yes/);
    assert.doesNotMatch(said, /zz9988|example\.test/);
  }
});

test('a failure of the driver is printed by its kind alone', async () => {
  const leak = (code) => Object.assign(new Error('Could not connect to zz9988.graph.example.test:7687 as user-zz9988, base-zz9988'), { code, cause: new Error('zz9988') });
  const cases = [[leak('ServiceUnavailable'), /did not answer/], [leak('Neo.ClientError.Security.Unauthorized'), /refused the user name or the password/], [leak('Neo.ClientError.Database.DatabaseNotFound'), /no database of the name/],
    [leak('Neo.ClientError.Statement.SyntaxError'), /Neo\.ClientError\.Statement\.SyntaxError/], [leak('zz9988.graph.example.test'), /the connection to the database failed/], [leak(undefined), /the connection to the database failed/], ['zz9988', /failed/], [null, /failed/]];
  for (const [error, says] of cases) {
    assert.match(kindOf(error), says);
    for (const open of [async () => { throw error; }, async () => database().driver({ fail: () => { throw error; } })]) {
      const { code, text } = await command(WRITE, { env: { ...SECRET, ...WORKFLOW }, open });
      assert.equal(code, 1);
      assert.match(text, says);
      assert.doesNotMatch(text, /zz9988|example\.test/);
    }
  }
});

test('the real driver: encrypted, with whole numbers as integers, and silent about what it was given', async () => {
  const seen = [];
  const fail = { now: null };
  const tx = { run: async (text, params) => { if (fail.now) throw fail.now; seen.push([text, params]); return { records: [{ toObject: () => ({ a: 1 }) }] }; } };
  const session = { executeRead: (f) => f(tx), executeWrite: (f) => f(tx), close: async () => seen.push('session') };
  const pack = { int: (n) => ({ int: n }), auth: { basic: (...a) => a }, driver: (...a) => { seen.push(a); return { session: (o) => { seen.push(o); return session; }, close: async () => seen.push('driver') }; } };
  const db = await connect(SECRET, async () => pack);
  assert.equal(seen[0][2].disableLosslessIntegers, true);
  assert.deepEqual(seen[1], { database: SECRET.NEO4J_DATABASE });
  assert.deepEqual(await db.read('RETURN 1', { limit: 5, rows: [{ lat: 1.5, start: -30, label: 'x', list: ['a'] }] }), [{ a: 1 }]);
  assert.deepEqual(seen[2][1], { limit: { int: 5 }, rows: [{ lat: 1.5, start: { int: -30 }, label: 'x', list: ['a'] }] });
  assert.equal(native(null, pack.int), null);
  fail.now = Object.assign(new Error('zz9988'), { code: 'SessionExpired' });
  await assert.rejects(db.write('X'), (e) => e instanceof GraphFailure && !/zz9988/.test(`${e.stack}`) && e.cause === undefined);
  await db.close();
  assert.deepEqual(seen.slice(-2), ['session', 'driver']);
  const refuse = (env, says) => assert.rejects(connect({ ...SECRET, ...env }, async () => assert.fail('the package was loaded')), (e) => says.test(e.message) && !/zz9988/.test(e.message));
  for (const name of Object.keys(SECRET)) await refuse({ [name]: '' }, new RegExp(`the secret ${name} is not set`));
  for (const uri of ['neo4j://zz9988.example.test', 'http://zz9988.example.test', 'neo4j+ssc://zz9988.example.test', 'neo4j+s://u:p@zz9988.example.test']) await refuse({ NEO4J_URI: uri }, /not an address of the form/);
});

// ---------- the questions of the Worker, on what the sync wrote ----------

test('every question of the Worker names only what the sync writes, and a name that is not there is found', () => {
  const schema = graphSchema();
  assert.deepEqual(questionFaults(schema), []);
  assert.deepEqual([...namesOf(S.STATEMENTS.PROVENANCE).types].sort(), [...S.PROVENANCE_TYPES, 'PART_OF'].sort());
  const wrong = { A: 'MATCH (n:Recrd {id: $id}) RETURN n.id AS id', B: 'MATCH (n:Record)-[r:IN_PERIOD|FOUND_AT*..3]->(m) RETURN r.since AS s', C: 'MATCH (n:Record) RETURN n{.id, .title} AS r', D: "MATCH (m:Meta {id: 'sync'}) RETURN m.host AS h", E: 'MATCH (n:Record {name: $q}) RETURN n' };
  assert.deepEqual(questionFaults(schema, wrong, []).map((f) => /"(\w+)", which/.exec(f)[1]), ['Recrd', 'IN_PERIOD', 'since', 'title', 'host', 'name']);
  assert.match(questionFaults({ ...schema, types: { found_at: 'FOUND_AT' } }).join('\n'), /a lineage follows "CHILD_OF"/);
});

test('the test museum, loaded by the sync, has an answer for every question of the Worker', async () => {
  const fake = database();
  const schema = graphSchema();
  const want = projectData();
  await sync(fake.driver({ schema }), want, schema, options());
  forgetRevision();
  const env = { MUSEUM: STAMP, ENVIRONMENT: 'test', HOST: 'testland.islam.museum', ALLOWED_ORIGINS: 'localhost', CACHE_SECONDS: '0', NEO4J_URI: 'neo4j+s://graph.example.test', NEO4J_USERNAME: fake.username, NEO4J_PASSWORD: fake.password, NEO4J_DATABASE: fake.database };
  const ask = async (path) => {
    const res = await handleRequest(new Request(`https://testland.islam.museum/api/graph/${path}`), env, {}, { fetch: fake.fetch, cache: null, now: () => 0 });
    assert.equal(res.status, 200, path);
    return res.json();
  };
  const health = await ask('health');
  assert.deepEqual([health.status, health.graph.records, health.graph.edges, health.graph.commit], ['ok', 43, 63, COMMIT]);
  assert.deepEqual((await ask('search?q=test+coin')).results.map((r) => r.id), ['object/test-coin']);
  const near = await ask('neighbours?id=person/test-ruler-one');
  assert.equal(near.counts.edges, want.rels.filter((r) => [r.a, r.b].includes('person/test-ruler-one')).length);
  const path = await ask('path?from=object/test-coin&to=state/test-dynasty-one');
  assert.deepEqual([path.found, path.via, path.paths[0].nodes.map((n) => n.id)], [true, 'direct', ['object/test-coin', 'person/test-ruler-one', 'state/test-dynasty-one']]);
  assert.deepEqual((await ask('lineage?id=state/test-dynasty-two&dir=back')).back[0].nodes.map((n) => n.id), ['state/test-dynasty-one']);
  assert.deepEqual((await ask('provenance?id=object/test-remains')).links.map((l) => [l.predicate, l.target.id]), [['found_at', 'place/test-ruin-delta'], ['held_by', 'holder/test-holder-one']]);
  assert.deepEqual(Object.keys(ENDPOINTS), ['search', 'neighbours', 'path', 'lineage', 'provenance'], 'a new question needs a line here');
  // Every statement of the Worker but the ones for a museum as an end of a path, the weak search and the heartbeat was sent.
  const sent = new Set(fake.calls.map((c) => c.statement));
  for (const [name, text] of Object.entries(S.STATEMENTS)) if (!['PATH_HOLDER', 'PATH_ANY', 'LINEAGE_FORWARD', 'STAMP', 'HEARTBEAT'].includes(name)) assert.ok(sent.has(text.replace(/\s+/g, ' ').trim()), name);
});
