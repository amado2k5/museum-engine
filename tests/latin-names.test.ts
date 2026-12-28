// A published name for a place that has none in Latin letters (contracts/places.md, section 3.8). Every place and every name here is made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latinNames, nameKey, programSpelling, type LatinEntry, type Unlabelled } from '../tools/ingest/lib/latin-names.ts';
import { compactItem } from '../tools/ingest/wikidata-compact.ts';
import { readTowns } from '../tools/ingest/places.ts';
import { build, item, LAND, LANGUAGES, PART, place, rowsOf, T } from './lib/places.ts';

const free = () => true;
const at = (n: number, id: string, t: string, names: string[], more: Partial<LatinEntry> = {}): LatinEntry => ({ source: 'source/test-list', id, path: 'places/list.json', t, names, geo: [3 + n / 111.2, 6], group: 'settlement', ...more });
const lost = (q: string, names: string[], more: Partial<Unlabelled> = {}): Unlabelled => ({ q, names, numbers: {}, geo: [3, 6], group: 'settlement', ...more });
const ask = (places: Unlabelled[], entries: LatinEntry[], ok: (q: string, t: string) => boolean = free) => { const r = latinNames(places, entries, ok); return { ...r, t: (q: string) => r.found.get(q)?.t }; };

test('one name written on two keyboards has one key, and a letter that is a sound of its own stays another letter', () => {
  for (const [a, b] of [['كرمان', 'کرمان'], ['علي', 'علی'], ['أربيل', 'اربيل'], ['قَرْيَة', 'قرية'], ['قريه', 'قرية'], ['ہرات', 'هرات'], ['دەۆک', 'دهۆك'], ['می‌آباد', 'میآباد'], ['Орёл', 'орел'], ['ألفا (قرية)', 'الفا'], ['٣ بيت', '3 بيت']] as const) assert.equal(nameKey(a), nameKey(b), `${a} ${b}`);
  for (const [a, b] of [['پارس', 'بارس'], ['گرد', 'كرد'], ['چم', 'جم'], ['ڕانیە', 'رانیە'], ['دهۆک', 'دهوک'], ['йод', 'иод'], ['الفا', 'الف'], ['بيت 3', 'بيت 4']] as const) assert.notEqual(nameKey(a), nameKey(b), `${a} ${b}`);
});

test('a number joins an entry whatever its name; two entries with one number join nothing', () => {
  const byNumber = (numbers: object, t = 'Alfa Town') => at(900, 'X', t, [], { numbers });
  assert.equal(ask([lost('Q1', ['ألفا'])], [byNumber({ wikidata: 'Q1' })]).t('Q1'), 'Alfa Town');
  assert.equal(ask([lost('Q1', [], { numbers: { geonames: '77' } })], [byNumber({ geonames: '77' })]).t('Q1'), 'Alfa Town');
  const two = ask([lost('Q1', [])], [byNumber({ wikidata: 'Q1' }), byNumber({ wikidata: 'Q1' }, 'Beta')]);
  assert.equal(two.t('Q1'), undefined);
  assert.match(two.refused.join(), /Q1: 2 entries of source\/test-list have its number/);
  for (const t of ['Untitled', '[Alfa]', 'Alfa/Beta', 'ألفا', '']) assert.equal(ask([lost('Q1', [])], [byNumber({ wikidata: 'Q1' }, t)]).t('Q1'), undefined, t);
});

test('the same letters, the same sort of place, within 5 km, and one entry alone', () => {
  const p = lost('Q1', ['کرمان']);
  assert.deepEqual(ask([p], [at(4, 'X', 'Karman', ['كرمان'])]).found.get('Q1')!.how, 'name and place');
  assert.equal(ask([p], [at(6, 'X', 'Karman', ['كرمان'])]).t('Q1'), undefined, 'too far');
  assert.equal(ask([p], [at(1, 'X', 'Karmani', ['كرماني'])]).t('Q1'), undefined, 'another letter');
  assert.equal(ask([p], [at(1, 'X', 'Karman', ['كرمان'], { group: 'unit-2' })]).t('Q1'), undefined, 'a district is no town');
  assert.equal(ask([{ ...p, geo: undefined } as unknown as Unlabelled], [at(1, 'X', 'Karman', ['كرمان'])]).t('Q1'), undefined, 'no point');
  const two = ask([p], [at(1, 'X', 'Karman', ['كرمان']), at(2, 'Y', 'Kirman', ['كرمان'])]);
  assert.equal(two.t('Q1'), undefined);
  assert.match(two.refused.join(), /2 entries have its name within 5 km/);
  const shared = ask([p, lost('Q2', ['كرمان'])], [at(1, 'X', 'Karman', ['كرمان'])]);
  assert.equal(shared.found.size, 0);
  assert.match(shared.refused.join(), /answers to a second place too/);
  assert.equal(ask([lost('Q1', ['Орёл'])], [at(1, 'X', 'Test Orel', ['Орел'])]).t('Q1'), 'Test Orel');
});

test('the program-made languages give a spelling only together, after every source and after French', () => {
  assert.equal(programSpelling({ sv: 'Jabal Alfa', ceb: 'Jabal Alfa', nl: 'Jabal Alfa' })!.t, 'Jabal Alfa');
  for (const l of [{ sv: 'Jabal Alfa', ceb: 'Jabal Alpha' }, { ceb: 'Jabal Alfa' }, { tr: 'Alfa Dağı', es: 'Alfa Dağı' }, {}]) assert.equal(programSpelling(l as Record<string, string>), undefined, JSON.stringify(l));
  const all = { sv: 'Jabal Alfa', ceb: 'Jabal Alfa', fr: 'Mont Alfa' };
  const p = lost('Q1', ['ألفا'], { latin: all, alias: 'Alfa Hill' }), list = [at(1, 'X', 'Mount Alfa', ['ألفا'])];
  assert.equal(ask([p], list).t('Q1'), 'Alfa Hill');
  assert.equal(ask([{ ...p, alias: undefined } as unknown as Unlabelled], list).t('Q1'), 'Mount Alfa');
  assert.equal(ask([lost('Q1', [], { latin: all })], []).t('Q1'), 'Mont Alfa');
  assert.equal(ask([lost('Q1', [], { latin: { sv: all.sv, ceb: all.ceb } })], []).t('Q1'), 'Jabal Alfa');
  // A caught name gives way to the next step.
  assert.equal(ask([p], list, (_, t) => t !== 'Alfa Hill').t('Q1'), 'Mount Alfa');
});

test('the towns of Natural Earth: the English name, and only a row with a number', () => {
  const rows = readTowns([[['NAME', 'NAME_EN', 'WIKIDATAID', 'GEONAMESID'], ['Alfa', 'Alpha', 'Q7', '12.000'], ['Beta', '', '', '13'], ['Gamma', 'Gamma', '', '-1'], ['Delta', 'Delta', '', '']]], 'places/ne.zip');
  assert.deepEqual(rows.map((r) => [r.id, r.t, r.numbers]), [['Q7', 'Alpha', { wikidata: 'Q7', geonames: '12' }], ['13', 'Beta', { geonames: '13' }]]);
});

const arabic = (n: number, type: string, ar: string, more: Parameters<typeof item>[1] = {}) => item(`Q${90000000 + n}`, { ...more, l: { ar, ...more.l }, c: { P31: [type], P17: [LAND], P625: [[3.25, 6.25]], ...more.c } });

test('a record says where its label comes from, and a place without any published name is listed for a tool', () => {
  const list = () => [{ source: 'source/natural-earth', id: 'Q90000001', path: PART, t: 'Alfa', numbers: { wikidata: 'Q90000001' } }];
  const b = build([
    arabic(1, T.town, 'ألفا'),
    arabic(2, T.town, 'بيتا', { l: { sv: 'Bayta', ceb: 'Bayta' } }),
    arabic(3, T.town, 'جاما', { l: { tr: 'Cama' }, c: { P1566: ['44'] } }),
    arabic(4, T.city, 'دلتا'),
    arabic(5, T.village, 'هاء'),
    place(6, T.town, 'Test Town'),
  ], { latin: list, mustNotMiss: ['Q90000004'], thurayya: { path: PART, places: [{ id: 'D', ar: 'دلتا', latin: 'Daltaŧ', plain: 'Dalta', type: 'regions', geo: [3.25, 6.25] }] } });
  assert.deepEqual([b.of(1)!.rec.label, b.of(1)!.rec.x!.label_from, b.of(1)!.rec.src.map((s) => s.id)], ['Alfa', { source: 'source/natural-earth', loc: 'Q90000001' }, ['source/wikidata', 'source/natural-earth']]);
  assert.deepEqual([b.of(2)!.rec.label, b.of(2)!.rec.x!.label_from, b.of(2)!.rec.src.length], ['Bayta', { source: 'source/wikidata', lang: 'sv', note: 'spelling as at Wikidata' }, 1]);
  assert.equal(b.of(6)!.rec.x?.label_from, undefined);
  assert.deepEqual(b.unnamed.map((r) => JSON.parse(r)), [
    { wikidata: 'Q90000004', names: { ar: 'دلتا' }, kind: 'city', geo: [3.25, 6.25], must_not_miss: true, rules: ['b', 'd'] },
    { wikidata: 'Q90000003', names: { ar: 'جاما' }, kind: 'town', geo: [3.25, 6.25], must_not_miss: false, rules: ['b'], geonames: '44', at_wikidata: { tr: 'Cama' } },
  ]);
  assert.match(rowsOf(b, /left out, by kind/), /city: no name in Latin letters: 1/);
  assert.equal(b.counts.inside, 3, 'a place without a name is not counted among the records');
  const t = build([arabic(4, T.city, 'دلتا')], { thurayya: { path: PART, places: [{ id: 'D', ar: 'دلتا', latin: 'Daltaŧ', plain: 'Dalta', type: 'towns', geo: [3.26, 6.25] }] } });
  assert.deepEqual([t.of(4)!.rec.label, t.of(4)!.rec.x!.label_from], ['Dalta', { source: 'source/al-thurayya', loc: 'D' }]);
});

test('a unit of the list whose parent is not joined still gives its name: same level, same letters, same spot', () => {
  const unit = (level: number, geo: [number, number]) => build([arabic(1, 'Q90000910', 'قضاء ألفا')], { settings: { units: 'iraq-admin-divisions' }, units: [{ id: 'IQ1', level, ar: 'الفا', en: 'Alfa', parent: 'IQ0', file: PART, geo }] }).of(1)?.rec;
  assert.deepEqual([unit(2, [3.26, 6.25])!.label, unit(2, [3.26, 6.25])!.x!.label_from], ['Alfa', { source: 'source/iraq-admin-divisions', loc: 'IQ1' }]);
  assert.equal(unit(3, [3.26, 6.25]), undefined, 'another level');
  assert.equal(unit(2, [3.5, 6.25]), undefined, 'too far');
});

test('a caught spelling is not taken: the place stays out, and the case is a number', () => {
  const b = build([arabic(1, T.town, 'ألفا', { l: { sv: 'Zword', ceb: 'Zword' } })], { reader: (t) => (t === 'Zword' ? [7] : []) });
  assert.deepEqual([b.places.length, b.held], [0, [{ item: 'Q90000001', caught: [7] }]]);
  assert.ok(!JSON.stringify([...b.report, b.unnamed]).includes('Zword'));
});

test('pages that a program made are no sign that a place is known: neither for the list nor for a natural feature', () => {
  const wikis = (...of: string[]) => ({ sitelinks: Object.fromEntries(of.map((w) => [w, { title: 'Test' }])) });
  const hill = (n: number, ...of: string[]) => ({ ...place(n, 'Q8502', `Test Hill ${n}`), ...wikis(...of) });
  const five = ['cebwiki', 'svwiki', 'warwiki', 'nlwiki', 'arzwiki'];
  const items = [hill(1, 'cebwiki', 'arzwiki'), hill(2, 'cebwiki', 'arwiki'), hill(3), hill(4, 'enwiki', ...five), hill(5, 'enwiki', 'arwiki', 'frwiki', 'dewiki', 'itwiki'), { ...place(6, T.town, 'Test Town'), ...wikis(...five) }];
  const b = build(items as Parameters<typeof build>[0], { mustNotMiss: [1, 2, 3, 6].map((n) => `Q${90000000 + n}`) });
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => Boolean(b.of(n))), [false, true, true, false, true, true], 'a town stays by its kind; a place of the list without any page stays');
  const line = compactItem(items[3] as Parameters<typeof compactItem>[0], PART, LANGUAGES);
  assert.deepEqual([line.nsl, line.npl], [6, 1]);
});

test('the compact line keeps the labels of other languages only for an item without a name in Latin letters', () => {
  const la = (l: Record<string, string>, en?: string) => compactItem(item('Q1', { l, ...(en ? { en } : {}) }), PART, LANGUAGES).la;
  assert.deepEqual(la({ ar: 'ألفا', sv: 'Alfa', ru: 'Альфа', ceb: 'Alfa' }), { ceb: 'Alfa', sv: 'Alfa' });
  for (const [l, en] of [[{ en: 'Alfa', sv: 'Alfa' }], [{ mul: 'Alfa', sv: 'Alfa' }], [{ fr: 'Alfa', sv: 'Alfa' }], [{ sv: 'Alfa' }, 'Alfa'], [{ ar: 'ألفا' }]] as [Record<string, string>, string?][]) assert.equal(la(l, en), undefined);
});
