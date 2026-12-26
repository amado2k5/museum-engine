// The checks that the engine has new: each one finds its fault, and is silent where there is none.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimProblems, typedFigures } from '../tools/check/claims.ts';
import { contrastProblems, type Jobs } from '../tools/check/contrast.ts';
import { candidates, missingFlags } from '../tools/check/depiction.ts';
import { belowFloor, rawLede } from '../tools/check/floor.ts';
import { classPathFaults, pinFaults, registryFaults, takenFromReference, workflowFaults } from '../tools/check/museum.ts';
import { heaps, knownFaults, positionFault, type Placed } from '../tools/check/positions.ts';
import { CALENDARS, dateProblem, officialFaults, sourceFaults } from '../tools/check/records.ts';
import type { Rec } from '../tools/ingest/lib/types.ts';
import { mergeSchema, schema } from '../tools/lib/schema.ts';
import { standsAbove } from '../site/lib/floor.ts';

test('claims: a figure that the museum says of itself is counted, and never typed', () => {
  assert.deepEqual(typedFigures('The museum holds 1,234 records and 12 open sources.'), ['1,234 records', '12 open sources']);
  assert.deepEqual(typedFigures('In 1912 the town fell. Page 12.'), []);
  const values = new Map([['records', 1234]]);
  assert.deepEqual(claimProblems('<b data-claim="records">1,234</b>', values), []);
  assert.match(claimProblems('<b data-claim="records">1,200</b>', values).join(), /says 1,200 for "records"; the data has 1234/);
  assert.match(claimProblems('<b data-claim="records"></b>', values).join(), /says nothing/);
  assert.match(claimProblems('<b data-claim="wonders">3</b>', values).join(), /none that the engine can count/);
  // A page about the museum may hold no figure without the mark.
  assert.match(claimProblems('<main><p>We hold 40 records.</p></main>', values, true).join(), /without data-claim/);
  assert.deepEqual(claimProblems('<main><p>We hold <b data-claim="records">1,234</b> records.</p></main>', values, true), []);
});

test('positions: inside the map, the right way round', () => {
  const frame: [number, number, number, number] = [30, 0, 50, 10];
  assert.equal(positionFault([5, 40], frame), undefined);
  assert.match(positionFault([40, 5], frame)!, /exchanged/);
  assert.match(positionFault([60, 80], frame)!, /outside the frame/);
});

test('positions: the two known pairs find a source whose columns are exchanged', () => {
  const at = (p: Record<string, [number, number]>) => (id: string) => p[id];
  const known = { north_of: ['place/a', 'place/b'], east_of: ['place/b', 'place/a'] } as Parameters<typeof knownFaults>[0];
  assert.deepEqual(knownFaults(known, at({ 'place/a': [9, 1], 'place/b': [2, 8] })), []);
  assert.equal(knownFaults(known, at({ 'place/a': [1, 9], 'place/b': [8, 2] })).length, 2);
  assert.match(knownFaults(known, at({ 'place/a': [9, 1] })).join(), /place\/b has no position/);
  assert.equal(knownFaults(undefined, at({})).length, 2);
});

test('positions: many unrelated records on one point are a heap; records with a tie count once', () => {
  const r = (id: string, rel: Placed['rel'] = []): Placed => ({ id, geo: [1, 2], rel });
  assert.deepEqual(heaps([r('place/a'), r('place/b')], 2), []);
  assert.deepEqual(heaps([r('place/a'), r('place/b'), r('place/c')], 2), [{ geo: '1, 2', ids: ['place/a', 'place/b', 'place/c'] }]);
  assert.deepEqual(heaps([r('place/a'), r('monument/b', [['located_in', 'place/a']]), r('place/c')], 2), []);
});

test('floor: an account, a picture or enough connections give a page, and a tie is always needed', () => {
  const none = { account: false, picture: false, connections: 0 };
  assert.match(belowFloor({ ...none, connections: 1 }, 2)!, /1 connection; the floor of the museum is 2/);
  for (const has of [{ account: true }, { picture: true }, { connections: 2 }]) {
    assert.equal(belowFloor({ ...none, ...has }, 2), undefined);
    assert.equal(standsAbove({ ...none, ...has, tie: true }, 2), true);
    assert.equal(standsAbove({ ...none, ...has, tie: false }, 2), false);
  }
  assert.equal(standsAbove({ ...none, tie: true }, 2), false);
});

test('ledes: a raw description of Wikidata opens no page', () => {
  for (const raw of ['city in the north', 'Wikimedia list article', 'A scholar, d.1257', 'A test poet (1201–1257)', 'Family name']) assert.ok(rawLede(raw), raw);
  for (const good of ['A walled town on the river, seat of a test dynasty.', 'The first ruler of the house. He built the wall (still standing) in 1201.']) assert.equal(rawLede(good), undefined, good);
});

test('engine-pin: the checkout and every workflow follow the version of museum.json', () => {
  const pin = { ref: 'v1.2.0', sha: 'a'.repeat(40) };
  assert.deepEqual(pinFaults(pin, 'a'.repeat(40)), []);
  assert.match(pinFaults(pin, 'b'.repeat(40)).join(), /the engine is at b+/);
  assert.match(pinFaults(pin, undefined).join(), /no git checkout/);
  assert.match(pinFaults({ ref: 'v1.2.0' }, 'a'.repeat(40)).join(), /full commit/);
  const flow = (ref: string) => `jobs:\n  build:\n    uses: amado2k5/museum-engine/.github/workflows/build.yml@${ref}\n`;
  for (const ref of [pin.ref, pin.sha]) assert.deepEqual(workflowFaults(flow(ref), pin), []);
  assert.deepEqual(workflowFaults(flow('main'), pin).map((x) => x.line), [3]);
  // The checks and the keep-awake job follow the main branch (decision E13).
  for (const f of ['cloudflare-check.yml', 'neo4j-check.yml', 'keep-awake.yml']) {
    assert.deepEqual(workflowFaults(flow('main').replace('build.yml', f), pin), [], f);
    assert.match(workflowFaults(flow('v1.2.0').replace('build.yml', f), pin)[0]!.message, /follows the main branch/);
  }
});

test('own-design: a museum neither copies nor names the reference theme', () => {
  const twin = new Map([['b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9', 'site/reference/shell.ts']]);
  assert.match(takenFromReference(Buffer.from('hello world'), true, twin)!, /is a copy of site\/reference\/shell\.ts/);
  assert.match(takenFromReference(Buffer.from("import x from '../engine/site/reference/shell.ts';"), true, twin)!, /takes nothing/);
  assert.equal(takenFromReference(Buffer.from("import x from '../engine/site/kit/parts.ts';"), true, twin), undefined);
});

test('class-paths: a museum keeps the class words of the engine in its addresses, and gives a class of its own any word', () => {
  type Classes = { classes: Record<string, { path?: string; label?: string; plural?: string; page?: boolean }> };
  const base = schema<Classes>('classes');
  const faults = (own: Classes['classes']) => classPathFaults(base.classes, mergeSchema<Classes>('classes', base, { classes: own }).classes);
  assert.deepEqual(faults({}), []);
  for (const cls of Object.keys(base.classes)) {
    assert.match(faults({ [cls]: { path: 'own-word' } }).join(), new RegExp(`^the class "${cls}" has the path "own-word", .* begin with /${cls}/`), cls);
    assert.deepEqual(faults({ [cls]: { path: cls, label: 'a word of the page', plural: 'words' } }), [], 'the words that a visitor reads are the museum\'s own');
  }
  assert.deepEqual(faults({ voyage: { path: 'sailing', label: 'voyage', plural: 'voyages', page: true } }), []);
  // A path that the engine itself gives is the one that counts.
  assert.deepEqual(classPathFaults({ area: { path: 'land' } }, { area: { path: 'land' } }), []);
  assert.equal(classPathFaults({ area: { path: 'land' } }, { area: {} }).length, 1);
});

test('registry: a shared subject is written by its home museum', () => {
  const homes = new Map([['person/shared', 'homeland']]);
  assert.deepEqual(registryFaults([{ id: 'person/shared', own: 'homeland' }, { id: 'person/other' }], homes, 'testland'), []);
  assert.match(registryFaults([{ id: 'person/shared' }], homes, 'testland')[0]!.message, /must carry own "homeland"/);
  assert.deepEqual(registryFaults([{ id: 'person/shared' }], homes, 'homeland'), []);
  assert.match(registryFaults([{ id: 'person/shared', own: 'testland' }], homes, 'homeland')[0]!.message, /home is this museum/);
});

test('contrast: every colour has a job, and reaches the ratio of its job in both themes', () => {
  const names = { light: 'Day', dark: 'Dusk' };
  const jobs: Jobs = { background: ['bg'], text: ['ink'], graphic: ['line'] };
  const good = { bg: { light: '#ffffff', dark: '#000000' }, ink: { light: '#222222', dark: '#eeeeee' }, line: { light: '#777777', dark: '#888888' } };
  assert.deepEqual(contrastProblems(good, names, jobs), []);
  assert.match(contrastProblems({ ...good, ink: { light: '#222222', dark: '#444444' } }, names, jobs).join(), /^Dusk: --ink on --bg is [\d.]+:1; it needs 4\.5:1$/);
  assert.match(contrastProblems({ ...good, glow: good.ink }, names, jobs).join(), /--glow stands in no list/);
  assert.match(contrastProblems({ bg: good.bg, line: good.line }, names, jobs).join(), /--ink is missing/);
});

const NO_MARKS = { wikidata: [], records: [], entities: [] } as unknown as Parameters<typeof missingFlags>[1];
const media = (more: object) => ({ id: 'media/x', kind: 'image', label: 'A bowl', ...more }) as Parameters<typeof missingFlags>[0][number];

test('depiction: a second look finds an unflagged picture by words that the flag does not come from', () => {
  // In each place where a holder writes: the title, the description, another title, a tag, a subject term.
  const skull = [{ label: 'A skull from the test cave' }, { desc: 'Two skeletons, in the ground' }, { names: [{ t: 'Trophy head', lang: 'en' }] },
    { facts: [{ k: 'tags', v: 'human bones' }] }, { x: { subjects: ['pottery', 'corpses'] } }];
  for (const more of skull) assert.deepEqual(candidates(media(more)).map((c) => c.flag), ['human-remains'], JSON.stringify(more));
  for (const more of [{ label: 'The Nativity' }, { desc: 'A miniature with Moses' }, { facts: [{ k: 'subject terms', v: 'Buraq' }] }]) {
    assert.deepEqual(candidates(media(more)).map((c) => c.flag), ['prophet-depiction'], JSON.stringify(more));
  }
  // A building that bears a holy name shows nobody, and a plain bowl is a plain bowl.
  for (const more of [{ label: 'Church of the Virgin Mary' }, { label: 'The Prophet’s Mosque' }, {}]) assert.deepEqual(candidates(media(more)), [], JSON.stringify(more));
});

test('depiction: a hit stands until the picture is flagged, or cleared by name', () => {
  const hit = media({ label: 'A skull from the test cave' });
  assert.match(missingFlags([hit], NO_MARKS)[0]!.message, /media\/x should carry the flag human-remains/);
  assert.deepEqual(missingFlags([{ ...hit, flags: ['human-remains'] }], NO_MARKS), []);
  assert.deepEqual(missingFlags([hit], NO_MARKS, new Set(['media/x human-remains'])), []);
  assert.equal(missingFlags([hit], NO_MARKS, new Set(['media/x prophet-depiction'])).length, 1, 'a hit is cleared for its own flag only');
});

test('depiction: a picture takes after its object, and after a person who is never shown', () => {
  const object = { id: 'object/o', kind: 'human-remains', label: 'A burial', img: ['media/x'], flags: ['human-remains'] } as Parameters<typeof missingFlags>[0][number];
  assert.deepEqual(missingFlags([object, media({})], NO_MARKS).map((x) => x.id), ['media/x']);
  const person = { id: 'person/p', kind: 'person', label: 'A', flags: ['no-depiction'] } as Parameters<typeof missingFlags>[0][number];
  assert.match(missingFlags([person, media({ rel: [['depicts', 'person/p']] })], NO_MARKS)[0]!.message, /prophet-depiction: it is a picture of person\/p/);
});

test('sources: a statement leaves out its source only when the record has exactly one', () => {
  const known = new Set(['source/a', 'source/b']);
  const rec = (src: string[], s?: number): Rec => {
    const at = s === undefined ? {} : { s };
    return { id: 'place/x', kind: 'town', label: 'X', names: [{ t: 'Eks', lang: 'fr', ...at }], facts: [{ k: 'height', v: 1, ...at }], rel: [['near', 'place/y', { ...at }]],
      stops: [{ t: 'A stop', ...at }], start: { y: 1, ...at }, end: { y: 2, ...at }, src: src.map((id) => ({ id })), prov: { by: 'test', v: 1 } };
  };
  assert.deepEqual(sourceFaults(rec(['source/a']), known), []);
  assert.deepEqual(sourceFaults(rec(['source/a', 'source/b'], 1), known), []);
  // Each of the six kinds of statement is asked, and each fault names its statement.
  const open = sourceFaults(rec(['source/a', 'source/b']), known);
  assert.deepEqual(open.map((m) => /: the (name|fact|edge|stop|date "start"|date "end")/.exec(m)?.[1]), ['name', 'fact', 'edge', 'stop', 'date "start"', 'date "end"']);
  assert.ok(open.every((m) => /names no source, and the record has 2/.test(m)));
  // A number that is there is held to the list, also with one source.
  assert.equal(sourceFaults(rec(['source/a'], 1), known).length, 6);
  assert.equal(sourceFaults(rec(['source/a', 'source/b'], 2), known).length, 6);
  assert.match(sourceFaults(rec(['source/a', 'source/c'], 0), known).join(), /source\/c does not exist/);
  assert.match(sourceFaults(rec([]), known).join(), /no source/);
});

test('schema: a date names only a calendar that the engine can show', () => {
  for (const cal of [undefined, ...CALENDARS]) assert.equal(dateProblem({ y: 1500, m: 1, d: 2, p: 'day', ...(cal ? { cal } : {}) }, 'start'), null);
  for (const cal of ['hijri', 'Julian', 'rumi', '']) assert.match(dateProblem({ y: 1500, cal }, 'start')!, /is no calendar that the engine can show/, cal);
});

test('schema: a museum that copies official texts names the law and its source', () => {
  const law = { law: 'Test Law 1, article 2', law_source: 'https://law.example/1' };
  assert.deepEqual(officialFaults([], {}, new Set()), []);
  assert.equal(officialFaults(['work/x'], schema<{ classes: Record<string, object> }>('licences').classes.official!, new Set()).length, 2, 'the base list of the engine names no law');
  assert.deepEqual(officialFaults(['work/x'], law, new Set()), []);
  assert.deepEqual(officialFaults(['work/x'], { ...law, law_source: 'source/law' }, new Set(['source/law'])), []);
  assert.match(officialFaults(['work/x'], { ...law, law: ' ' }, new Set()).join(), /names no law/);
  assert.match(officialFaults(['work/x'], { ...law, law_source: 'source/law' }, new Set()).join(), /neither an https address nor a record/);
  // The museum adds the two keys to the base class; it does not write the class again.
  const own = mergeSchema<{ classes: Record<string, object> }>('licences', schema('licences'), { classes: { official: law } });
  assert.deepEqual(officialFaults(['work/x'], own.classes.official!, new Set()), []);
});
