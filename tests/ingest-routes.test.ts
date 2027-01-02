// The importer of routes (contracts/routes.md), on made-up segments of Testland (tests/fixtures/ingest/own/datasets/itiner-e/). The rules of
// lib/road.ts are asked in this process; the joins, the reports and the second run with whole imports in a copy of the test museum.
import './lib/own-work.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { recordView } from '../site/kit/views.ts';
import { standingOf } from '../site/lib/floor.ts';
import { load, type R, type Store } from '../site/lib/store.ts';
import { identifierFits, jsonOf } from '../tools/ingest/lib/identifiers.ts';
import { certaintyOf, chain, dateOf, literatureOf, mainRoads, oneEach, readPeriod, readSegments, roadLabel, roadOf, shareIn, simplify, type Road, type RoadStop, type Segment } from '../tools/ingest/lib/road.ts';
import { readSettings } from '../tools/ingest/routes.ts';
import { BLOCKED, findBlocked } from '../tools/safety/blocked.ts';
import { ENGINE, TestMuseum } from './lib/ingest-museum.ts';

const FILE = 'datasets/itiner-e/route-segments-testland.ndjson';
/** A segment along a meridian: one hundredth of a degree of latitude is a little over one kilometre. */
const seg = (id: number, from: number, to: number, more: Partial<Segment> = {}): Segment => ({
  id, name: 'Ada-Bela', type: 'Main Road', certainty: 'Certain', period: null, itinerary: null, bibliography: null, km: Math.abs(to - from) * 111.2, inCountry: true,
  line: [[0, from], [0, to]], places: [], ...more,
});
const at = (id: string, name: string, lat: number, lon = 0) => ({ id, name, geo: [lon, lat] as [number, number] });
const built = (name: string, segments: Segment[]): Road => { const r = roadOf(name, segments, 2, 2); assert.ok(!('gap' in r)); return r; };

test('segments in the wrong order, one turned round, make one line', () => {
  const r = built('Ada-Bela', [seg(1, 0, 1, { places: [at('a', 'Ada', 0)] }), seg(2, 2, 3, { places: [at('b', 'Bela', 3)] }), seg(3, 2, 1)]);
  assert.deepEqual(r.segments.map((s) => s.id), [1, 3, 2]);
  assert.deepEqual([r.line[0], r.line.at(-1)], [[0, 0], [0, 3]]);
  assert.ok(Math.abs(r.length - 333.6) < 1);
});

test('a gap of 3 km makes no one line, one of 1 km does', () => {
  assert.ok('gap' in chain([seg(1, 0, 1), seg(2, 1.027, 2)], 2));
  assert.ok(!('gap' in chain([seg(1, 0, 1), seg(2, 1.009, 2)], 2)));
});

test('a tolerated gap is not length or a place to project a stop onto', () => {
  const left = seg(1, 0, 1, { places: [at('a', 'Ada', 0), at('middle', 'Between', 1.008)] });
  const right = seg(2, 1.016, 2, { places: [at('b', 'Bela', 2)] });
  const road = roadOf('Ada-Bela', [left, right], 0.2, 2);
  assert.ok(!('gap' in road));
  assert.deepEqual(road.stops.map((s) => s.name), ['Ada', 'Bela']);
  assert.ok(Math.abs(road.length - 1.984 * 111.2) < 0.2);
});

test('a repeated survey keeps its first id, but a different attribution or a parallel road stays', () => {
  const first = seg(2, 0, 1, { author: 'Surveyor' });
  const repeated = seg(5, 1.000001, 0, { author: 'Surveyor' });
  const other = seg(7, 0, 1, { author: 'Other' });
  const parallel = seg(9, 0, 1, { author: 'Surveyor', line: [[0.00001, 0], [0.00001, 1]] });
  const repeats: string[] = [];
  const roads = mainRoads([repeated, parallel, first, other], repeats);
  assert.deepEqual(roads[0]![1].map((s) => s.id), [2, 7, 9]);
  assert.deepEqual(repeats, ['Ada-Bela: kept 2, repeated as 5']);
});

test('49% of the length in the country is less than half, 50% is not', () => {
  const of = (inside: number) => shareIn([seg(1, 0, 1, { km: inside }), seg(2, 1, 2, { km: 100 - inside, inCountry: false })]);
  assert.ok(of(49) < 0.5);
  assert.equal(of(50), 0.5);
});

test('a place 2.5 km from the line is no stop, and "Untitled" is no name', () => {
  const r = built('Ada-Bela', [seg(1, 0, 1, { places: [at('a', 'Ada', 0), at('b', 'Bela', 1), at('c', 'Far', 0.5, 0.0225), at('d', 'Near', 0.5, 0.017), at('e', 'Untitled 5', 0.2)] })]);
  assert.deepEqual(r.stops.map((s) => s.name), ['Ada', 'Near', 'Bela']);
});

test('two stops 1 km apart are one, the nearer to the line', () => {
  const s = (name: string, along: number, off: number): RoadStop => ({ ...at(name, name, 0), along, off });
  assert.deepEqual(oneEach([s('camp', 0, 0.9), s('town', 1, 0.1), s('next', 10, 0)], 2).map((x) => x.name), ['town', 'next']);
  assert.deepEqual(oneEach([s('a', 0, 0), s('b', 2, 0)], 2).map((x) => x.name), ['a', 'b'], '2 km is not less than 2 km');
});

test('a line that begins at the wrong end is turned: by the first name, else the last, else the smallest id first', () => {
  const places = [at('b', 'Bela/Belum', 0), at('a', 'Ada', 1)];
  assert.deepEqual(built('Ada-Bela', [seg(1, 0, 1, { places })]).stops.map((x) => x.id), ['a', 'b']);
  assert.deepEqual(built('Nowhere-Belum', [seg(1, 0, 1, { places })]).stops.map((x) => x.id), ['a', 'b'], 'the half of a name with "/" fits the last part');
  const r = built('X-Y', [seg(2, 0, 1), seg(1, 1, 2), seg(3, 2, 3)]);
  assert.deepEqual(r.segments.map((s) => s.id), [2, 1, 3]);
  assert.deepEqual(built('X-Y', [seg(5, 0, 1), seg(6, 1, 2), seg(1, 2, 3)]).segments.map((s) => s.id), [1, 6, 5]);
});

test('date: a year', () => assert.deepEqual(dateOf([seg(1, 0, 1, { period: 'Testus (75 CE)' })]).start, { y: 75, p: 'year', s: 0 }));
test('date: a span is "circa" with its words', () => assert.deepEqual(dateOf([seg(1, 0, 1, { period: 'Four Rulers (293-305 CE)' })]).start, { y: 293, p: 'circa', note: 'between 293 and 305 CE', s: 0 }));
test('date: before the common era', () => {
  assert.deepEqual(dateOf([seg(1, 0, 1, { period: 'Testus (6 BCE)' })]).start, { y: -6, p: 'year', s: 0 });
  assert.deepEqual(dateOf([seg(1, 0, 1, { period: 'Old Testus (129-126 BCE)' })]).start, { y: -129, p: 'circa', note: 'between 129 and 126 BCE', s: 0 });
});
test('date: several periods: the earliest one, and the note names the others', () => {
  const d = dateOf([seg(1, 0, 1, { period: 'Hadrian (129 CE)' }), seg(2, 1, 2, { period: 'Domitian (89-90 CE)' })]);
  assert.deepEqual(d.start, { y: 89, p: 'circa', note: 'between 89 and 90 CE; parts built under Hadrian (129 CE)', s: 0 });
  assert.equal(d.builtUnder, 'Domitian');
});
test('date: a date of a part alone says so', () => {
  const d = dateOf([seg(1, 0, 1, { period: 'Testus (75 CE)' }), seg(2, 1, 2)]);
  assert.deepEqual([d.start!.note, d.partly], ['the source gives no date for a part of the road', true]);
});
test('date: none, another form, a year 0 and lowerDate 0 give no date', () => {
  assert.deepEqual(dateOf([seg(1, 0, 1)]), { unread: [], partly: false });
  for (const said of ['Testus(75 CE)', 'about 75 CE', 'Testus (0 CE)', 'Testus (305-293 CE)']) assert.equal(readPeriod(said), undefined, said);
  assert.deepEqual(dateOf([seg(1, 0, 1, { period: 'about 75 CE' })]).unread, ['about 75 CE']);
  const [s] = readSegments(JSON.stringify({ id: 1, in_country: true, properties: { name: 'A-B', type: 'Main Road', lowerDate: 0, _lengthInKm: 1, constructionPeriod: null }, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, pleiadesPlaces: [] }));
  assert.equal(dateOf([s!]).start, undefined);
});

test('certainty: all certain, all conjectured, and both with their shares; a part never reads as nothing', () => {
  assert.deepEqual(certaintyOf([seg(1, 0, 1)]), { said: 'certain', conjectured: false });
  assert.deepEqual(certaintyOf([seg(1, 0, 1, { certainty: 'Conjectured' })]), { said: 'conjectured', conjectured: true });
  assert.deepEqual(certaintyOf([seg(1, 0, 1, { km: 34 }), seg(2, 1, 2, { km: 66, certainty: 'Conjectured' })]), { said: 'certain 34%, conjectured 66%', conjectured: true });
  assert.equal(certaintyOf([seg(1, 0, 1, { km: 999 }), seg(2, 1, 2, { km: 1, certainty: 'Hypothetical' })]).said, 'certain over 99%, hypothetical under 1%');
  assert.equal(certaintyOf([seg(1, 0, 1, { certainty: '' })]).conjectured, true);
});

test('the label, the books and the simpler line', () => {
  assert.deepEqual([roadLabel('Ada-Bela'), roadLabel('Golan Road')], ['Ada–Bela road', 'Golan Road']);
  assert.equal(literatureOf([seg(1, 0, 1, { bibliography: 'TIB 4, RRMAM 3.2' }), seg(2, 1, 2, { bibliography: 'RRMAM 3.2' }), seg(3, 2, 3, { bibliography: 'Smith, John' })]), 'TIB 4, RRMAM 3.2, Smith, John');
  assert.deepEqual(simplify([[0, 0], [0.0001, 0.5], [0, 1]], 0.1), [[0, 0], [0, 1]]);
  assert.equal(simplify([[0, 0], [0.01, 0.5], [0, 1]], 0.1).length, 3);
});

test('a file with a line that is no segment stops, and so does an unknown setting', () => {
  assert.throws(() => readSegments('{"id":1}\n'), /line 1 is no segment/);
  assert.throws(() => readSettings('{"v":1,"near_km":2,"gap_km":2,"min_stops":2,"to":{},"roads":1}'), /"roads" is no setting/);
  assert.throws(() => readSettings(''), /has no ingest\/routes\.json/);
});

test('a road whose stops are places of the museum is tied to the country', () => {
  const place = { id: 'place/a', cls: 'place' } as R, other = { id: 'place/b', cls: 'place' } as R;
  const road = { id: 'route/a', cls: 'route', slug: 'a', inb: [], stops: [{ id: 'place/a' }, { id: 'place/b' }] } as unknown as R;
  const store = { byId: new Map([['place/a', place], ['place/b', other]]), schema: {} } as unknown as Store;
  assert.equal(standingOf({ ...store, byId: store.byId }, { ...road, rel: [] } as R, false).tie, true);
});

// ── Whole imports ───────────────────────────────────────────────────────────────────────────────────────
type Row = { id: number; properties: Record<string, unknown>; geometry: { type: string; coordinates: number[][] }; in_country: boolean; pleiadesPlaces: { id: number; properties: { name: string }; geometry: { type: string; coordinates: number[] } }[] };

/** The test museum before its first import, without what the committed import of routes left. */
function museum(t: { after(f: () => void): void }) {
  const m = new TestMuseum(t);
  rmSync(join(m.root, 'data', 'route', 'routes-00.jsonl'));
  const rows = (): Row[] => readFileSync(join(m.raw, FILE), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Row);
  /** Writes the segments and their line anew. */
  const segments = (change: (r: Row[]) => Row[] | void, line: object = {}): void => {
    const all = rows();
    const next = (change(all) ?? all).map((r) => JSON.stringify(r) + '\n').join('');
    writeFileSync(join(m.raw, FILE), next);
    const manifest = join(m.raw, 'manifests', 'harvest_manifest-test.jsonl');
    writeFileSync(manifest, readFileSync(manifest, 'utf8').split('\n').map((l) => (l.includes(`"${FILE}"`) ? JSON.stringify({ ...JSON.parse(l) as object, sha256: createHash('sha256').update(next).digest('hex'), file_size_bytes: Buffer.byteLength(next), ...line }) : l)).join('\n'));
  };
  const plan = () => {
    const out = join(m.dir, 'out');
    const got = m.ingest(['--plan', '--plan-out', out]);
    assert.equal(got.code, 0, got.text);
    let records: string;
    try { records = readFileSync(join(out, 'records', 'route.jsonl'), 'utf8'); } catch { records = ''; }
    const made = records.split('\n').filter(Boolean).map((l) => JSON.parse(l) as R);
    return { ...got, of: (id: string) => made.find((r) => r.id === id), made, report: readFileSync(join(out, 'reports', 'routes.md'), 'utf8') };
  };
  return { m, segments, plan };
}
const copy = (r: Row, id: number, name: string, more: Partial<Row> = {}): Row => ({ ...r, id, properties: { ...r.properties, name }, ...more });
const AB = 'route/test-gate-test-well';

test('a road: its stops as places where the number joins one, else as named points; its facts and its doubt', (t) => {
  const { plan } = museum(t);
  const got = plan();
  const road = got.of(AB)!;
  assert.deepEqual(road.stops, [{ id: 'place/test-town-alpha', s: 0 }, { t: 'Test Station', geo: [5.1, 5.1], s: 0 }, { id: 'place/test-town-beta', s: 0 }]);
  assert.deepEqual([road.kind, road.label, road.x], ['roman-road', 'Test Gate–Test Well road', { conjectured: true, segments: [101, 102] }]);
  assert.equal(road.facts!.find((f) => f.k === 'certainty')!.v, 'certain 50%, conjectured 50%');
  assert.equal(road.src[0]!.loc, 'segments 101, 102');
  assert.equal(got.of('route/test-well-test-ford')!.x!.conjectured, undefined);
  assert.equal(got.of('route/test-track'), undefined, 'a secondary road makes no record');
  assert.match(got.report, /stops joined to a place: 3/);
  assert.match(got.report, /segments of the secondary layer: 1/);
  assert.match(got.report, /Test Station\/Statio Probationis \(Pleiades 990000003\): 1 road/);
});

// The stop is asked for by the name that the file has beside the number, so the gate can prove the number. Another name proves nothing.
test('a museum sentence belongs to its named road and unused sentences are reported', (t) => {
  const { m, plan } = museum(t);
  const settings = { v: 1, near_km: 2, gap_km: 2, min_stops: 2, to: {} };
  const sentence = 'The road ran from Test Gate to Test Well.';
  m.write('ingest/routes.json', { ...settings, sentences: { 'Test Gate-Test Well': sentence, 'Unknown Road': 'A sentence.' } });
  const got = plan();
  assert.equal(got.of(AB)?.desc, sentence);
  assert.equal(got.of('route/test-well-test-ford')?.desc, undefined);
  assert.match(got.report, /without a sentence of the museum: 1/);
  assert.match(got.report, /Unknown Road/);
  assert.throws(() => readSettings(JSON.stringify({ ...settings, sentences: { 'Test Gate-Test Well': ' ' } })), /sentences/);
});

test('a number that stands beside another name is no proof of it', () => {
  const values = jsonOf(FILE, readFileSync(join(ENGINE, 'tests', 'fixtures', 'ingest', 'own', FILE)));
  assert.equal(identifierFits(values, '990000001', ['Test Town Alpha']), true);
  assert.equal(identifierFits(values, '990000001', ['Test Town Beta']), false);
  assert.equal(identifierFits(values, '990000009', ['Test Town Alpha']), undefined);
});

test('a road mostly abroad is listed with its share, and the setting "to" gives it to a museum', (t) => {
  const { m, segments, plan } = museum(t);
  segments((all) => { all.push(copy(all.find((r) => r.id === 201)!, 401, 'Test Well-Abroad', { in_country: false })); });
  const got = plan();
  assert.equal(got.of('route/test-well-abroad'), undefined);
  assert.match(got.report, /Test Well-Abroad: 0% of its length in the country/);
  m.write('ingest/routes.json', { v: 1, near_km: 2, gap_km: 2, min_stops: 2, to: { 'Test Well-Abroad': 'testland', 'No Such-Road': 'testland' } });
  const next = plan();
  assert.ok(next.of('route/test-well-abroad'));
  assert.match(next.report, /Names in "to" of the settings that no road has\n\n- No Such-Road/);
});

test('a second run changes nothing, and a road stays at its address when a segment of it is gone', (t) => {
  const { m, segments } = museum(t);
  assert.equal(m.ingest().code, 0);
  const first = m.read('data/route/routes-00.jsonl');
  assert.match(m.ingest(['--on', '2026-12-28']).text, /routes: nothing new/);
  rmSync(join(m.root, 'ingest', 'stamps.json'));
  assert.equal(m.ingest(['--on', '2026-12-28']).code, 0);
  assert.equal(m.read('data/route/routes-00.jsonl'), first);
  // The segment with the smallest id goes: the other one now holds both towns.
  segments((all) => all.filter((r) => r.id !== 101).map((r) => (r.id === 102 ? { ...r, geometry: { type: 'LineString', coordinates: [[4.1, 7.1], [5.1, 5.1], [6.1, 3.1]] }, pleiadesPlaces: [...all.find((x) => x.id === 101)!.pleiadesPlaces, ...r.pleiadesPlaces] } : r)));
  assert.equal(m.ingest(['--on', '2026-12-29']).code, 0);
  assert.deepEqual([m.record(AB)!.ext!['itiner-e'], m.record(`${AB}-2`)], ['102', undefined]);
});

test('al-Thurayya is not asked for: a line of it whose file is missing is never looked at, and the ledger does not name it', (t) => {
  const { m } = museum(t);
  const path = 'places/al-thurayya/althurayya-master.tar.gz';
  m.harvest('harvest_manifest-two.jsonl', { ...m.lineOf(FILE), source: 'al-thurayya', local_path: path });
  const got = m.ingest();
  assert.equal(got.code, 0, got.text);
  assert.ok(!m.has('ingest/reports/held.md') || !m.read('ingest/reports/held.md').includes(path));
  assert.ok(!m.ledger().some((l) => l.path === path));
  assert.ok(m.ledger().some((l) => l.path === FILE && l.by === 'ingest/routes'));
});

test('a line without an open licence makes no road, and a source record with other terms stops the step', (t) => {
  const { m, segments, plan } = museum(t);
  segments(() => undefined, { license: 'All rights reserved', license_class: 'unknown' });
  assert.equal(plan().made.length, 0);
  segments(() => undefined, { license: 'CC BY-SA 4.0 (made up)', license_class: 'cc-by-sa' });
  const got = m.ingest(['--plan']);
  assert.notEqual(got.code, 0);
  assert.match(got.text, /other terms than their data/);
});

// The name comes from the list itself and is never written or printed here: the made-up road carries it for this test alone.
test('the hard block: a road with a blocked name is not written, and no text of the museum holds the name', (t) => {
  const entry = BLOCKED.findIndex((b, i) => findBlocked(b.label).some((h) => h.entry === i + 1)) + 1;
  assert.ok(entry > 0);
  const name = BLOCKED[entry - 1]!.label;
  const { m, segments } = museum(t);
  segments((all) => { for (const r of all) if (r.id === 201) r.properties.name = name; });
  const got = m.ingest(['--on', '2026-12-27', '--blocked-report', m.out]);
  assert.ok(m.record(AB));
  const said = [got.text, ...Object.entries(m.snapshot()).filter(([f]) => f.startsWith('ingest/') || f.startsWith('data/')).map(([, v]) => v), m.read('ingest/reports/routes.md')];
  assert.ok(said.every((s) => !s.includes(name)), 'a text holds the name');
  assert.ok((m.read('data/route/test-00.jsonl') + m.read('data/route/routes-00.jsonl')).split('\n').filter(Boolean).length === 2, 'the road of the entry is not there');
});

test('the lines of the map: the same bytes twice, source, licence and credit at the head, a doubtful segment marked, the secondary road without a record', (t) => {
  const { m } = museum(t);
  assert.equal(m.ingest().code, 0);
  const run = () => { const got = m.tool('tools/maps/route-lines.ts'); assert.equal(got.code, 0, got.text); return m.read('derived/geo/routes.geojson'); };
  const first = run();
  assert.equal(run(), first);
  const file = JSON.parse(first) as { source: string; licence: string; credit: string; features: { properties: Record<string, string> }[] };
  assert.deepEqual([file.source, file.licence], ['source/itiner-e', 'CC BY 4.0']);
  assert.match(file.credit, /made-up terms/);
  assert.deepEqual(file.features.map((f) => f.properties), [
    { route: AB, certainty: 'certain' }, { route: AB, certainty: 'conjectured' }, { route: 'route/test-well-test-ford', certainty: 'certain' },
    { layer: 'secondary', name: 'Test Track', certainty: 'hypothetical' },
  ]);
});

test('the page of a road says that a part, or the whole, of its line is a reconstruction', () => {
  const store = load();
  const road = store.byId.get(AB)!;
  const says = (r: R) => recordView(store, r).remarks.join(' ');
  assert.equal(says(road), "A part of this line is a scholar's reconstruction.");
  assert.equal(says({ ...road, facts: [{ k: 'certainty', v: 'conjectured' }] }), "This line is a scholar's reconstruction.");
  assert.equal(says(store.byId.get('route/test-well-test-ford')!), '');
  assert.ok(!road.low && store.byId.get('route/test-well-test-ford')!.low, 'a road with two stops at places has a page; one with one does not');
});
