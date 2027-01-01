// The importer of places (contracts/places.md), on made-up items of Testland. The rules are asked in this process; the stops, the plan and the
// second run with whole imports in a copy of the test museum.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { zipOf as zip } from './lib/zip-made.ts';
import { namesIn, languageFaults, type BlockReader } from '../tools/ingest/lib/names-in.ts';
import { currentUnits, settingFaults, type PleiadesPlace, type PlacesInput } from '../tools/ingest/lib/places-build.ts';
import { pointsByCode, tablesIn } from '../tools/ingest/lib/tables.ts';
import { readPleiades, readThurayya } from '../tools/ingest/places.ts';
import { areaByItem } from '../tools/lib/units.ts';
import { compactItem } from '../tools/ingest/wikidata-compact.ts';
import { ENGINE, TestMuseum } from './lib/ingest-museum.ts';
import { build, item, LAND, LANGUAGES, OTHER, packed, PART, place, rowsOf, SETTINGS, T, type Made } from './lib/places.ts';

const DISTRICT = 'Q90000910', PROVINCE = 'Q90000911', SUBDISTRICT = 'Q90000912', GOVERNORATE = 'Q90000913';
const q = (n: number): string => `Q${90000000 + n}`;
const town = (n: number, label: string, more: Made = {}) => place(n, T.town, label, more);
const village = (n: number, label: string, more: Made = {}) => place(n, T.village, label, more);
const person = (n: number, c: Made['c']) => item(q(n), { l: { en: `Test Person ${n}` }, c: { P31: [T.human], ...c } });
const YEAR = (y: number) => ({ t: `${y < 0 ? '-' : '+'}${String(Math.abs(y)).padStart(4, '0')}-00-00` });

// ---- Names ------------------------------------------------------------------------------------------------------------------------------

test('a label under "mul" alone is the label; an item without a label is no record, and is counted', () => {
  const b = build([item(q(1), { l: { mul: 'Test Port' }, c: { P31: [T.town], P17: [LAND] } }), item(q(2), { c: { P31: [T.town], P17: [LAND] } })]);
  assert.equal(b.of(1)!.rec.label, 'Test Port');
  assert.equal(b.of(2), undefined);
  assert.match(rowsOf(b, /left out, by kind/), /town: no name in Latin letters: 1/);
});

test('without an English label the title of the article is taken without its brackets, then a label in another language, which is listed', () => {
  const b = build([item(q(1), { en: 'Test Port (town)', c: { P31: [T.town], P17: [LAND] } }), item(q(2), { l: { fr: 'Port Essai' }, c: { P31: [T.town], P17: [LAND] } })]);
  assert.deepEqual([b.of(1)!.rec.label, b.of(2)!.rec.label], ['Test Port', 'Port Essai']);
  assert.match(rowsOf(b, /^Labels from another/), /"Port Essai" \(fr\)/);
});

test('names: labels, official, old and native names, and a dead language', () => {
  const b = build([town(1, 'Test Port', { l: { ar: 'اختبار', fr: 'Port Essai', grc: 'Τεστ', he: 'Test' }, c: { P1448: [{ mt: 'Port Essai', l: 'fr' }, [{ mt: 'Vieux Port', l: 'fr' }, { q: { P582: YEAR(1900) } }]], P1705: [{ mt: 'اختبار', l: 'ar' }] } })]);
  assert.deepEqual(b.of(1)!.rec.names, [{ t: 'Port Essai', lang: 'fr', type: 'official', s: 0 }, { t: 'Vieux Port', lang: 'fr', type: 'old', s: 0 }, { t: 'اختبار', lang: 'ar', type: 'native', s: 0 }, { t: 'Τεστ', lang: 'grc', type: 'ancient', s: 0 }]);
});

test('an alias is kept when it is like a label; a sentence, a stroke, a number and a strange name are listed', () => {
  const b = build([town(1, 'Test Port', { l: { ar: 'سمراء' }, al: { en: ['Test Porte', 'Mint of Test Port', 'Quay'], fr: ['Port aussi connu comme Test Port.'], ar: ['السمراء', 'سمراء|', 'كتاب'] } })]);
  assert.deepEqual(b.of(1)!.rec.names!.filter((n) => n.type === 'variant').map((n) => n.t), ['Test Porte', 'السمراء']);
  const rows = rowsOf(b, /^Aliases/);
  for (const t of ['Mint of Test Port', 'Quay', 'aussi connu', 'سمراء|', 'كتاب']) assert.ok(rows.includes(t), t);
});

test('an alias in a language that is not kept, and a kept language in letters of another script, are no names', () => {
  const b = build([town(1, 'Test Port', { l: { zz: 'Test Porto', ar: 'Test Port Arabic' }, al: { zz: ['Test Porta'], he: ['Test Porti'] } })]);
  assert.equal(b.of(1)!.rec.names, undefined);
  assert.ok(!JSON.stringify([...b.report]).includes('Test Port'), 'and nobody is asked to read them');
});

test('at most eight aliases are kept', () => {
  const b = build([town(1, 'Tamara', { al: { en: ['Tamare', 'Tamari', 'Tamaro', 'Tamaru', 'Temara', 'Tomara', 'Tumara', 'Timara', 'Tamera', 'Tamora'] } })]);
  assert.equal(b.of(1)!.rec.names!.length, 8);
  assert.match(rowsOf(b, /^Aliases/), /is one more than 8/);
});

test('the settings name the script of every language, and every language of the museum', () => {
  assert.deepEqual(languageFaults(LANGUAGES, ['en', 'ar']), []);
  assert.match(languageFaults({ en: ['Latn'], xx: ['Nope'] }, ['en', 'ar']).join('\n'), /Nope[\s\S]*lacks ar/);
  assert.deepEqual(settingFaults(SETTINGS), []);
  assert.match(settingFaults({ ...SETTINGS, floor: 'B' as 'A', keep: [['x', 'y', 'z']] }).join('\n'), /"floor"[\s\S]*"keep"/);
});

// ---- The hard block: the entry is made up -----------------------------------------------------------------------------------------------

/** Entry 7 of a made-up list: the word "Forbiddenword". */
const reader: BlockReader = (text) => (/forbiddenword/i.test(text) ? [7] : []);

test('a caught alias of a place is left out alone; the record stays, and the case goes to a person by number', () => {
  const b = build([town(1, 'Test Port', { al: { en: ['Test Porte', 'Forbiddenword'] } })], { reader });
  assert.deepEqual(b.of(1)!.rec.names!.map((n) => n.t), ['Test Porte']);
  assert.deepEqual(b.of(1)!.caught, [7]);
  assert.ok(!/forbiddenword/i.test(JSON.stringify([b.places, [...b.report]])));
});

test('a caught English label gives way to the next one; without a next one the item is held back', () => {
  const b = build([town(1, 'Forbiddenword', { en: 'Test Port' }), town(2, 'Forbiddenword Two')], { reader });
  assert.deepEqual([b.of(1)!.rec.label, b.of(1)!.rec.id, b.of(1)!.caught], ['Test Port', 'place/test-port', [7]]);
  assert.equal(b.of(2), undefined);
  assert.deepEqual(b.held, [{ item: q(2), caught: [7] }]);
  assert.ok(!/forbiddenword/i.test(JSON.stringify([b.places, [...b.report]])));
});

test('a caught name in a language that is not kept decides nothing; a picture or a category with one is left out', () => {
  const b = build([town(1, 'Test Port', { al: { zz: ['Forbiddenword'] }, c: { P18: ['Forbiddenword.jpg'], P373: ['Test Port'] } })], { reader });
  assert.deepEqual(b.of(1)!.rec.x, { commonscat: 'Test Port' });
});

test('names-in: a place and what ended before 1900 stay, everything else is held', () => {
  const ask = (cls: string, last?: number) => namesIn({ labels: { en: 'Test' }, aliases: { en: ['Forbiddenword'] }, languages: LANGUAGES, cls, reader, ...(last === undefined ? {} : { last }) });
  assert.deepEqual([ask('place').hold, ask('event', 1086).hold, ask('event', 1950).hold, ask('person').hold], [false, false, true, true]);
  assert.deepEqual(ask('event', 1086).aliases, []);
});

// ---- Position ---------------------------------------------------------------------------------------------------------------------------

test('a point of the whole comes before one of a part, whole degrees are none, and one in the land comes before one outside', () => {
  const b = build([town(1, 'A Town', { c: { P625: [[[1.5, 1.5], { q: { P518: 'Q90000050' } }], [2.5, 2.5]] } }), town(2, 'B Town', { c: { P625: [[3, 4], [3.25, 4.25]] } }), town(3, 'C Town', { c: { P625: [[50.5, 50.5], [4.5, 4.5]] } }), town(4, 'D Town', { c: { P625: [[3, 4]] } })], { frame: [0, 0, 10, 10] });
  assert.deepEqual([1, 2, 3, 4].map((n) => b.of(n)!.rec.geo), [[2.5, 2.5], [3.25, 4.25], [4.5, 4.5], undefined]);
  assert.equal(b.counts.withoutPosition, 1);
});

test('exact for a town, a middle point for a unit, a river and a range, rough where Wikidata says so', () => {
  const c = { P625: [[1.5, 1.5]] as [number, number][] };
  const b = build([town(1, 'A Town', { c }), place(2, PROVINCE, 'B Land', { c }), place(3, T.river, 'C River', { c, wikis: 6, en: 'C River' }), place(4, T.range, 'D Range', { c, wikis: 6, en: 'D Range' }), town(5, 'E Town', { c: { P625: [[[1.5, 1.5], { precision: 0.1 }]] } })]);
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => b.of(n)!.rec.geop), ['exact', 'centroid', 'centroid', 'centroid', 'approx']);
  assert.deepEqual(b.of(5)!.rec.flags, ['rough-position']);
});

test('with an outline a point far outside is left out and listed; without one the report says that the test did not run', () => {
  const items = [town(1, 'A Town', { c: { P625: [[20.5, 20.5]] } })];
  const b = build(items, { outline: { inside: (lat) => lat < 10, away: () => 80 } });
  assert.equal(b.of(1)!.rec.geo, undefined);
  assert.match(rowsOf(b, /outline/), /left out: 1[\s\S]*Q90000001/);
  assert.match(rowsOf(build(items), /outline/), /did not run/);
});

// ---- The floor --------------------------------------------------------------------------------------------------------------------------

test('each letter of the floor lets a place through, and a village that has none of them stays out', () => {
  const b = build([
    place(1, DISTRICT, 'A District'), town(2, 'B Town'), village(3, 'C Village', { c: { P1584: ['123'] } }), village(4, 'D Village'), village(5, 'E Village'), place(6, T.river, 'F River', { en: 'F River', wikis: 4 }),
    village(7, 'G Village', { c: { P625: [[1.5, 1.5]] } }), place(8, T.river, 'H River', { en: 'H River', wikis: 2 }), place(9, T.river, 'I River', { wikis: 9 }), person(20, { P19: [q(5)] }),
  ], { mustNotMiss: [q(4), q(20), q(30)] });
  assert.deepEqual(b.counts.rules, { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1 });
  assert.deepEqual([7, 8, 9].map((n) => b.of(n)), [undefined, undefined, undefined]);
  assert.match(rowsOf(b, /left out, by kind/), /river: below the floor: 2\nvillage: below the floor: 1/);
  assert.match(rowsOf(b, /^Must not miss/), /2 of 3[\s\S]*is a person[\s\S]*is not in the harvest/);
});

test('floor C lets a settlement with a position through as well', () => {
  const items = [village(1, 'A Village', { c: { P625: [[1.5, 1.5]] } }), village(2, 'B Village')];
  assert.deepEqual([build(items).places.length, build(items, { settings: { floor: 'C' } }).places.length], [0, 1]);
});

test('a place abroad comes in only when a record names it, with its country as a fact and without an area', () => {
  const abroad = (n: number, label: string, ...of: string[]) => item(q(n), { l: { en: label }, c: { P31: [T.town], P17: of, P131: [q(50)] } });
  const b = build([abroad(1, 'Far Town', OTHER), abroad(2, 'Other Town', OTHER), abroad(3, 'Torn Town', OTHER, 'Q90000902'), item(OTHER, { l: { en: 'Otherland' } }), person(20, { P19: [q(1)], P20: [q(3)] })], { table: new Map([[q(50), 'area/test-north']]) });
  assert.deepEqual([b.of(1)!.rec.facts, b.of(1)!.rec.rel, b.of(2), b.counts.inside, b.counts.abroad], [[{ k: 'country', v: 'Otherland', s: 0 }], undefined, undefined, 0, 2]);
  assert.equal(b.of(3)!.rec.facts, undefined, 'the importer takes no side');
  assert.match(rowsOf(b, /^Places abroad without/), /Q90000003 "Torn Town": its item names 2 countries/);
});

test('a type that is held gives no record, and the report has its number and the count alone', () => {
  const b = build([item(q(1), { l: { en: 'Held Town' }, c: { P31: [T.town, 'Q90000950'], P17: [LAND] } })], { settings: { hold_types: [['Q90000950', 'waits for a page']] } });
  assert.equal(b.places.length, 0);
  assert.equal(rowsOf(b, /^Held types/), 'Q90000950: 1');
  assert.ok(!JSON.stringify([...b.report]).includes('Held Town'));
});

test('hold_points keeps the place and its sources but withholds a disputed point', () => {
  const items = [town(1, 'A Town', { c: { P625: [[1.5, 2.5]] } })];
  const settings = { hold_points: [[q(1), 'the point is shared']] as [string, string][] };
  const result = build(items, { settings });
  const rec = result.of(1)!.rec;
  assert.equal(rec.geo, undefined);
  assert.equal(rec.geop, undefined);
  assert.equal(rec.src[0]!.loc, q(1));
  assert.equal(result.counts.withoutPosition, 1);
  assert.match(rowsOf(result, /^Points withheld/), /the point is shared/);
  assert.throws(() => build([town(1, 'A Town')], { settings }), /has no point/);
});

test('polity_items reserves only the Wikidata identifier and retains the place and its sources', () => {
  const items = [town(1, 'A Town', { c: { P625: [[1.5, 2.5]], P1566: ['123'] } }), town(2, 'B Town')];
  const settings = { polity_items: [[q(1), 'A Town', 'the kingdom shares its name']] as [string, string, string][] };
  const before = build(items).of(1)!.rec;
  const result = build(items, { settings });
  const rec = result.of(1)!.rec;
  assert.equal(rec.id, before.id);
  assert.deepEqual(rec.geo, before.geo);
  assert.deepEqual(rec.src, before.src);
  assert.deepEqual(rec.ext, { geonames: '123' });
  assert.equal(result.of(2)!.rec.ext?.wikidata, q(2));
  assert.equal(build(items, { settings: { polity_items: [[q(2), 'B Town', 'the kingdom shares its name']] } }).of(2)!.rec.ext, undefined);
  assert.match(rowsOf(result, /Identifiers reserved/), /the kingdom shares its name/);
  assert.throws(() => build(items, { settings: { polity_items: [[q(1), 'Wrong name', 'a test']] } }), /has not the label/);
  assert.match(settingFaults({ ...SETTINGS, polity_items: [settings.polity_items[0]!, settings.polity_items[0]!] }).join('\n'), /twice/);
});

test('keep, leave_out and contested name an item with its label; another label stops the run', () => {
  const items = [village(1, 'A Village'), town(2, 'B Town'), town(3, 'C Town')];
  const b = build(items, { settings: { keep: [[q(1), 'A Village', 'a test']], leave_out: [[q(2), 'B Town', 'a test']], contested: [[q(3), 'C Town', 'a test']] } });
  assert.deepEqual([b.of(1)?.rec.kind, b.of(2), b.of(3)!.rec.flags], ['village', undefined, ['contested']]);
  assert.throws(() => build(items, { settings: { keep: [[q(1), 'Another Village', 'a test']] } }), /Q90000001 has not the label "Another Village"/);
  assert.throws(() => build(items, { settings: { leave_out: [[q(9), 'Nowhere', 'a test']] } }), /Q90000009 "Nowhere" is no item/);
});

test('a count that is far from the expected one stops the run, and so does one above the most', () => {
  const items = [town(1, 'A Town'), town(2, 'B Town')];
  assert.throws(() => build(items, { settings: { expect: { records: 10, within: 0.15 } } }), /2 places in the country pass the floor \(b 2\)/);
  assert.equal(build(items, { settings: { expect: { records: 2, within: 0.15 } } }).places.length, 2);
  assert.throws(() => build(items, { settings: { max_records: 1 } }), /"max_records"/);
});

// ---- Where a place lies -----------------------------------------------------------------------------------------------------------------

test('a statement with an end is history, one that begins after the harvest is not yet, and of the rest the preferred one counts', () => {
  const of = (...said: NonNullable<Made['c']>[string]) => currentUnits(compactItem(town(1, 'A', { c: { P131: said } }), PART, LANGUAGES), '2026-12-26');
  assert.deepEqual(of([q(2), { q: { P582: YEAR(1923) } }], [q(3), { q: { P580: YEAR(1923) } }], [q(4), { q: { P580: YEAR(2027) } }]), [q(3)]);
  assert.deepEqual(of(q(2), [q(3), { rank: 'preferred' }]), [q(3)]);
  assert.deepEqual(of(q(2), [q(3), { rank: 'preferred', q: { P582: 'unknown' } }]), [q(2)]);
});

test('located_in leads to the nearest unit with a record, over one that has none, and at most five steps', () => {
  const chain = [10, 11, 12, 13, 14].map((n) => item(q(n), { l: { en: `Step ${n}` }, c: { P131: [q(n + 1)] } }));
  const b = build([town(1, 'A Town', { c: { P131: [q(2)] } }), item(q(2), { l: { en: 'No Record' }, c: { P131: [q(3)] } }), place(3, PROVINCE, 'B Province'), town(4, 'C Town', { c: { P131: [q(10)] } }), ...chain, place(15, PROVINCE, 'Far Province')]);
  assert.deepEqual(b.of(1)!.rec.rel, [['located_in', 'place/b-province', { s: 0 }]]);
  assert.equal(b.of(4)!.rec.rel, undefined);
});

test('part_of leads only to a place that has a record', () => {
  const b = build([town(1, 'A Town', { c: { P361: [q(2), q(3)], P706: [q(1)] } }), place(2, PROVINCE, 'B Province'), village(3, 'C Village')]);
  assert.deepEqual(b.of(1)!.rec.rel, [['part_of', 'place/b-province', { s: 0 }]]);
  assert.match(rowsOf(b, /^What is missing/), /without a record: 1/);
});

const NORTH = 'area/test-north', SOUTH = 'area/test-south';
const AREAS = [{ id: NORTH, label: 'Test North' }, { id: SOUTH, label: 'Test South' }];
const areaOf = (b: ReturnType<typeof build>, n: number): string | undefined => b.of(n)!.rec.rel?.find((r) => r[0] === 'in_area')?.[1];

test('in_area: a chain of three steps, an ended statement beside a present one, two ways to one area, a circle, only ended statements', () => {
  const to = (...said: NonNullable<Made['c']>[string]): Made => ({ c: { P131: said } });
  const b = build([
    town(1, 'A', to(q(10))), item(q(10), to(q(11))), item(q(11), to(q(12))),
    town(2, 'B', to([q(20), { q: { P582: YEAR(1923) } }], q(12))), town(3, 'C', to(q(10), q(11))), town(4, 'D', to(q(40))), item(q(40), to(q(4))),
    town(5, 'E', to([q(12), { q: { P582: YEAR(1923) } }])), town(6, 'F', to(q(12), q(20))),
  ], { areas: AREAS, table: new Map([[q(12), NORTH], [q(20), SOUTH]]) });
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => areaOf(b, n)), [NORTH, NORTH, NORTH, undefined, undefined, undefined]);
  assert.match(rowsOf(b, /lead to two areas/), /Q90000006 "F": area\/test-north, area\/test-south/);
  assert.deepEqual([b.counts.withArea, b.counts.withoutArea, b.counts.twoAreas], [3, 3, 1]);
  const missing = rowsOf(b, /^Places without an area/);
  assert.match(missing, /place\/d: the chain reaches no unit/);
  assert.match(missing, /place\/e: the chain reaches no unit/);
  assert.match(missing, /place\/f: the chain leads to more than one area/);
});

test('the nearest unit wins: a district of another area than its province', () => {
  const b = build([place(10, PROVINCE, 'P'), place(11, DISTRICT, 'D', { c: { P131: [q(10)] } }), place(12, SUBDISTRICT, 'S', { c: { P131: [q(11)] } }), town(1, 'In Province', { c: { P131: [q(10)] } }), town(2, 'In District', { c: { P131: [q(11)] } }), town(3, 'Two Below', { c: { P131: [q(12)] } })],
    { areas: AREAS, table: new Map([[q(10), NORTH], [q(11), SOUTH]]) });
  assert.deepEqual([1, 2, 3, 10, 11].map((n) => areaOf(b, n)), [NORTH, SOUTH, SOUTH, NORTH, SOUTH]);
});

test('the units of an area: a Q number, a key that leads to its item, and both in one list', () => {
  const units = [{ unit: 'tn', kind: 'province', name: 'North', item: q(10) }, { unit: 'tx', kind: 'province', name: 'X' }, { unit: 'tw', kind: 'province', name: 'W1', item: q(12) }, { unit: 'tw', kind: 'province', name: 'W2', item: q(13) }];
  const of = (...lists: string[][]) => areaByItem(lists.map((units, i) => ({ id: AREAS[i]!.id, units })), { units });
  assert.deepEqual([...of(['tn', q(11)])], [[q(10), NORTH], [q(11), NORTH]]);
  assert.throws(() => of(['none']), /the unit none of area\/test-north has no row/);
  assert.throws(() => of(['tx']), /the unit tx of area\/test-north has no "item"/);
  assert.throws(() => of(['tw']), /the unit tw of area\/test-north has 2 rows/);
  assert.throws(() => of(['tn'], [q(10)]), /Q90000010 of area\/test-south stands in area\/test-north/);
  assert.match(rowsOf(build([town(1, 'A')]), /^Areas/), /names no unit/);
});

test('a row of rels says the area of a place against the chain; one that says the same is listed; a wrong row stops', () => {
  const row = { wikidata: q(1), label: 'A Town', pred: 'in_area', target: SOUTH, targetLabel: 'Test South', alone: true, src: { id: 'source/test-book', loc: 'p. 5' }, says: 'Made-up words.' };
  const items = [town(1, 'A Town', { c: { P131: [q(10)] } })];
  const go = (...rels: NonNullable<PlacesInput['rels']>) => build(items, { areas: AREAS, table: new Map([[q(10), NORTH]]), rels });
  const b = go(row);
  assert.deepEqual([b.of(1)!.rec.rel, b.of(1)!.rec.src[1]], [[['in_area', SOUTH, { s: 1 }]], { id: 'source/test-book', loc: 'p. 5' }]);
  assert.match(rowsOf(b, /say their own area/), /the chain gives area\/test-north$/);
  assert.match(rowsOf(go({ ...row, target: NORTH, targetLabel: 'Test North' }), /say their own area/), /no longer needed/);
  const { alone: _, ...without } = row;
  assert.throws(() => go(without), /has no "alone"/);
  assert.throws(() => go({ ...row, label: 'Another' }), /has the label "A Town"/);
  assert.throws(() => go({ ...row, target: 'area/none' }), /no such area/);
  assert.throws(() => go({ ...row, wikidata: q(9) }), /is no place/);
  assert.throws(() => go(row, row), /two rows/);
});

// ---- Facts and dates --------------------------------------------------------------------------------------------------------------------

test('the newest population with a year, the height with a source, and the identifiers of the picture', () => {
  const b = build([town(1, 'A Town', { wikis: 12, den: 'A town of somebody', c: { P1082: [[100, { q: { P585: YEAR(2000) } }], [200, { q: { P585: YEAR(2010) } }], 300], P2044: [[5, { unit: 'Q11573' }], [7, { unit: 'Q11573', refs: ['P248'] }]], P1566: ['55'], P18: ['Same.jpg'], P373: ['A Town'] } }),
    town(2, 'B Town', { wikis: 41, c: { P1082: [300], P2044: [9], P18: ['Same.jpg'] } })]);
  const a = b.of(1)!;
  assert.deepEqual(a.rec.facts, [{ k: 'population', v: 200, at: '2010', s: 0 }, { k: 'elevation', v: 7, u: 'm', s: 0 }]);
  assert.deepEqual([a.rec.ext, a.rec.x, a.rec.imp, a.rec.desc, a.raw], [{ wikidata: q(1), geonames: '55' }, { sourced_elevation: true, p18: 'Same.jpg', commonscat: 'A Town' }, 2, undefined, ['A town of somebody']]);
  assert.deepEqual([b.of(2)!.rec.facts, b.of(2)!.rec.x, b.of(2)!.rec.imp, b.places.length], [undefined, { p18: 'Same.jpg' }, 1, 2]);
});

test('a founding year before the first dated one is listed, but for a unit; P576 ends a former settlement and no city', () => {
  const early = { P571: [YEAR(-700)] }, b = build([town(1, 'A Town', { c: { ...early, P576: [YEAR(1929)] } }), place(2, PROVINCE, 'B Province', { c: { P571: [YEAR(1956)] } }), place(3, 'Q22674925', 'C Ruin', { c: { P576: [YEAR(1929)] } }), town(4, 'D Town', { c: { P571: [YEAR(1200)] } })]);
  assert.deepEqual([b.of(1)!.rec.start, b.of(1)!.rec.end], [undefined, undefined]);
  assert.deepEqual([b.of(2)!.rec.start, b.of(3)!.rec.end?.y, b.of(4)!.rec.start?.y], [{ y: 1956, p: 'year', s: 0 }, 1929, 1200]);
  assert.match(rowsOf(b, /^Dates/), /Q90000001 "A Town": founded in -700/);
});

test('the best known place gets the short address, the others the kind, the unit or the number', () => {
  const b = build([town(1, 'Same', { c: { P131: [q(9)] } }), town(2, 'Same', { wikis: 41 }), town(3, 'Same', { wikis: 5 }), town(4, 'Same'), place(9, PROVINCE, 'Wide Land')]);
  assert.deepEqual([2, 3, 1, 4].map((n) => b.of(n)!.rec.id), ['place/same', 'place/same-town', 'place/same-wide-land', 'place/same-q90000004']);
});

// ---- Joins ------------------------------------------------------------------------------------------------------------------------------

const ancient = (id: string, title: string, geo: [number, number], more: Partial<PleiadesPlace> = {}): PleiadesPlace => ({ id, title, types: ['settlement'], precision: 'precise', geo, periods: 'test-age', ...more });
const pleiades = (places: PleiadesPlace[], attested: Record<string, { t: string; lang: string }[]> = {}) => ({ places: new Map(places.map((p) => [p.id, p])), names: new Map(Object.entries(attested).map(([id, a]) => [id, { attested: a, latin: [] }])), lines: ['pleiades/places.gz'] });

test('Pleiades joins by its number within 25 km: names, an alias, the point that is missing; else it is refused and listed', () => {
  const p = (id: string, geo?: [number, number]): Made => ({ c: { P1584: [id], ...(geo ? { P625: [geo] } : {}) } });
  const b = build([town(1, 'A Town', { ...p('11', [1.5, 1.5]), al: { en: ['Oldname'] } }), town(2, 'B Town', p('12', [2.5, 2.5])), town(3, 'C Town', p('13')), town(4, 'D Town', p('14')), town(5, 'E Town', p('14')), town(6, 'F Town', p('99'))], {
    pleiades: pleiades([ancient('11', 'Oldname/Other', [1.51, 1.51]), ancient('12', 'B', [2.9, 2.5]), ancient('13', 'C', [3.5, 3.5], { precision: 'rough' }), ancient('14', 'D', [4.5, 4.5])], { 11: [{ t: 'Τεστ', lang: 'grc' }, { t: 'Test', lang: 'la' }] }) });
  const a = b.of(1)!.rec;
  assert.deepEqual([a.ext, a.names, a.src[1]!.id, a.x], [{ wikidata: q(1), pleiades: '11' }, [{ t: 'Oldname', lang: 'en', type: 'variant', s: 0 }, { t: 'Τεστ', lang: 'grc', type: 'ancient', s: 1 }], 'source/pleiades', { s: { geo: 0, ext: 0 } }]);
  assert.deepEqual([b.of(3)!.rec.geo, b.of(3)!.rec.geop, b.of(3)!.rec.flags, b.of(3)!.rec.x], [[3.5, 3.5], 'approx', ['rough-position'], { s: { geo: 1, ext: 0 } }]);
  for (const n of [2, 4, 5, 6]) assert.equal(b.of(n)!.rec.ext!.pleiades, undefined);
  const rows = rowsOf(b, /^Joins that were refused/);
  assert.match(rows, /Pleiades 12 and Q90000002 "B Town": the points lie 44 km apart/);
  assert.match(rows, /Pleiades 14 and Q90000004 "D Town": 2 items name it/);
  assert.match(rows, /Pleiades 99 .*no such place/);
});

test('a place that Pleiades alone has needs the outline; one with the name of a place within 3 km is listed and not written', () => {
  const given = { pleiades: pleiades([ancient('21', 'Alone', [5.5, 5.5]), ancient('22', 'A Town', [1.51, 1.51]), ancient('23', 'Untitled', [5.6, 5.5]), ancient('24', '[Guess]', [5.7, 5.5]), ancient('25', 'Bridge', [5.8, 5.5], { types: ['bridge'] }), ancient('26', 'Outside', [50.5, 5.5]), ancient('27', 'Unplaced', [5.9, 5.5], { precision: 'unlocated' })]) };
  const items = [town(1, 'A Town', { c: { P625: [[1.5, 1.5]] } })];
  assert.equal(build(items, given).counts.pleiadesOnly, 0);
  const b = build(items, { ...given, outline: { inside: (lat) => lat < 10, away: () => 0 } });
  assert.deepEqual(b.places.map((p) => p.rec.id), ['place/a-town', 'place/alone']);
  assert.equal(b.of('21')!.rec.kind, 'ancient-place');
  assert.match(rowsOf(b, /within 3 km/), /Pleiades 22 "A Town" and `place\/a-town`/);
});

test('a selected site prevents a second Pleiades place only within the same-name distance', () => {
  const b = build([], {
    outline: { inside: () => true, away: () => 0 },
    selected: [{ id: 'place/harbour', label: 'Harbour', geo: [1.5, 1.5] }],
    pleiades: pleiades([ancient('21', 'Harbour', [1.51, 1.51]), ancient('22', 'Harbour', [5.5, 5.5])]),
  });
  assert.equal(b.counts.pleiadesOnly, 1);
  assert.equal(b.of('22')!.rec.kind, 'ancient-place');
  assert.match(rowsOf(b, /within 3 km/), /Pleiades 21 "Harbour" and `place\/harbour`/);
});

test('al-Thurayya joins by the Arabic name and the point together, one to one', () => {
  const at = (n: number, label: string, ar: string, geo: [number, number]) => town(n, label, { l: { ar }, c: { P625: [geo] } });
  const b = build([at(1, 'A', 'ألفا', [1.5, 1.5]), at(2, 'B', 'بيتا', [2.5, 2.5]), at(3, 'C', 'جاما', [3.5, 3.5]), at(4, 'D', 'جاما', [3.52, 3.5])], { thurayya: { path: 'thurayya.tar.gz', places: [
    { id: 'ALFA', ar: 'الفا', latin: 'Alfa', geo: [1.51, 1.5] }, { id: 'BETA', ar: 'بيتا', latin: 'Beta', geo: [3.0, 2.5] }, { id: 'GAMMA', ar: 'جاما', latin: 'Gama', geo: [3.51, 3.5] }] } });
  assert.deepEqual([1, 2, 3, 4].map((n) => b.of(n)!.rec.ext!.thurayya), ['ALFA', undefined, undefined, undefined]);
  assert.deepEqual([b.of(1)!.rec.x, b.of(1)!.lines], [{ s: { geo: 0, ext: { wikidata: 0, thurayya: 1 } } }, [[PART], ['thurayya.tar.gz']]]);
  assert.match(rowsOf(b, /^Joins that were refused/), /al-Thurayya GAMMA .*2 places answer/);
});

test('a list of units joins by the Arabic name, the level and the parent together', () => {
  const unit = (id: string, level: number, ar: string, parent: string | null) => ({ id, level, ar, en: id, parent, file: `level-${level}.json` });
  const under = (n: number, type: string, ar: string, parent?: number) => place(n, type, `U${n}`, { l: { ar }, c: parent ? { P131: [q(parent)] } : {} });
  const b = build([under(1, GOVERNORATE, 'محافظة ألفا'), under(2, GOVERNORATE, 'بيتا'), under(3, DISTRICT, 'قضاء جاما', 1), under(4, DISTRICT, 'قضاء جاما', 2), under(5, SUBDISTRICT, 'ألفا', 4)], { settings: { units: 'iraq-admin-divisions' }, units: [
    unit('X1', 1, 'الفا', null), unit('X2', 1, 'بيتا', null), unit('X1D1', 2, 'جاما', 'X1'), unit('X2D1', 2, 'جاما', 'X2'), unit('X1D1S1', 3, 'ألفا', 'X1D1'), unit('X2D1S1', 3, 'ألفا', 'X2D1')] });
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => b.of(n)!.rec.ext!['iq-admin']), ['X1', 'X2', 'X1D1', 'X2D1', 'X2D1S1']);
  assert.match(rowsOf(b, /^Units of the list/), /X1D1S1/);
});

test('OCHA gives a position for a pair that passes the three tests, as numbers and a link, and never a name', () => {
  const pair = (n: number, more: object = {}) => ({ item: q(n), list: 'ocha-test', code: `C${n}`, match: 'normalised name', candidates: 1, inside: true, ...more });
  const table = [['CODE', 'NAME', 'LATITUDE', 'LONGITUDE'], ...[1, 2, 3, 4].map((n) => [`C${n}`, 'Strangename', `${n}.123456`, '5.5'])];
  const b = build([1, 2, 3, 4, 5, 6].map((n) => town(n, `Town ${n}`, n === 6 ? { c: { P625: [[9.5, 9.5]] } } : {})), {
    pairs: [pair(1), pair(2, { candidates: 2 }), pair(3, { match: 'English consonant skeleton (medium confidence)' }), pair(4, { list: 'hotosm-populated-places' }), pair(5), pair(6)], urlOf: () => 'https://data.example/ocha',
    ocha: new Map([['ocha-test', { path: 'ocha.xlsx', source: 'source/ocha-testland', points: pointsByCode([table], new Set(['C1', 'C2', 'C3', 'C4', 'C6'])) }]]) });
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => b.of(n)!.rec.geo), [[1.12346, 5.5], undefined, undefined, undefined, undefined, [9.5, 9.5]]);
  const r = b.of(1)!.rec;
  assert.deepEqual([r.geop, r.ext!.ocha, r.x, r.src[1]], ['approx', 'C1', { facts_only: ['source/ocha-testland'], s: { geo: 1, ext: { wikidata: 0, ocha: 1 } } }, { id: 'source/ocha-testland', loc: 'C1', url: 'https://data.example/ocha', at: '2026-12-26' }]);
  assert.ok(!JSON.stringify([b.places, [...b.report]]).includes('Strangename'));
  assert.match(rowsOf(b, /^Joins that were refused/), /OCHA C5 .*no such code/);
  assert.match(rowsOf(b, /^Positions from OCHA/), /taken: 1\npairs that do not pass the three tests: 3/);
});

test('the readers of the gazetteers: Pleiades, al-Thurayya, and a list of codes, in which a code with two positions has none', () => {
  const p = readPleiades('id,title,featureTypes,locationPrecision,reprLat,reprLong,timePeriodsKeys,description\n1,"A, ""B""","settlement, port",precise,1.5,2.5,test-age,Words\n2,C,,unlocated,,,,\n', 'pid,nameAttested,nameLanguage,nameTransliterated\n/places/1,Τεστ,grc,"Test, Tost"\n/places/1,,,Tust\n', ['x']);
  assert.deepEqual(p.places.get('1'), { id: '1', title: 'A, "B"', types: ['settlement', 'port'], precision: 'precise', geo: [1.5, 2.5], periods: 'test-age', description: 'Words' });
  assert.deepEqual([p.places.get('2')!.geo, p.names.get('1')], [undefined, { attested: [{ t: 'Τεστ', lang: 'grc' }], latin: ['Test', 'Tost', 'Tust'] }]);
  const at = (o: object) => ({ properties: { cornuData: { cornu_URI: 'X', toponym_arabic: 'ألفا', toponym_translit: 'Alfa', coord_lat: '1.5', coord_lon: '2.5', ...o } } });
  assert.deepEqual(readThurayya(JSON.stringify({ features: [at({}), at({ coord_lat: '' }), at({ toponym_arabic: '' }), {}] })), [{ id: 'X', ar: 'ألفا', latin: 'Alfa', geo: [1.5, 2.5] }]);
  const got = pointsByCode([[['code', 'Lat', 'Long'], ['X', '1.5', '2.5'], ['X', '1.5', '3.5'], ['Y', '', '2'], ['Z', '1.5', '2.5']]], new Set(['X', 'Y', 'Z']));
  assert.deepEqual([...got], [['X', { why: 'the list gives it two positions' }], ['Z', { geo: [1.5, 2.5] }]]);
});

test('a workbook and the table of a shapefile in a zip are read, and a file of another kind stops', () => {
  const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Lat &amp; more</t></is></c></row><row r="2"><c r="A2"><v>1.5</v></c><c r="B2"/></row></sheetData></worksheet>';
  assert.deepEqual(tablesIn('a.xlsx', zip({ 'xl/sharedStrings.xml': '<sst><si><t>Code</t></si></sst>', 'xl/worksheets/sheet1.xml': sheet })), [[['Code', '', 'Lat & more'], ['1.5', '']]]);
  const head = Buffer.alloc(32); head.writeUInt32LE(2, 4); head.writeUInt16LE(65, 8); head.writeUInt16LE(5, 10);
  const field = Buffer.alloc(32); field.write('CODE'); field[16] = 4;
  assert.deepEqual(tablesIn('b.zip', zip({ 'list.dbf': Buffer.concat([head, field, Buffer.from('\r AB  *CD  ')]) })), [[['CODE'], ['AB']]]);
  assert.throws(() => tablesIn('c.txt', Buffer.alloc(0)), /no reader/);
});

// ---- Whole imports, in a copy of the test museum ----------------------------------------------------------------------------------------

const NEXT = ['--on', '2026-12-28'], FIRST = { name: 'first-objects', run: 'selected', stage: 'objects', list: 'first' };
/** Every file below a folder, with its text. */
const below = (dir: string): Record<string, string> => Object.fromEntries((existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }) : []).filter((f) => f.isFile()).map((f) => { const p = join(f.parentPath, f.name); return [p.slice(dir.length + 1), readFileSync(p, 'utf8')] as const; }).sort());

test('a place already in a later selected list keeps its curated record and address', (t) => {
  const m = new TestMuseum(t, { places: true });
  const order = m.json<{ steps: { name: string }[] }>('ingest/order.json');
  m.write('ingest/order.json', { steps: order.steps.filter((s) => s.name !== 'places') });
  m.list((list) => list.records.push({
    id: 'place/test-harbour', kind: 'town', label: 'Test Harbour', imp: 1,
    ext: { wikidata: { id: 'Q90000102', line: PART } },
    src: [{ id: 'source/wikidata', line: PART }],
  }));
  const first = m.ingest();
  assert.equal(first.code, 0, first.text);
  const selected = m.record('place/test-harbour');
  assert.equal(selected?.prov.by, 'ingest/selected-first');
  m.write('ingest/order.json', order);
  const second = m.ingest(NEXT);
  assert.equal(second.code, 0, second.text);
  assert.deepEqual(m.record('place/test-harbour'), selected);
  assert.match(m.read('ingest/reports/places.md'), /Places already in a selected list/);
  const before = m.snapshot();
  assert.equal(m.ingest(NEXT).code, 0);
  assert.deepEqual(m.snapshot(), before);
});

test('an import makes the places, a second one changes nothing, and an item that is gone takes its record with it', (t) => {
  const m = new TestMuseum(t, { places: true });
  const first = m.ingest();
  assert.equal(first.code, 0, first.text);
  assert.deepEqual([m.record('place/test-harbour')!.ext, m.record('place/test-hamlet')], [{ wikidata: 'Q90000102' }, undefined]);
  assert.match(m.read('ingest/reports/places.md'), /village: below the floor: 1/);
  const before = m.snapshot();
  assert.match(m.ingest(NEXT).text, /places: nothing new/);
  assert.deepEqual(m.snapshot(), before);

  // A new item with a more famous name takes no address that was given; the town is gone from the harvest.
  const bytes = packed([item('Q90000101', { l: { en: 'Test District West' }, c: { P31: ['Q90000910'], P17: ['Q0'], P131: ['Q90000100'] } }), item('Q90000104', { l: { en: 'Test District West' }, wikis: 50, c: { P31: [T.town], P17: ['Q0'], P131: ['Q90000101'] } })]);
  writeFileSync(join(m.raw, PART), bytes);
  m.harvest('harvest_manifest-two.jsonl', { ...m.lineOf(PART), sha256: createHash('sha256').update(bytes).digest('hex'), file_size_bytes: bytes.length, timestamp_utc: '2026-12-27T10:00:00Z' });
  const stale = m.ingest(NEXT);
  assert.notEqual(stale.code, 0);
  assert.match(stale.text, /was not made of 1 part file\(s\) of today[\s\S]*wikidata-compact\.ts/);
  m.compact();
  const got = m.ingest(NEXT);
  assert.equal(m.record('place/test-harbour'), undefined, got.text);
  assert.deepEqual([m.record('place/test-district-west')!.ext, m.record('place/test-district-west-town')!.ext], [{ wikidata: 'Q90000101' }, { wikidata: 'Q90000104' }]);
  assert.match(m.read('ingest/reports/withdrawn-2026-12-28.md'), /`place\/test-harbour` is removed/);
});

test('the step stops and writes nothing: a list without a line, no compact file, settings with a fault, a key without an item', (t) => {
  const m = new TestMuseum(t, { places: true });
  const before = m.snapshot();
  const stops = (says: RegExp): void => { const got = m.ingest(['--plan']); assert.notEqual(got.code, 0); assert.match(got.text, says); assert.deepEqual(Object.keys(m.snapshot()).filter((f) => !(f in before)), ['ingest/reports/manifest.md']); };
  const file = join(m.raw, 'manifests', 'harvest_manifest-test.jsonl'), lines = readFileSync(file, 'utf8');
  writeFileSync(file, lines.split('\n').filter((l) => !l.includes('"index/')).join('\n'));
  stops(/index\/must-not-miss\/places-top-1000\.json: no manifest line: asked of the ground work on 26 December 2026/);
  writeFileSync(file, lines);
  const meta = join(m.dir, 'work', 'wd', 'compact.meta.json');
  renameSync(meta, `${meta}.away`);
  stops(/compact\.jsonl is not there/);
  renameSync(`${meta}.away`, meta);
  const settings = m.read('ingest/places.json'), admin = m.read('schema/admin.json');
  m.write('ingest/places.json', settings.replace('"he": [\n   "Hebr"\n  ],', ''));
  stops(/"name_languages" lacks he, a language of museum\.json/);
  m.write('ingest/places.json', settings);
  m.write('schema/admin.json', admin.replace('"item": "Q90000100",', ''));
  stops(/the unit tn of area\/test-north has no "item"/);
});

test('--plan-out writes the records, the reports and the blocked file outside, and nothing into the museum; a second plan writes the same', (t) => {
  const m = new TestMuseum(t, { places: true });
  const out = join(m.dir, 'out'), before = m.snapshot();
  const args = ['--plan', '--plan-out', out, '--blocked-report', m.out];
  const got = m.ingest(args);
  assert.equal(got.code, 0, got.text);
  assert.deepEqual(m.snapshot(), before);
  const first: Record<string, string> = { ...below(out), blocked: readFileSync(m.out, 'utf8') };
  const ids = first['records/place.jsonl']!.trim().split('\n').map((l) => (JSON.parse(l) as { id: string }).id);
  assert.deepEqual(ids, ['place/test-district-west', 'place/test-harbour']);
  assert.ok(first['reports/places.md'] && first['reports/manifest.md'] && first['reports/missing.json']);
  assert.deepEqual((JSON.parse(first.blocked!) as { cases: unknown[] }).cases, []);
  assert.equal(m.ingest(args).code, 0);
  assert.deepEqual({ ...below(out), blocked: readFileSync(m.out, 'utf8') }, first);
  m.ingest(['--on', '2026-12-27']);
  assert.deepEqual(first['records/place.jsonl'], m.read('data/place/places-00.jsonl'), 'an import writes what the plan said');
});

test('--plan-out goes with --plan, and refuses a folder in a repository', (t) => {
  const m = new TestMuseum(t, { places: true });
  assert.match(m.ingest(['--on', '2026-12-27', '--plan-out', join(m.dir, 'out')]).text, /--plan-out goes with a plan/);
  assert.match(m.ingest(['--plan', '--plan-out', join(m.root, 'out')]).text, /stays out of/);
  assert.match(m.ingest(['--plan', '--plan-out', join(ENGINE, 'out')]).text, /stays out of/);
  assert.ok(!m.has('out') && !existsSync(join(ENGINE, 'out')) && !existsSync(join(m.dir, 'out')));
});

test('a caught name goes into the blocked report by the number of its entry; an importer cannot hand over a name', (t) => {
  const m = new TestMuseum(t);
  m.steps(FIRST, m.partial('cases', [], { code: "run.caught('cases', 'Q90000001', [8, 7, 7]); run.caught('cases', 'place/test-town-alpha', [7]); run.caught('cases', 'Q90000002', []); let said = ''; try { run.caught('cases', 'Test Name', [7]); } catch (e) { said = e.message; } if (!/neither/.test(said)) throw new Error('a name was taken');" }));
  const got = m.ingest(['--on', '2026-12-27', '--blocked-report', m.out]);
  assert.equal(got.code, 0, got.text);
  assert.deepEqual((JSON.parse(readFileSync(m.out, 'utf8')) as { cases: unknown[] }).cases, [{ step: 'cases', item: 'Q90000001', entries: [7, 8] }, { step: 'cases', item: 'place/test-town-alpha', entries: [7] }]);
});

test('a line under an IGO licence without a version gives a position and a link; a description that rests on it is refused', (t) => {
  const m = new TestMuseum(t);
  const line = m.file('hdx/list.json', '{"code":"C1"}', { source: 'hdx', source_id: 'test', source_url: 'https://data.example/ocha', license: 'Creative Commons Attribution for Intergovernmental Organisations (CC BY-IGO) (cc-by-igo)', license_class: 'unknown', kind: 'dataset-file' });
  m.harvest('harvest_manifest-two.jsonl', line);
  const rec = (id: string, more: object) => ({ rec: { id, kind: 'town', label: `Test ${id.slice(6)}`, geo: [6.5, 3.5], geop: 'approx', src: [{ id: 'source/test-dataset', loc: 'C1' }], imp: 3, ...more }, lines: [['hdx/list.json']] });
  m.steps(FIRST, m.partial('igo', [rec('place/plain-point', {}), rec('place/with-words', { desc: 'A made-up sentence from the list' })]));
  const got = m.ingest();
  assert.equal(got.code, 0, got.text);
  assert.deepEqual([m.record('place/plain-point')!.geo, m.record('place/plain-point')!.src[0]!.url], [[6.5, 3.5], 'https://data.example/ocha']);
  assert.equal(m.record('place/with-words'), undefined);
  assert.match(m.read('ingest/reports/held.md'), /`place\/with-words`: not written: a description would be copied from/);
});
