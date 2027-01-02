import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LISTS, addresses, applyPattern, describe, existingItems, formerArea, identifiers, labelRepairs, offices, protectLiving, readSettings, recordDates, recordFacts, recordNames, relations, select, suggestionsForCopy } from '../tools/ingest/wikidata.ts';
import { ruleReader } from '../tools/ingest/lib/rule.ts';
import { valueReader, valuesFile } from '../tools/ingest/lib/values.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestMuseum } from './lib/ingest-museum.ts';
import { Registry } from '../tools/ingest/lib/registry.ts';
import { keepRules } from '../tools/ingest/lib/leftout.ts';
import type { Rec } from '../tools/ingest/lib/types.ts';
import type { WdEntity } from '../tools/ingest/lib/wd.ts';

const settings = {
  v: 1, max_records: 80000, aliases: { en: 8, other: 4 }, imp: [40, 10],
  person_needs: ['enwiki', 'arwiki', 'office'], living_needs: ['must-not-miss', 'imp-1', 'imp-2'],
  patterns: true, contested: [], keep: [], leave_out: [],
};

test('Wikidata settings retain named editorial decisions and reject ambiguous rows', () => {
  const row = ['Q90000001', 'Test Person', 'A dispute'];
  const read = (over: object) => readSettings(JSON.stringify({ ...settings, ...over }));
  assert.deepEqual(read({ contested: [row] }).contested, [row]);
  assert.throws(() => read({ contested: [row, row] }), /names one item twice/);
  assert.throws(() => read({ keep: [['Q90000001', 'Test Person']] }), /the reason/);
  assert.throws(() => read({ leave_out: [['Q0', 'Test Person', 'A reason']] }), /the label/);
  assert.throws(() => read({ living_needs: [] }), /living_needs/);
  assert.throws(() => read({ max_records: 0 }), /max_records/);
  assert.throws(() => read({ unknown: true }), /unknown key/);
});


const person = (q: string, nsl: number, c: WdEntity['c'] = {}): WdEntity => ({
  q, nsl, en: 'Test Writer', sl: { en: 'Test Writer' }, c: { P31: ['Q5'], ...c },
});
const selection = (entities: WdEntity[], change: object = {}) => select(entities, {
  rules: keepRules(new Map(), entities), settings: readSettings(JSON.stringify({ ...settings, ...change })),
  heldTypes: new Set(), existing: new Map(),
});

test('the better known person gets the first address, with a year for a namesake', () => {
  const a = person('Q90000001', 12, { P569: [{ t: '+1800-01-01', p: 9 }] });
  const b = person('Q90000002', 19);
  const registry = Registry.fromRecords([]);
  const { selected } = selection([a, b]);
  assert.deepEqual(selected.map((c) => c.entity.q), [b.q, a.q]);
  const ids = addresses(selected, registry.mint.bind(registry));
  assert.equal(ids.get(b.q), 'person/test-writer');
  assert.equal(ids.get(a.q), 'person/test-writer-1800');
  assert.throws(() => selection([a], { contested: [[a.q, 'Another name', 'Reason']] }), /different label/);
});

test('only a selected person can bring an office into the plan', () => {
  const office = { ...person('Q90000003', 4), en: 'Test Office', c: { P31: ['Q4164871'] } };
  const a = person('Q90000001', 12, { P39: [office.q] });
  assert.equal(selection([office]).selected.length, 0);
  assert.equal(selection([office, a]).selected.length, 2);
  assert.equal(selection([office, a], { leave_out: [[a.q, a.en, 'Reason']] }).selected.length, 0);
});

test('a copied record owns its address and is not written a second time', () => {
  const a = person('Q90000001', 12);
  const registry = Registry.fromRecords([]);
  registry.claim('person/previous', ['wikidata:' + a.q]);
  const result = select([a], {
    rules: keepRules(new Map(), [a]), settings: readSettings(JSON.stringify(settings)),
    heldTypes: new Set(), existing: existingItems([a], registry),
  });
  assert.equal(result.selected.length, 0);
  assert.equal(result.reused.get(a.q), 'person/previous');
});

test('only missing statements about a historical copy are suggested', () => {
  const item = person('Q90000001', 12, { P22: ['Q90000002'], P25: ['Q90000003'], P39: ['Q90000004'] });
  const rec: Rec = {
    id: 'person/test', kind: 'person', label: 'Test', src: [], prov: { by: 'ingest/im', v: 1 },
    end: { y: 900, p: 'year' }, rel: [['child_of', 'person/parent']],
  };
  const addresses = new Map([['Q90000002', 'person/parent']]);
  const suggest = (copy: Rec) => suggestionsForCopy(item, copy, addresses, ruleReader(), () => undefined, 1900);
  assert.deepEqual(suggest(rec), [
    '`person/test` | child of Q90000003 | Q90000001, P25',
    '`person/test` | held the office Q90000004 | Q90000001, P39',
  ]);
  assert.deepEqual(suggest({ ...rec, end: undefined }), []);
  assert.deepEqual(suggest({ ...rec, prov: { by: 'ingest/wikidata', v: 1 } }), []);
  assert.equal(rec.rel?.length, 1);
});

test('a documented label repair checks the stored label and passes both names through the guard', () => {
  const item = person('Q90000001', 12);
  const candidate = selection([item]).selected[0]!;
  const items = new Map([[item.q, item]]);
  const row = [item.q, item.en!, 'Correct Name', 'The other language gives this spelling'];
  const repair = labelRepairs(items, [row]).get(item.q);
  const read = (reader: (s: string) => number[]) => recordNames(candidate, { en: ['Latn'] }, settings.aliases, 1800, reader, repair);
  assert.equal(read(() => []).label, 'Correct Name');
  assert.equal(item.en, row[1]);
  assert.deepEqual(read((s) => s === row[1] ? [4] : []), { caught: [4] });
  assert.deepEqual(read((s) => s === row[2] ? [5] : []), { caught: [5] });
  assert.throws(() => labelRepairs(items, [[item.q, 'Stale label', 'New label', 'reason']]), /different source label/);
  assert.throws(() => labelRepairs(items, [row, row]), /twice/);
  assert.throws(() => labelRepairs(items, [[item.q, item.en!, 'New label', '']]), /reason/);
});

test('an old record can lose an alias, but a recent one or a caught label is held', () => {
  const a = person('Q90000001', 12);
  a.al = { en: ['Other Name', 'Test Wall', 'Another Name'] };
  const candidate = selection([a]).selected[0]!;
  const reader = (s: string) => s === 'Test Wall' ? [4] : [];
  const read = (last?: number) => recordNames(candidate, { en: ['Latn'] }, { en: 1, other: 0 }, last, reader);
  assert.deepEqual(read(1850).names, [{ t: 'Other Name', lang: 'en', type: 'variant', s: 0 }]);
  assert.deepEqual(read(1950), { caught: [4] });
  assert.deepEqual(read(), { caught: [4] });
  a.en = 'Test Wall';
  assert.deepEqual(read(1850), { caught: [4] });
});

test('dates use precision, rank and qualifiers without turning work into a life span', () => {
  const date = (y: number, p = 9) => ({ t: '+' + y + '-04-02T00:00:00Z', p });
  const read = (c: WdEntity['c']) => recordDates(selection([person('Q90000001', 12, c)]).selected[0]!, new Set(['Q90000099']));
  assert.deepEqual([11, 10, 9, 8, 7, 6].map((p) => read({ P569: [date(1800, p)] }).start?.p), ['day', 'month', 'year', 'decade', 'century', 'millennium']);
  assert.equal(read({ P569: [{ v: date(1800), q: { P1480: 'Q90000099' } }] }).start?.p, 'circa');
  assert.match(read({ P569: [date(1800), date(1801)] }).start!.note!, /1801/);
  const bad = read({ P569: [date(1900)], P570: [date(1800)] });
  assert.equal(bad.reversed, true);
  assert.equal(bad.start, undefined);
  assert.equal(bad.end, undefined);
  const active = read({ P2031: [date(1880)], P2032: [date(1890)] });
  assert.equal(active.start, undefined);
  assert.equal(active.end, undefined);
  assert.equal(active.facts[0]?.v, '1880–1890');
});

test('relations use the stated country capital, keep parent qualifications and defer unknown targets', () => {
  const a = person('Q90000001', 12, {
    P22: [{ v: 'Q90000002', q: { P5102: 'Q18912752' } }],
    P40: ['Q90000003'], P26: ['Q90000004'], P19: ['Q90000005'],
  });
  const candidate = selection([a]).selected[0]!;
  const ids = new Map([['Q90000002', 'person/father'], ['Q90000004', 'person/earlier']]);
  const rel = relations(candidate, 'person/writer', ids, new Set());
  assert.deepEqual(rel, [
    ['born_in', 'wikidata:Q90000005', { s: 0 }],
    ['child_of', 'person/father', { role: 'father', cert: 'disputed', s: 0 }],
  ]);
  const state = { ...candidate, cls: 'state', entity: { ...a, c: {
    P36: [{ v: 'Q90000006', q: { P580: { t: '+1098-01-01', p: 9 } } }],
  } } };
  assert.deepEqual(relations(state, 'state/test', ids, new Set()), [
    ['had_capital', 'wikidata:Q90000006', { from: 1098, s: 0 }],
  ]);
});

test('a ruled state is distinct from an ordinary office, and dated claims replace bare ones', () => {
  const q = 'Q90000006';
  const rules = ruleReader({
    offices: [{ id: 'state/test', label: 'Test Ruler', wikidata: q }], jurisdictions: [],
    about_dates: { qualifier: 'P1480', values: [] },
  });
  const a = person('Q90000001', 12, { P39: [
    q, { v: q, q: { P580: { t: '+0847-01-01', p: 9 }, P582: { t: '+0861-01-01', p: 9 }, P1545: '10' } },
    'Q90000007',
  ] });
  const result = offices(a, 'person/writer', new Map([['Q90000007', 'topic/office']]), rules, () => undefined, valueReader(valuesFile()));
  assert.deepEqual(result.rel, [
    ['ruler_of', 'state/test', { from: 847, to: 861, ordinal: 10, s: 0 }],
    ['held_office', 'topic/office', { s: 0 }],
  ]);
});

test('missing and unread fact values are reported without printing a Wikidata number', () => {
  const a = person('Q90000001', 12, {
    P106: ['Q90000002'], P166: ['Q90000003'], P186: ['Q90000004'],
    P2048: [{ v: 2, u: 'Q11573' }],
  });
  const values = valueReader(valuesFile());
  const labels = new Map([['Q90000002', 'An unread occupation'], ['Q90000004', 'Stone']]);
  const result = recordFacts(selection([a]).selected[0]!, 'person/test', (q) => labels.get(q), values);
  assert.deepEqual(result.missing, ['Q90000003']);
  assert.deepEqual(result.facts, [{ k: 'material', v: 'Stone', s: 0 }, { k: 'height', v: 2, u: 'm', s: 0 }]);
  assert.equal(values.missing().length, 1);
  assert.throws(() => values.done(), /An unread occupation/);
});

test('a possible living person retains public roles but loses family, private ties and exact birth dates', () => {
  const record: Rec = {
    id: 'person/test', label: 'Test Writer', kind: 'person', src: [], prov: { by: 'ingest/wikidata', v: 1 },
    start: { y: 1999, m: 1, d: 2, p: 'day' }, desc: 'A private note.',
    rel: [['born_in', 'place/a'], ['child_of', 'person/b'], ['held_office', 'topic/c'], ['lived_in', 'place/d']],
    facts: [{ k: 'citizenship', v: 'Testland' }, { k: 'award', v: 'Medal' }],
  };
  assert.equal(protectLiving(record, true), true);
  assert.deepEqual(record.start, { y: 1999, p: 'year', s: 0 });
  assert.deepEqual(record.rel, [['held_office', 'topic/c']]);
  assert.equal(record.facts, undefined);
  assert.equal(record.desc, undefined);
});

test('former divisions use the unit of their own time, without adopting later borders', () => {
  const time = (y: number) => ({ t: '+' + y + '-01-01', p: 9 });
  const land = person('Q90000001', 3, {
    P31: [{ v: 'Q330425', q: { P580: time(1600), P582: time(1700) } }],
    P131: [{ v: 'Q90000002', q: { P582: time(1680) } }, { v: 'Q90000003', q: { P580: time(1800) } }],
  });
  const candidate = { entity: land, cls: 'place', kind: 'former-division', imp: 3 as const };
  const entities = new Map([[land.q, land]]);
  const areas = new Map([['Q90000002', 'area/earlier'], ['Q90000003', 'area/later']]);
  assert.equal(formerArea(candidate, entities, areas, new Set()), 'area/earlier');
  assert.equal(formerArea(candidate, entities, new Map([['Q90000003', 'area/later']]), new Set()), undefined);
  const rules = keepRules(new Map(), [land]);
  rules.classify = (e) => e.q === land.q ? { cls: 'place', kind: 'former-division' } : { cls: 'person', kind: 'person' };
  const options = { rules, settings: readSettings(JSON.stringify(settings)), heldTypes: new Set<string>(), existing: new Map<string, string>() };
  assert.equal(select([land], options).selected.length, 0);
  const writer = person('Q90000004', 12, { P19: [land.q] });
  assert.equal(select([writer, land], options).selected.length, 2);
});

test('pictures are identifiers only and prefer the ranked statement', () => {
  const a = person('Q90000001', 12, { P18: [{ v: 'Earlier.jpg', n: 1 }, 'Chosen.jpg'], P373: ['A category'], P214: ['12345'] });
  assert.deepEqual(identifiers(a), { ext: { wikidata: a.q, viaf: '12345' }, x: { p18: 'Chosen.jpg', commonscat: 'A category' } });
  assert.deepEqual(identifiers(person('Q90000002', 12, { P18: ['unknown'] })).x, {});
});

test('a pattern leaves the description for a writer when the museum bars its wording', () => {
  const rec: Rec = {
    id: 'event/test', kind: 'battle', label: 'A battle', src: [], prov: { by: 'ingest/wikidata', v: 1 }, x: {},
  };
  const voice = { words: ['conquest'], feeling: [], names: [] };
  applyPattern(rec, 'Conquest at Test Town in 1402', voice);
  assert.equal(rec.desc, undefined);
  assert.equal(rec.x?.desc_by, undefined);
  applyPattern(rec, 'Battle at Test Town in 1402', voice);
  assert.equal(rec.desc, 'Battle at Test Town in 1402');
  assert.equal(rec.x?.desc_by, 'pattern');
});

test('a pattern uses only the years and place of the record', () => {
  const rec: Rec = {
    id: 'event/test', kind: 'battle', label: 'A battle', src: [], prov: { by: 'ingest/wikidata', v: 1 },
    start: { y: 1402, p: 'circa' }, rel: [['occurred_at', 'place/test']],
  };
  assert.equal(describe(rec, ruleReader(), () => 'Test Town', 'battle', false), 'Battle at Test Town in about 1402');
  assert.equal(describe(rec, ruleReader(), () => undefined, 'battle', false), undefined);
});

test('the Wikidata step requires a manifest line for every list and a repeat plan agrees', (t) => {
  const m = new TestMuseum(t, { places: true });
  m.steps({ name: 'places', run: 'places', stage: 'places' }, { name: 'wikidata', run: 'wikidata', stage: 'wikidata' });
  const manifest = 'harvest_manifest-test.jsonl';
  const linesBefore = readFileSync(join(m.raw, 'manifests', manifest), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  m.harvest(manifest, ...linesBefore.filter((line) => !LISTS.includes(line.local_path)));
  const first = m.ingest(['--plan', '--plan-out', join(m.dir, 'first')]);
  assert.notEqual(first.code, 0);
  assert.match(first.text, /manifest line for the index/);
  const entries = [{ id: 'Q90009999' }, { id: 'Q90000106' }, { id: 'Q90000107' }];
  const lines = LISTS.map((path) => m.file(path, JSON.stringify(entries) + '\n', {
    source: 'ground-work-index', source_id: path, source_url: 'https://data.example/index',
    license: 'CC0 1.0', license_class: 'cc0', kind: 'index',
  }));
  m.harvest('harvest_manifest-index.jsonl', ...lines);
  const plan = (name: string) => m.ingest(['--plan', '--plan-out', join(m.dir, name)]);
  // The synthetic chronicler names this place of birth. A custom mark tests the source path without a name match.
  const marks = m.json<{ wikidata: object[] }>('schema/no-depiction.json');
  marks.wikidata.push({ p: 'P19', v: 'Q90000102', label: 'Fixture place' });
  m.write('schema/no-depiction.json', marks);
  const a = plan('one');
  assert.equal(a.code, 0, a.text);
  const b = plan('two');
  assert.equal(b.code, 0, b.text);
  assert.equal(m.read('../one/reports/wikidata.md'), m.read('../two/reports/wikidata.md'));
  const report = m.read('../one/reports/wikidata.md');
  assert.doesNotMatch(report, /Q90009999|left out by the living-person rule|people-top-1500|rulers-by-state|events-top-800/);
  assert.match(report, /## List entries without a record\s+- 6\b/);
  const records = m.read('../one/records/person.jsonl');
  assert.match(records, /person\/test-chronicler/);
  const chronicler = records.trim().split('\n').map((line) => JSON.parse(line)).find((r) => r.id === 'person/test-chronicler');
  assert.ok(chronicler.flags.includes('no-depiction'));
  assert.match(records, /person\/test-archivist/);
  assert.equal(m.read('../two/records/person.jsonl'), records);
  // A synthetic fixture entry is now excluded by a setting, while the other still matches.
  m.write('ingest/wikidata.json', { ...settings, leave_out: [['Q90000107', 'Test Archivist', 'Fixture exclusion']] });
  const excluded = plan('excluded');
  assert.equal(excluded.code, 0, excluded.text);
  const summary = m.read('../excluded/reports/wikidata.md');
  assert.doesNotMatch(summary, /Q90000107|Test Archivist|Fixture exclusion|type left out on purpose/);
  assert.match(summary, /## List entries without a record\s+- 12\b/);
  for (const list of ['states-and-dynasties', 'buildings-and-sites-top-800', 'works-top-500']) {
    assert.ok(summary.includes(`## index/must-not-miss/${list}.json\n\n- 1 of 3 have a record`));
  }
});

test('the second article language is chosen by the museum', () => {
  const a = { ...person('Q90000001', 45), sl: { ar: 'Test' } };
  const b = { ...person('Q90000002', 45), sl: { tr: 'Test' } };
  const c = person('Q90000003', 45);
  const rows = [a, b, c];
  assert.deepEqual(selection(rows).selected.map(({ entity }) => entity.q), [a.q, c.q]);
  const turkey = selection(rows, { person_needs: ['enwiki', 'trwiki', 'office'] });
  assert.deepEqual(turkey.selected.map(({ entity }) => entity.q), [b.q, c.q]);
});

test('the state list excludes named items, reserves addresses and reports undecided states', () => {
  const entities = ['Q90000001', 'Q90000002', 'Q90000003'].map((q) => ({
    ...person(q, 40), en: 'Test Kingdom', c: { P31: ['Q3024240'] },
  }));
  const states = {
    about: '', line: [['state/first-kingdom', 'Q90000001', 'Test Kingdom']],
    dynasties: [], eras: [], others: [], out: [['Q90000002', 'Test Kingdom', 'Another country']],
  };
  const result = select(entities, {
    states, settings: readSettings(JSON.stringify(settings)), rules: keepRules(new Map(), entities),
    heldTypes: new Set(), existing: new Map(),
  });
  assert.equal(result.omitted.get('Q90000002'), 'excluded by schema/states.json');
  assert.deepEqual(result.unlistedStates, ['Q90000003 "Test Kingdom"']);
  const ids = addresses(result.selected, (cls, slugs) => cls + '/' + slugs[0]);
  assert.equal(ids.get('Q90000001'), 'state/first-kingdom');
  assert.throws(() => addresses(result.selected, () => 'state/wrong'), /registered address/);
});
