// The importer of islam.museum (contracts/im.md, order E-02): the rules on made-up records, and whole imports of a made-up repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildIm, type ImInput, type ImResult } from '../tools/ingest/lib/im-build.ts';
import { readDate } from '../tools/ingest/lib/im-dates.ts';
import { imFaults, numbersOfPlaces, openCommit, type ImRec, type ImSettings } from '../tools/ingest/lib/im-read.ts';
import { IM_VERSIONS } from '../tools/ingest/lib/im-version.ts';
import { schema } from '../tools/lib/schema.ts';
import { holdsImText } from '../site/lib/licence.ts';
import { closedFaults, sourceFaults } from '../tools/check/records.ts';
import { numbers } from '../tools/ingest/lib/ledger.ts';
import type { Rec } from '../tools/ingest/lib/types.ts';
import { ImRepo } from './lib/im-repo.ts';
import { TestMuseum } from './lib/ingest-museum.ts';

const COMMIT = 'a'.repeat(40);
const SETTINGS: ImSettings = { v: 1, commit: COMMIT, review: ['published'], lived_in: true, expect: { records: 0, within: 0 }, max_records: 100, keep: [], leave_out: [] };
type Made = Record<string, Partial<ImRec> & Record<string, unknown>>;
/** Published, with an English label made of its id, unless the test says otherwise. */
const full = (records: Made): ImRec[] => Object.entries(records).map(([id, r]) => {
  const cls = id.slice(0, id.indexOf('/'));
  return { id, class: cls, ...(cls === 'person' ? {} : { kind: { place: 'town', building: 'mosque', polity: 'dynasty', event: 'battle', group: 'order', object: 'lamp', work: 'book', source: 'primary' }[cls] }), label: { en: `Test ${id.slice(id.indexOf('/') + 1)}` }, status: { review: 'published' }, sources: [], ...r } as ImRec;
});
/** Runs the rules. `wall` is a word that a made-up entry of the hard block holds: no real entry is ever asked. The land is the square from 0 to 10. */
function build(records: Made, more: Partial<Omit<ImInput, 'settings'>> & { settings?: Partial<ImSettings> } = {}): ImResult & { rec(id: string): Rec | undefined; ids: string[] } {
  const all = full(records), eight = all.filter((r) => !/^(?:source|concept)\//.test(r.id));
  const run = (n: number): ImResult => buildIm({
    country: 'Testland', languages: { en: ['Latn'], ar: ['Arab'], tr: ['Latn'] }, records: eight, some: (ids) => { const want = new Set(ids); return all.filter((r) => want.has(r.id)); },
    ofCountry: (q) => q === 'Q90000901', outline: { inside: (lat, lon) => lat > 0 && lat < 10 && lon > 0 && lon < 10 }, states: new Set(['Q90000902']), museum: () => undefined, taken: () => false,
    kinds: schema('kinds').kinds as Record<string, Record<string, unknown>>, predicates: new Set(Object.keys(schema('predicates').predicates as object)), flags: schema('flags').flags as Record<string, { classes: string[] }>,
    occupation: (role) => (role === 'rebel' ? undefined : role), born_from: 1916, reader: (t) => (/wall/i.test(t) ? [7] : []), ...more, settings: { ...SETTINGS, expect: { records: n, within: 0 }, ...more.settings },
  });
  // The rules stop when the number is not the expected one: a test of another thing takes the number that they say.
  let built: ImResult;
  try { built = run(0); } catch (e) { const n = /^(\d+) records of islam\.museum belong/.exec((e as Error).message); if (!n || more.settings?.expect) throw e; built = run(Number(n[1])); }
  const copies = built.records.filter((r) => r.im);
  return { ...built, rec: (id) => built.records.find((r) => r.rec.id === id)?.rec, ids: copies.map((r) => r.im!.id).sort() };
}
const IN = { coordinates: [5, 5], coordinate_precision: 'site' }, OUT = { coordinates: [50, 50], coordinate_precision: 'site' };
const rel = (type: string, target: string, more: object = {}) => ({ type, target, ...more });
const rows = (b: ImResult, title: RegExp): string => [...b.report].filter(([k]) => title.test(k)).flatMap(([, r]) => r).join('\n');

test('a place belongs by its number, by its point, or by the place that it lies in', () => {
  const b = build({
    'place/by-number': { ...OUT, external_ids: { wikidata: 'Q90000901' } }, 'place/by-point': IN, 'place/abroad': OUT,
    'building/inside': { relations: [rel('located_in', 'place/by-point')] }, 'place/quarter': { relations: [rel('part_of', 'building/inside')] },
    'building/abroad': { relations: [rel('located_in', 'place/abroad')] }, 'place/lost': {},
  });
  assert.deepEqual(b.ids, ['building/inside', 'place/by-number', 'place/by-point', 'place/quarter']);
  assert.equal(b.rec('monument/inside')?.tie, 'It lies in Testland');
});

test('a region, a river or a sea does not belong by its point alone, and its position is a middle point', () => {
  const b = build({ 'place/r': { ...IN, kind: 'region' }, 'place/s': { ...IN, kind: 'sea' }, 'place/v': { ...IN, kind: 'river' }, 'place/n': { ...IN, kind: 'region', external_ids: { wikidata: 'Q90000901' } } });
  assert.deepEqual(b.ids, ['place/n']);
  assert.equal(b.rec('place/n')?.geop, 'centroid');
});

test('a polity belongs by the list of the states, by its capital, or by a place that it ruled', () => {
  const b = build({
    'place/a': IN, 'place/x': OUT, 'polity/listed': { external_ids: { wikidata: 'Q90000902' } }, 'polity/seat': { capitals: [{ place: 'place/a' }] }, 'polity/ruled': { relations: [rel('ruled_over', 'place/a')] },
    'polity/abroad': { capitals: [{ place: 'place/x' }] }, 'person/king': { relations: [rel('ruler_of', 'polity/seat')], died: { edtf: '0900' } },
  });
  assert.deepEqual(b.ids, ['person/king', 'place/a', 'polity/listed', 'polity/ruled', 'polity/seat']);
  assert.equal(b.rec('state/seat')?.kind, 'dynasty');
});

for (const type of ['born_in', 'died_in', 'buried_in', 'lived_in', 'built', 'patron_of', 'ruler_of', 'ruled_over']) test(`a person belongs by ${type}`, () => {
  assert.deepEqual(build({ 'place/a': IN, 'person/p': { died: { edtf: '0900' }, relations: [rel(type, 'place/a')] } }).ids, ['person/p', 'place/a']);
});

test('to travel to a place, to take part or to be related is not enough, and a museum can leave out those who only lived there', () => {
  const records: Made = { 'place/a': IN, 'person/pilgrim': { relations: [rel('traveled_to', 'place/a'), rel('related_to', 'place/a'), rel('participated_in', 'event/e')] }, 'event/e': { relations: [rel('occurred_at', 'place/a')] }, 'person/guest': { relations: [rel('lived_in', 'place/a')] } };
  assert.deepEqual(build(records).ids, ['event/e', 'person/guest', 'place/a']);
  assert.deepEqual(build(records, { settings: { lived_in: false } }).ids, ['event/e', 'place/a']);
});

test('an event, a group, an object and a work belong by the relations of their class', () => {
  const b = build({
    'place/a': IN, 'event/e': { relations: [rel('occurred_at', 'place/a')] }, 'event/f': { relations: [rel('related_to', 'place/a')] }, 'group/g': { relations: [rel('lived_in', 'place/a')] }, 'object/o': { relations: [rel('made_in', 'place/a')] },
    'work/w': { relations: [rel('about', 'place/a')] }, 'work/v': { relations: [rel('mentions', 'place/a')] },
  });
  assert.deepEqual(b.ids, ['event/e', 'group/g', 'object/o', 'place/a', 'work/w']);
  assert.deepEqual([b.rec('event/e')?.tie, b.rec('object/o')?.tie], ['It took place at Test a', 'Made in Test a']);
});

test('a draft is neither copied nor linked, and a person can belong through one', () => {
  const b = build({ 'place/draft': { ...IN, status: { review: 'draft' } }, 'person/p': { died: { edtf: '0900' }, relations: [rel('born_in', 'place/draft')] } });
  assert.deepEqual([b.ids, b.rec('person/p')?.rel], [['person/p'], undefined]);
  assert.match(rows(b, /dropped/), /the other record is not copied and has no Wikidata number, born_in: 1/);
});

test('a record without an English label, a fatwa, a series and a website are not copied, and each is counted', () => {
  const about = { relations: [rel('about', 'place/a')] };
  const b = build({ 'place/a': IN, 'person/n': { label: { ar: 'بلا اسم' }, relations: [rel('born_in', 'place/a')] }, 'work/f': { ...about, kind: 'fatwa' }, 'work/s': { ...about, kind: 'lecture-series' }, 'work/w': { ...about, kind: 'website' } });
  assert.deepEqual(b.ids, ['place/a']);
  assert.match(rows(b, /Left out/), /no English label: 1[\s\S]*the kind fatwa: 1[\s\S]*the kind lecture-series: 1[\s\S]*the kind website: 1/);
});

test('a kind that no table has stops the run with its name', () => {
  assert.throws(() => build({ 'place/a': { ...IN, kind: 'cloud' } }), /no kind for 1 kind\(s\)[\s\S]*place "cloud" on place\/a/);
});

test('the rows of the settings name the label that a person read; a draft cannot be kept', () => {
  const records: Made = { 'place/a': IN, 'place/far': OUT, 'place/d': { ...OUT, status: { review: 'draft' } } };
  assert.deepEqual(build(records, { settings: { keep: [['place/far', 'Test far', 'It ruled the coast']], leave_out: [['place/a', 'Test a', 'a reason']] } }).ids, ['place/far']);
  assert.throws(() => build(records, { settings: { keep: [['place/far', 'Another', 'x']] } }), /expects the label "Another" for place\/far; islam\.museum has "Test far"/);
  assert.throws(() => build(records, { settings: { keep: [['place/d', 'Test d', 'x']] } }), /place\/d is a draft/);
});

test('a number that is far from the expected one stops the run', () => {
  assert.throws(() => build({ 'place/a': IN, 'place/b': IN }, { settings: { expect: { records: 4, within: 0.15 } } }), /2 records of islam\.museum belong to the country, and ingest\/im\.json expects 4/);
});

test('each way to write a date', () => {
  const v = (edtf: string, more: object = {}) => readDate({ edtf, ...more })?.v;
  assert.deepEqual(v('1273'), { y: 1273, p: 'year' });
  assert.deepEqual(v('809'), { y: 809, p: 'year' });
  assert.deepEqual(v('1273-12-17', { calendar: 'julian' }), { y: 1273, m: 12, d: 17, p: 'day', cal: 'julian' });
  assert.deepEqual(v('1996-10'), { y: 1996, m: 10, p: 'month' });
  assert.deepEqual(v('809~'), { y: 809, p: 'circa' });
  assert.deepEqual(v('~1706'), { y: 1706, p: 'circa' });
  assert.deepEqual(v('1273?'), { y: 1273, p: 'circa', note: 'uncertain' });
  assert.deepEqual(v('1118/1155'), { y: 1118, p: 'circa', note: 'between 1118 and 1155' });
  assert.deepEqual(v('1560~/1573'), { y: 1560, p: 'circa', note: 'between about 1560 and 1573' });
  assert.deepEqual(v('1273/..'), { y: 1273, p: 'year', note: 'or later' });
  assert.deepEqual(v('127X'), { y: 1270, p: 'decade' });
  assert.deepEqual(v('-460~'), { y: -460, p: 'circa' });
  assert.deepEqual(v('-0384'), { y: -384, p: 'year' }, 'no year 0 is counted');
  for (const none of ['0000', '1273-13', 'spring', '1155/1118', '1/2/3']) assert.deepEqual([v(none), readDate({ edtf: none })?.fault], [undefined, none]);
});

test('12XX is the 13th century, and a year inside it stands for it', async () => {
  const { date } = await import('../site/lib/dates.ts');
  const d = readDate({ edtf: '12XX' })!.v!;
  assert.deepEqual(d, { y: 1201, p: 'century' });
  assert.match(date(d), /13th century/);
});

test('what makes a date less sure travels with it: the state of the evidence, the precision, the calendar, the note', () => {
  assert.equal(readDate({ edtf: '1207~', hijri: '0604', derived: true, status: 'tradition' })?.v?.note, 'AH 604; a converted date; by tradition');
  assert.equal(readDate({ edtf: '1207', hijri: '0604-03-23~', status: 'debated' })?.v?.note, 'about AH 604, 23 Rabi I; debated');
  assert.deepEqual(readDate({ edtf: '1550', precision: 'decade' })?.v, { y: 1550, p: 'circa', note: 'known to the decade' });
  assert.deepEqual(readDate({ edtf: '1207-09-30', precision: 'year' })?.v, { y: 1207, p: 'year' }, 'a day that nobody is sure of is not copied');
  const b = build({ 'place/a': IN, 'person/p': { born: { edtf: '1207', note: 'Another book has 1201 {cite:test p. 3}.' }, died: { edtf: '1273', note: 'توفي نحوها' }, relations: [rel('born_in', 'place/a', { start: { edtf: '1207~', status: 'debated' } })] } });
  assert.deepEqual(b.rec('person/p')?.x?.im, { dates: { start: { note: 'Another book has 1201.', lang: 'en' }, end: { note: 'توفي نحوها', lang: 'ar' } } });
  assert.deepEqual(b.rec('person/p')?.rel, [['born_in', 'place/a', { from: 1207, circa: true, note: 'from debated' }]]);
  assert.ok(holdsImText({ own: 'im', prov: { by: 'ingest/im', v: 1 }, x: b.rec('person/p')!.x! }), 'a note of islam.museum is its text, and the file says its licence');
});

test('a Hijri year alone gives no year; the record keeps the words, and the person is dead', () => {
  const b = build({ 'place/a': IN, 'person/p': { died: { hijri: '0604', status: 'tradition' }, relations: [rel('lived_in', 'place/a')] } });
  const r = b.rec('person/p')!;
  assert.deepEqual([r.end, r.facts, b.counts.living], [undefined, [{ k: 'date', v: 'died AH 604; by tradition' }], 0]);
  assert.match(rows(b, /Hijri/), /person\/p`, end: AH 604/);
});

test('names: the languages and scripts of the museum, the types, and no mark of direction', () => {
  const b = build({ 'place/a': { ...IN, historical_names: [{ lang: 'ar', value: 'الاسم القديم' }] }, 'person/p': { died: { edtf: '0900' }, label: { en: 'Test Person \u2066(d. 900)\u2069', ar: 'شخص', ur: 'فرد' }, names: [{ kind: 'full', value: 'شخص بن شخص' }, { kind: 'laqab', lang: 'ar', value: 'اللقب' }, { kind: 'kunya', value: 'أبو شخص' }, { kind: 'nisba', value: 'الشخصي' }], relations: [rel('born_in', 'place/a')] } });
  assert.equal(b.rec('person/p')?.label, 'Test Person (d. 900)');
  assert.deepEqual(b.rec('person/p')?.names, [{ t: 'شخص', lang: 'ar' }, { t: 'شخص بن شخص', lang: 'ar', type: 'variant' }, { t: 'اللقب', lang: 'ar', type: 'variant' }, { t: 'أبو شخص', lang: 'ar', type: 'kunya' }, { t: 'الشخصي', lang: 'ar', type: 'nisba' }]);
  assert.deepEqual(b.rec('place/a')?.names, [{ t: 'الاسم القديم', lang: 'ar', type: 'old' }]);
});

test('influenced, site_of, built_by and parent_of stand on the other record, in the right direction', () => {
  const b = build({
    'place/a': { ...IN, relations: [rel('site_of', 'event/e')] }, 'event/e': { relations: [rel('occurred_at', 'building/m')] }, 'building/m': { ...IN, relations: [rel('built_by', 'person/father')] },
    'source/s': { type: 'book' }, 'person/father': { died: { edtf: '0900' }, relations: [rel('born_in', 'place/a'), rel('parent_of', 'person/son'), rel('influenced', 'person/son', { sources: ['source/s'] }), rel('influenced', 'person/away')] }, 'person/son': { died: { edtf: '0930' }, sources: ['source/s'], relations: [rel('born_in', 'place/a')] }, 'person/away': { died: { edtf: '0930' } },
  });
  assert.deepEqual(b.rec('event/e')?.rel, [['occurred_at', 'monument/m'], ['occurred_at', 'place/a']]);
  assert.deepEqual(b.rec('person/son')?.rel, [['child_of', 'person/father', { s: 0 }], ['influenced_by', 'person/father', { s: 1 }], ['born_in', 'place/a', { s: 0 }]]);
  assert.ok(b.rec('person/father')?.rel?.some((e) => e[0] === 'built' && e[1] === 'monument/m'));
  assert.ok(!b.rec('person/father')?.rel?.some((e) => /child_of|influenced/.test(e[0])) && !b.rec('place/a')?.rel);
});

test('our words for their predicates; the doubt of a relation; what no table has is dropped and counted; the same relation stands once', () => {
  const b = build({
    'place/a': IN, 'person/p': { died: { edtf: '0900' }, relations: [rel('born_in', 'place/a', { confidence: 'low', role: 'x', note: 'pending' }), rel('born_in', 'place/a'), rel('traveled_to', 'place/a'), rel('ruled_over', 'place/a'), rel('authored', 'work/w'), rel('wrote_in', 'place/a')] },
    'work/w': { relations: [rel('about', 'place/a'), rel('authored_by', 'person/p')] },
  });
  assert.deepEqual(b.rec('person/p')?.rel, [['born_in', 'place/a', { cert: 'low' }], ['travelled_to', 'place/a'], ['ruler_of', 'place/a'], ['author_of', 'work/w']]);
  assert.deepEqual(b.rec('work/w')?.rel, [['about', 'place/a'], ['written_by', 'person/p']]);
  assert.match(rows(b, /dropped/), /no table, wrote_in: 1/);
  assert.equal(b.rec('person/p')?.tie, 'Born in Test a (not certain); ruled Test a');
});

test('a target that is not copied: the record of the museum with its number, or a place kept for a later step', () => {
  const b = build({ 'place/a': IN, 'place/joined': { ...IN, external_ids: { wikidata: 'Q90000903' } }, 'building/tomb': { ...IN, status: { review: 'draft' }, external_ids: { wikidata: 'Q90000904' } }, 'concept/c': { external_ids: { wikidata: 'Q90000905' } },
    'work/w': { relations: [rel('about', 'place/a'), rel('about', 'concept/c')] }, 'person/p': { died: { edtf: '0900' }, relations: [rel('born_in', 'place/joined'), rel('buried_in', 'building/tomb')] } }, { museum: (q) => (q === 'Q90000903' ? 'place/ours' : undefined) });
  assert.deepEqual([b.ids, b.counts.joined, b.counts.belong], [['person/p', 'place/a', 'work/w'], 1, 4]);
  assert.deepEqual(b.rec('person/p')?.rel, [['born_in', 'place/ours'], ['buried_in', 'wikidata:Q90000904']]);
  assert.deepEqual(b.rec('work/w')?.rel?.[1], ['about', 'wikidata:Q90000905'], 'a class that is not copied counts too');
});

test('an older id of a record leads to it, and an address that the museum has for another thing gets another', () => {
  const b = build({ 'place/a': { ...IN, aliases: ['place/old-a', 'Not an id'] }, 'person/p': { died: { edtf: '0900' }, relations: [rel('born_in', 'place/old-a')] } }, { taken: (id) => id === 'place/a' });
  assert.deepEqual([b.rec('place/a-im')?.ext, b.rec('person/p')?.rel], [{ im: 'place/a' }, [['born_in', 'place/a-im']]]);
});

test('sources: at most twelve beside islam.museum, each statement names its own, and one that the museum has is not copied', () => {
  const many = Array.from({ length: 14 }, (_, i) => `source/s${i}`);
  const b = build({ ...Object.fromEntries(many.map((id) => [id, { type: 'web', URL: 'https://test.example/', issued: { 'date-parts': [[2026, 1, 1]] } }])), 'place/a': { ...IN, sources: many, summary: { en: 'A made-up town of the land for a test.' }, relations: [rel('part_of', 'place/b', { sources: ['source/s3'] })] }, 'place/b': IN }, { taken: (id) => id === 'source/s1' });
  const a = b.rec('place/a')!;
  assert.deepEqual([a.src.length, a.src[0]?.at, a.rel, a.x?.s], [13, 'a'.repeat(11), [['part_of', 'place/b', { s: 4 }]], { desc: 0, tie: 0, geo: 0, ext: 0 }]);
  assert.deepEqual(sourceFaults(a, new Set(['source/islam-museum', ...many])), []);
  assert.equal(b.rec('source/s1'), undefined);
  assert.equal(b.rec('source/s0')?.page, 'https://test.example/');
  assert.deepEqual([b.rec('source/s0')?.kind, b.rec('source/s0')?.facts], ['web-page', undefined], 'the day on which a page was read is no year of the page');
});

test('the words of islam.museum are its own: a book that it cites gives the fact, and its unknown licence does not close the record', () => {
  const b = build({ 'source/s': { type: 'book' }, 'place/a': IN, 'person/p': { died: { edtf: '0900', status: 'tradition', note: 'Thirteen words stand in this note so that it counts as a text here.', sources: ['source/s'] }, sources: ['source/s'], relations: [rel('born_in', 'place/a', { start: { edtf: '0850', status: 'debated' }, sources: ['source/s'] })] } });
  const r = b.rec('person/p')!, known = new Map<string, Rec>([['source/s', b.rec('source/s')!], ['source/islam-museum', { id: 'source/islam-museum', kind: 'reference', lic: 'cc-by-sa', x: { terms: 'CC BY-SA 4.0' }, src: [] } as unknown as Rec]]);
  assert.equal(b.rec('source/s')?.page, 'https://islam.museum/en/source/s/');
  assert.deepEqual([r.end?.s, r.rel?.[0]?.[2]?.s, r.x?.s], [1, 1, { tie: 0, ext: 0, im: 0, notes: 0 }]);
  assert.deepEqual([closedFaults(r, known), sourceFaults(r, new Set(known.keys()))], [[], []]);
  assert.deepEqual([numbers(r).x?.s, numbers(r, (n) => (n ? 0 : undefined)).x], [r.x?.s, undefined], 'the ledger keeps the numbers');
  for (const changed of [
    { ...r, prov: { ...r.prov, by: 'ingest/places' } },
    { ...r, ext: { ...r.ext, im: 'person/other' } },
    { ...r, src: [{ ...r.src[0]!, at: undefined }, ...r.src.slice(1)] },
  ]) {
    assert.match(sourceFaults(changed, new Set(known.keys())).join('\n'), /requires the original islam.museum citation/);
    assert.equal(closedFaults(changed, known).length, 1);
  }
  const long = build({ 'source/s': { type: 'book' }, 'place/a': { ...IN, label: { en: 'A made-up town whose name on its page is a whole sentence of more than twelve words' }, sources: ['source/s'] } });
  assert.deepEqual([long.rec('place/a')?.src.map((x) => x.id), closedFaults(long.rec('place/a')!, known)], [['source/islam-museum'], []], 'a long label names one source');
  // Without the word of the record the rule is as strict as before, and a wrong word is a fault.
  for (const k of ['notes', 'im']) { const { [k]: _, ...s } = r.x!.s as Record<string, number>; assert.equal(closedFaults({ ...r, x: { ...r.x, s } }, known).length, 1, k); }
  assert.equal(closedFaults({ ...r, x: { ...r.x, s: { ...(r.x!.s as object), notes: 1 } } }, known).length, 1);
  assert.match(sourceFaults({ ...r, x: { s: { ...(r.x!.s as object), notes: 7 } } }, new Set(known.keys())).join('\n'), /the words of "notes" points to source 7[\s\S]*names a source for "im", which the record does not have/);
});

test('a reader can hold a copied description and one relationship without losing the record', () => {
  const records: Made = {
    'place/a': IN, 'event/e': { summary: { en: 'The source describes an event.' }, relations: [rel('occurred_at', 'place/a')] },
    'person/p': { died: { edtf: '0900' }, relations: [rel('born_in', 'place/a'), rel('participated_in', 'event/e')] },
  };
  const settings = {
    hold_descriptions: [['event/e', 'Test e', 'Wait for the frame.']],
    hold_relations: [['person/p', 'Test p', 'participated_in', 'event/e', 'The date requires review.']],
  };
  const b = build(records, { settings });
  assert.equal(b.rec('event/e')?.desc, undefined);
  assert.deepEqual(b.rec('person/p')?.rel?.map((r) => r[0]), ['born_in']);
  assert.throws(() => build(records, { settings: { hold_relations: [['person/p', 'Test p', 'participated_in', 'event/missing', 'Stale decision.']] } }), /hold_relations/);
});

test('a local contested item also protects a copied event without source perspectives', () => {
  const b = build({
    'place/a': IN,
    'event/e': { external_ids: { wikidata: 'Q90000101' }, summary: { en: 'A sentence from the source.' }, relations: [rel('occurred_at', 'place/a')] },
  }, { contested: new Set(['Q90000101']) });
  const e = b.rec('event/e')!;
  assert.deepEqual(e.flags, ['contested']);
  assert.equal(e.desc, undefined);
  assert.equal((e.x?.im as { perspectives?: boolean } | undefined)?.perspectives, undefined);
});

test('contested; a record with several positions has no first sentence and waits for a writer', () => {
  const b = build({ 'place/a': IN, 'event/e': { sensitivity: 'polemical', perspectives: [{ id: 'one' }], issue: { en: 'What happened?' }, summary: { en: 'One side says that it was a victory for all.' }, relations: [rel('occurred_at', 'place/a')] } });
  const e = b.rec('event/e')!;
  assert.deepEqual([e.flags, e.desc, e.x?.im], [['contested'], undefined, { sensitivity: 'polemical', issue: 'What happened?', perspectives: true }]);
  assert.match(rows(b, /writer/), /event\/e/);
});

test('a generated life date needs a citation or a year in the person’s summary', () => {
  const date = { edtf: '1207~', derived: true, note: 'Date-enrichment pass; source: a book' };
  const relations = [rel('lived_in', 'place/a')];
  const b = build({
    'place/a': IN,
    'person/held': { born: date, died: { ...date, edtf: '1280' }, relations },
    'person/ce': { born: date, summary: { en: 'Born in 1207.' }, relations },
    'person/ah': { born: date, summary: { ar: 'ولد سنة ٦٠٤' }, relations },
    'person/cited': { born: { ...date, sources: ['source/book'] }, relations },
  });
  const held = b.rec('person/held')!;
  assert.deepEqual([held.start, held.end, held.x, held.rel], [undefined, undefined, undefined, undefined]);
  assert.equal(b.counts.living, 1);
  for (const id of ['ce', 'ah', 'cited']) assert.equal(b.rec('person/' + id)?.start?.y, 1207);
});

test('a person who may be living loses kin, the day of birth, the dwelling and the sentence, and keeps the work', () => {
  const life = { born: { edtf: '1960-05-06', hijri: '1379-11-09', note: 'A note with the day.' }, roles: ['writer'], summary: { en: 'A long sentence about a person who lives today.' } };
  const b = build({ 'place/a': IN, 'person/p': { ...life, relations: [rel('lived_in', 'place/a'), rel('born_in', 'place/a'), rel('child_of', 'person/q')] }, 'person/q': { died: { edtf: '1990' }, relations: [rel('born_in', 'place/a'), rel('parent_of', 'person/p')] }, 'person/nothing': { relations: [rel('lived_in', 'place/a')] }, 'person/worked': { floruit: { edtf: '1261' }, relations: [rel('lived_in', 'place/a')] } });
  const p = b.rec('person/p')!;
  assert.deepEqual([p.start, p.desc, p.rel, p.x, p.tie], [{ y: 1960, p: 'year', note: 'AH 1379' }, 'Writer', [['born_in', 'place/a']], undefined, 'Born in Test a']);
  assert.equal(b.rec('person/nothing')?.tie, 'islam.museum connects this person with Testland', 'the line does not say where a person who may be living lived');
  assert.deepEqual([b.counts.living, b.rec('person/worked')?.x?.im], [2, { dates: { floruit: { words: '1261' } } }]);
});

test('a teacher who died before a pupil was born is reported in both directions, without changing either date', () => {
  const b = build({
    'place/a': IN,
    'person/teacher': { died: { edtf: '0736' }, relations: [rel('died_in', 'place/a'), rel('teacher_of', 'person/pupil')] },
    'person/pupil': { born: { edtf: '0770' }, relations: [rel('born_in', 'place/a'), rel('student_of', 'person/teacher')] },
    'person/other': { born: { edtf: '0710' }, relations: [rel('born_in', 'place/a'), rel('student_of', 'person/teacher')] },
  });
  assert.equal(b.rec('person/pupil')!.start!.y, 770);
  assert.equal(b.rec('person/teacher')!.end!.y, 736);
  assert.deepEqual(b.rec('person/pupil')!.rel, [['born_in', 'place/a']]);
  assert.deepEqual(b.rec('person/teacher')!.rel, [['died_in', 'place/a']]);
  assert.ok(b.rec('person/other')!.rel!.some(([p]) => p === 'student_of'));
  assert.equal(b.suggestions.length, 2);
  assert.ok(b.suggestions.every((row) => row.includes('770') && row.includes('736')));
});

test('a record that ends before it begins has neither date; the row for islam.museum has both, with their sources, beside a year that the item does not have', () => {
  const life = { born: { edtf: '1559', note: 'A note on the birth.', sources: ['source/a'] }, died: { edtf: '0632', hijri: '0011' }, sources: ['source/b'], external_ids: { wikidata: 'Q90000906' }, relations: [rel('born_in', 'place/a')] };
  const b = build({ 'place/a': IN, 'person/p': life }, { years: () => ({ born: [628, 630], died: [632] }) });
  const r = b.rec('person/p')!;
  assert.deepEqual([r.start, r.end, r.x, r.facts, b.counts.living], [undefined, undefined, undefined, undefined, 0]);
  assert.deepEqual(b.suggestions, ['`person/p`: it ends in 632, before it begins in 1559, so neither date is in the copy. Begin: "1559" (source/a); end: "0632" (source/b); https://islam.museum/en/person/p/',
    '`person/p`: its year of birth is 1559, and the item Q90000906 of Wikidata says 628 or 630']);
  // In one year the month and the day decide, when both dates have them in one calendar; a coarser date is no contradiction.
  const of = (born: string, died: string, more: object = {}) => build({ 'place/a': IN, 'person/p': { born: { edtf: born }, died: { edtf: died, ...more }, relations: [rel('born_in', 'place/a')] } }).rec('person/p')!.end?.y;
  assert.deepEqual([of('0900-05-02', '0900-05-01'), of('0900-05', '0900-04-01'), of('0900-05-02', '0900'), of('0900-05-02', '0900-05-02'), of('0900-05-02', '0900-05-01', { calendar: 'julian' })], [undefined, undefined, 900, 900, 900]);
  // Nobody knows then that it ended before 1900, so a caught name holds the record.
  assert.deepEqual(build({ 'place/a': IN, 'person/p': { ...life, names: [{ lang: 'en', kind: 'alternate', value: 'Test Wall' }] } }).held.map((h) => h.id), ['person/p']);
});

test('made_in and commissioned are copied; influenced_by only with its source, which comes with it, and with its doubt', () => {
  const by = (more: object) => ({ died: { edtf: '0930' }, sources: ['source/s'], relations: [rel('born_in', 'place/a'), rel('influenced_by', 'person/q', more)] });
  const b = build({ 'source/s': { type: 'book' }, 'source/t': { type: 'book' }, 'place/a': { ...IN, sources: ['source/t'] }, 'building/m': IN, 'object/o': { relations: [rel('made_in', 'place/a')] }, 'person/q': { died: { edtf: '0900' }, relations: [rel('commissioned', 'building/m'), rel('born_in', 'place/a')] },
    'person/yes': by({ sources: ['source/s'], confidence: 'low' }), 'person/no': by({}), 'person/other': by({ sources: ['source/t'] }),
    'person/away': by({ sources: ['source/nowhere'] }), 'person/alone': { ...by({ sources: ['source/s'] }), sources: [] } });
  assert.deepEqual([b.rec('object/o')?.rel, b.rec('person/q')?.rel?.[0]], [[['made_in', 'place/a']], ['commissioned', 'monument/m']]);
  assert.deepEqual(b.rec('person/yes')?.rel?.[1], ['influenced_by', 'person/q', { cert: 'low', s: 1 }]);
  assert.deepEqual([b.rec('person/other')?.rel?.[1], b.rec('person/other')?.src.map((s) => s.id)], [['influenced_by', 'person/q', { s: 2 }], ['source/islam-museum', 'source/s', 'source/t']], 'the source of the relation comes with it');
  assert.deepEqual(['no', 'away', 'alone'].map((x) => b.rec(`person/${x}`)?.rel?.length), [1, 1, 1]);
  assert.match(rows(b, /dropped/), /no source for it can be named, influenced_by: 3/);
});

test('an editorial draft note is not a public description', () => {
  const data: Made = { 'place/a': IN, 'person/p': {
    died: { edtf: '1850' }, relations: [rel('born_in', 'place/a')],
    summary: { en: 'Draft card for a writer. The entry is not yet checked on the page.' },
  } };
  const result = build(data);
  assert.equal(result.rec('person/p')?.desc, undefined);
  assert.equal(result.rec('person/p')?.tie, 'Born in Test a');
});

test('a caught name is left out alone before 1900, and holds the whole record after', () => {
  const person = (died: string, more: object = {}): Made => ({ 'place/a': IN, 'person/p': { died: { edtf: died }, names: [{ lang: 'en', kind: 'alternate', value: 'Test Wall' }], relations: [rel('born_in', 'place/a')], ...more } });
  const old = build(person('1850'));
  assert.deepEqual([old.rec('person/p')?.names, old.records.find((r) => r.rec.id === 'person/p')?.caught, old.held], [undefined, [7], []]);
  const late = build(person('1950'));
  assert.deepEqual([late.ids, late.held], [['place/a'], [{ id: 'person/p', item: 'person/p', caught: [7] }]]);
  assert.equal(build(person('1950', { names: [], summary: { en: 'A made-up sentence that names the Wall.' } })).held.length, 1, 'a first sentence counts like a name');
  assert.equal(build(person('1850', { names: [], summary: { en: 'A made-up sentence that names the Wall.' } })).rec('person/p')?.desc, undefined);
});

test('an id that holds a caught name is called by its number, or by no name', () => {
  const of = (more: object) => build({ 'place/a': IN, 'person/the-wall': { died: { edtf: '1950' }, label: { en: 'The Wall' }, relations: [rel('born_in', 'place/a')], ...more } }).held.map((h) => h.item);
  assert.deepEqual([of({}), of({ external_ids: { wikidata: 'Q90000907' } })], [['person/one-record'], ['Q90000907']]);
});

test('the settings: the commit has a day, it is that of the list of who is never shown, and no draft is asked for', () => {
  const [known] = Object.keys(IM_VERSIONS), commit = known!.padEnd(40, '0');
  const of = (s: object, more: object = {}) => imFaults({ ...SETTINGS, commit, ...s }, { slug: 'iraq', frozen: commit, ...more }).join('\n');
  assert.equal(of({}), '');
  assert.match(of({ commit: COMMIT }), /has no day in IM_VERSIONS/);
  assert.match(of({}, { frozen: COMMIT }), /never-shown-names\.json was made of aaaaaaaaaaa/);
  assert.match(of({ review: ['published', 'draft'] }), /a draft is never copied/);
  assert.match(of({ made_up: '2026-12-26' }), /for the test museum alone/);
  assert.ok(Object.hasOwn(IM_VERSIONS, JSON.parse(readFileSync(join(import.meta.dirname, '..', 'schema', 'never-shown-names.json'), 'utf8')).from.commit.slice(0, 11)), 'the frozen list is of a commit that a museum can name');
});

test('a commit is read from the clone, never from its files, and the clone is not changed', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'museum-im-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = new ImRepo(join(dir, 'im'));
  repo.put({ 'place/a': { label: { en: 'A' }, status: { review: 'published' }, external_ids: { wikidata: 'Q90000908' } }, 'person/p': 'id: person/p\nborn: {edtf: 1207-09-30}\n', 'media/m': {} });
  const first = repo.commit();
  repo.drop('person/p'); repo.put({ 'person/other': {} });
  const open = openCommit(first, { repo: repo.dir, work: join(dir, 'work') }), read = [...open.records()];
  assert.deepEqual(read.map((r) => r.id).sort(), ['person/p', 'place/a']);
  assert.equal((read.find((r) => r.id === 'person/p')?.born as { edtf: unknown }).edtf, '1207-09-30', 'a day that YAML reads as a day is text');
  assert.deepEqual(open.some(['media/m', 'media/none']).map((r) => r.id), ['media/m']);
  assert.deepEqual([...numbersOfPlaces(read)], [['Q90000908', 'place/a']]);
  assert.deepEqual([repo.git('rev-parse', 'HEAD'), repo.git('stash', 'list')], [first, '']);
  assert.throws(() => openCommit('b'.repeat(40), { repo: repo.dir, work: dir }), /has no commit/);
  assert.throws(() => openCommit(first, { repo: '', work: dir }), /IM_REPO is not set/);
  for (const work of [repo.dir, join(repo.dir, 'data', 'work')]) assert.throws(() => openCommit(first, { repo: repo.dir, work }), /lies in a repository/);
  assert.ok(!existsSync(join(repo.dir, 'im')));
  repo.put({ 'person/wrong': { id: 'person/another' } });
  assert.throws(() => [...openCommit(repo.commit(), { repo: repo.dir, work: join(dir, 'work') }).records()], /hold no record of their own name, the first data\/person\/wrong\.yaml/);
});

// ---- Whole imports ------------------------------------------------------------------------------------------------------------------------

const PLACE = 'place/test-hill-of-learning', PERSON = 'person/test-teacher-of-the-hill';
/** A museum with the steps base, places and im, and a repository that the test can change. */
function museum(t: { after(f: () => void): void }): { m: TestMuseum; repo: ImRepo; commit(expect?: number): void; run(...args: string[]): { code: number; text: string } } {
  const m = new TestMuseum(t, { places: true, im: true });
  const repo = new ImRepo(join(m.dir, 'im'));
  const files = join(import.meta.dirname, 'fixtures', 'ingest', 'im', 'data');
  repo.put(Object.fromEntries(['place/test-harbour', PLACE, PERSON, 'building/test-tomb-of-the-hill', 'event/test-gathering-on-the-hill', 'source/test-chronicle'].map((id) => [id, readFileSync(join(files, `${id}.yaml`), 'utf8')])));
  const commit = (expect = 4) => m.write('ingest/im.json', { ...m.json<object>('ingest/im.json'), commit: repo.commit(), expect: { records: expect, within: 0 } });
  commit();
  return { m, repo, commit, run: (...args) => m.ingest(args.length ? args : ['--on', '2026-12-27'], { IM_REPO: repo.dir }) };
}

test('a whole import: the records, the flags, the link on the own place of the museum, the reports; a second run changes nothing', (t) => {
  const { m, run, repo, commit } = museum(t);
  repo.put({ 'person/test-companion': { label: { en: 'Test Companion of the Hill' }, roles: ['companion'], died: { edtf: '0650' }, relations: [rel('died_in', PLACE)], sources: [], status: { review: 'published' } } });
  commit(5);
  const r = run();
  assert.match(r.text, /im: .*records: 5 given, 5 written, 0 removed/);
  assert.deepEqual(m.record('person/test-companion')?.flags, ['no-depiction']);
  assert.deepEqual([m.record('place/test-harbour')?.ext?.im, m.record('place/test-harbour')?.own, m.record('place/test-harbour')?.prov.by], ['place/test-harbour', undefined, 'ingest/places']);
  const p = m.record(PERSON)!;
  assert.deepEqual([p.own, p.ext?.im, p.src[0]?.url], ['im', PERSON, `https://islam.museum/en/${PERSON}/`]);
  assert.ok(!p.rel?.some((e) => e[0] === 'buried_in'), 'the tomb has no record yet');
  assert.match(m.read('ingest/reports/im.md'), /no-depiction: 1[\s\S]*0 record\(s\) are held back, in all steps so far and all lists together/);
  assert.ok(m.has('ingest/reports/im-suggestions.md') || !/differs/.test(r.text));
  const was = m.snapshot();
  assert.match(run().text, /im: nothing new/);
  assert.deepEqual(m.snapshot(), was);
});

// The fixture now ends with routes. The later object still follows the copied records.
function addLaterObject(m: TestMuseum, tomb: { id: string; kind: string; label: string; ext: { wikidata: string }; src: { id: string }[]; imp: number }) {
  const steps = m.json<{ steps: { name: string; stage: string }[] }>('ingest/order.json').steps.filter((s) => s.name !== 'first-objects');
  const routes = steps.findIndex((s) => s.stage === 'routes');
  const at = routes < 0 ? steps.length : routes;
  const later = m.partial('later', [{ rec: tomb }], { all: true, whole: true });
  m.write('ingest/order.json', { steps: [...steps.slice(0, at), later, ...steps.slice(at)] });
}

test('an edge to a number waits, and stands when a later step makes the record; it goes again with that record', (t) => {
  const { m, run } = museum(t);
  run();
  const tomb = { id: 'monument/test-tomb', kind: 'tomb', label: 'Test Tomb', ext: { wikidata: 'Q90000105' }, src: [{ id: 'source/test-book' }], imp: 3 };
  addLaterObject(m, tomb);
  run();
  assert.deepEqual(m.record(PERSON)?.rel?.find((e) => e[0] === 'buried_in'), ['buried_in', 'monument/test-tomb', { s: 0 }]);
  assert.ok(!/wikidata:Q90000105/.test(m.read('ingest/state.json')));
  const was = m.snapshot();
  run();
  assert.deepEqual(m.snapshot(), was);
});

test('a plan shows an edge that a later step of the same plan resolves', (t) => {
  const { m, run } = museum(t);
  addLaterObject(m, { id: 'monument/test-tomb', kind: 'tomb', label: 'Test Tomb', ext: { wikidata: 'Q90000105' }, src: [{ id: 'source/test-book' }], imp: 3 });
  const out = join(m.dir, 'plan');
  assert.equal(run('--plan', '--plan-out', out).code, 0);
  assert.match(readFileSync(join(out, 'records', 'person.jsonl'), 'utf8'), /\["buried_in","monument\/test-tomb",/);
  assert.ok(existsSync(join(out, 'reports', 'im.md')));
});

test('a record that is gone in a newer commit is taken back, and its address leads to its place', (t) => {
  const { m, run, repo, commit } = museum(t);
  run(); m.publish();
  repo.drop('event/test-gathering-on-the-hill'); commit(3);
  assert.match(run().text, /im: .*1 removed/);
  assert.equal(m.has('data/event/im-00.jsonl'), false);
  assert.equal(m.json<{ former: Record<string, string> }>('schema/former.json').former['event/test-gathering-on-the-hill'], PLACE);
});

test('a person of the private lists stays out and is named nowhere; an edge to a listed number is never written down', (t) => {
  const { m, run, repo, commit } = museum(t);
  repo.put({ 'person/test-secret': { label: { en: 'Test Secret Person' }, died: { edtf: '1200' }, external_ids: { wikidata: 'Q999000000004' }, relations: [rel('died_in', PLACE)], sources: [], status: { review: 'published' } },
    'person/test-draft': { label: { en: 'Test Draft' }, external_ids: { wikidata: 'Q999000000001' }, status: { review: 'draft' } },
    'person/test-pupil': { label: { en: 'Test Pupil' }, died: { edtf: '1240' }, relations: [rel('died_in', PLACE), rel('student_of', 'person/test-secret'), rel('student_of', 'person/test-draft')], sources: [], status: { review: 'published' } } });
  commit(6);
  const { text } = run();
  assert.match(text, /the private lists held back 1 record/);
  assert.deepEqual(m.record('person/test-pupil')?.rel, [['died_in', PLACE]]);
  for (const [file, body] of Object.entries(m.snapshot())) assert.ok(!/test-secret|Test Secret|Q99900000000[14]/.test(body), file);
  assert.ok(!/test-secret|Q999000000004/.test(text));
});

test('without an outline, without a clone and without the source the step stops and names what is missing', (t) => {
  const { m, run } = museum(t);
  assert.match(m.ingest(['--on', '2026-12-27'], { IM_REPO: '' }).text, /IM_REPO is not set/);
  rmSync(join(m.root, 'schema', 'geo'), { recursive: true });
  assert.match(run().text, /no outline: schema\/geo\/units-/);
});

test('a restricted name stays on the linked place and out of the generated tie', () => {
  const b = build({
    'place/a': IN,
    'place/b': { ...IN, label: { en: "Martyr's Cemetery" } },
    'person/p': { died: { edtf: '0900' }, relations: [rel('born_in', 'place/a'), rel('buried_in', 'place/b')] },
  }, { canNameInTie: (name) => !name.includes('Martyr') });
  assert.equal(b.rec('person/p')?.tie, 'Born in Test a');
  assert.equal(b.rec('place/b')?.label, "Martyr's Cemetery");
  assert.ok(b.rec('person/p')?.rel?.some((r) => r[0] === 'buried_in' && r[1] === 'place/b'));
});
