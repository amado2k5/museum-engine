// The importer of inscriptions (contracts/inscriptions.md), on made-up editions of Testland. The readers are asked in this process; the joins, the
// country, the stops and the second run with whole imports in a copy of the test museum.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { importer, readPlaceRows, readSettings } from '../tools/ingest/inscriptions.ts';
import { dharmaDate, edhDate, iaphDate, palmyraDate } from '../tools/ingest/lib/inscription-dates.ts';
import { saysNone, scriptOf, stoneParts, translationText } from '../tools/ingest/lib/inscription-text.ts';
import { dharmaLabel, dharmaLicence, DHARMA_LICENCE, edhSpot, factsOf, iaphLicence, readDharma, readEdh, readIaph, readPalmyra, type Stone, type Words } from '../tools/ingest/lib/inscriptions-read.ts';
import type { Rec } from '../tools/ingest/lib/types.ts';
import { readXml } from '../tools/ingest/lib/inscription-xml.ts';
import { termsOf } from '../site/lib/licence.ts';
import { load } from '../site/lib/store.ts';
import { BLOCKED, findBlocked } from '../tools/safety/blocked.ts';
import { dharmaXml, edhRow, harvest, iaphXml, inscriptionsMuseum, palmyraRow, PATHS, SETTINGS, SOURCES, type Cells, type Dharma, type Iaph } from './lib/inscriptions-made.ts';
import { ENGINE, type TestMuseum } from './lib/ingest-museum.ts';

const W = JSON.parse(readFileSync(join(ENGINE, 'schema', 'inscriptions.json'), 'utf8')) as Words;
const edh = (r: Cells): Stone => readEdh(edhRow({ hd_nr: 'HD000001', ...r }), W);
const palmyra = (r: Cells): Stone => readPalmyra(palmyraRow({ PAT_number: '9', ...r }), W)!;
const iaph = (o: Iaph = {}): Stone => readIaph('iAph010002.xml', iaphXml('iAph010002', o), W);
const dharma = (o: Dharma = {}): Stone => readDharma(PATHS.dharma('INSIDENK00001'), readXml(dharmaXml(o)), W);
const fact = (s: Stone, k: string): unknown => factsOf(s).find((f) => f.k === k)?.v;
const listed = (s: Stone, name: RegExp): string[] => s.says.filter(([n]) => name.test(n)).map(([, r]) => r);
const text = (body: string): string[] => stoneParts(readXml(`<div type="edition" xml:lang="grc">${body}</div>`)).map((p) => p.t);
const report = (m: TestMuseum): string => m.read('ingest/reports/inscriptions.md');
const DAY = ['--on', '2026-12-27', '--quick'];
const PORT = { fo_antik: 'Test Port', pl_ancient_loc1: '9003', koordinaten1: '2.0,2.0' };
/** The records and what git keeps of the import, to see that a second run changes nothing. */
const kept = (m: TestMuseum): Record<string, string> => Object.fromEntries(['data/object', 'ingest/ledger', 'ingest/reports'].flatMap((d) => readdirSync(join(m.root, d)).map((f) => [`${d}/${f}`, m.read(`${d}/${f}`)])));

// ---- Palmyra ----------------------------------------------------------------------------------------------------------------------------

test('Palmyra: equal years are a year, two are a span, a century is one, and BCE is counted without a year 0', () => {
  assert.deepEqual(palmyraDate('146', '146'), { start: { y: 146, p: 'year' }, end: { y: 146, p: 'year' } });
  assert.deepEqual(palmyraDate('150', '175').start, { y: 150, p: 'circa' });
  assert.equal(palmyraDate('101', '200').end!.p, 'century');
  assert.deepEqual([palmyraDate('-44', '-32').start!.y, palmyraDate('-44', '-32').end!.y], [-44, -32]);
});
test('Palmyra: a year 0 is a filler: no date, and no words that look like one', () => {
  for (const [a, b] of [['0', '0'], ['0', '200'], ['', '']] as const) { const d = palmyraDate(a, b); assert.equal(d.start, undefined); assert.equal(d.words, undefined); assert.equal(d.why, 'no date in the source'); }
  assert.equal(palmyraDate('200', '100').words, '200 to 100', 'years in the wrong order give no date, and their words stay');
});
test('Palmyra: the number names the record: PAT, else IGLS, else RES; without one there is no record', () => {
  assert.equal(palmyra({}).slug, 'palmyra-pat-9');
  assert.deepEqual(palmyra({}).ext, { pat: '9' });
  const i = readPalmyra(palmyraRow({ IGLS_number: '513', CIS: '4001' }), W)!;
  assert.deepEqual([i.slug, i.ext, fact(i, 'edition')], ['palmyra-igls-513', {}, 'IGLS 513; CIS 4001']);
  assert.equal(readPalmyra(palmyraRow({ RES: '2157' }), W)!.slug, 'palmyra-res-2157');
  assert.equal(readPalmyra(palmyraRow({ CIS: '4001' }), W), undefined);
});
test('Palmyra: "unknown" is no building and no type, and "Graffitti" is no material', () => {
  const s = palmyra({ building_name: 'unknown', object_type: 'unknown', Medium: 'Graffitti', Language: 'GrPal' });
  assert.equal(s.label, 'Greek and Palmyrene inscription, Palmyra (PAT 9)');
  assert.deepEqual([fact(s, 'building'), fact(s, 'object type'), fact(s, 'material')], [undefined, undefined, undefined]);
  assert.deepEqual(listed(s, /no table/), []);
  assert.match(palmyra({ object_type: 'unknown fragment', building_name: 'Test Temple' }).label, /^Fragment with a Greek inscription, Test Temple/);
  assert.deepEqual(listed(palmyra({ Medium: 'Testite' }), /no table/), ['Palmyra, Medium: Testite']);
});
test('Palmyra: a doubt about the spot stays beside the place; another town is no Palmyra', () => {
  assert.deepEqual(palmyra({ secondary_context: 'in the cella' }).spot, { is: 'at' });
  assert.match((palmyra({ secondary_context: 'probably placed in the portico' }).spot as { doubt: string }).doubt, /not sure of the spot: "probably placed in the portico"/);
  assert.match((palmyra({ secondary_context: 'unknown' }).spot as { doubt: string }).doubt, /does not know the spot/);
  assert.equal(fact(palmyra({ secondary_context: 'unknown (brought by a worker)' }), 'place of finding'), undefined);
  assert.equal(palmyra({ secondary_context: 'found in Qaryatein' }).spot.is, 'elsewhere');
});

// ---- EDH --------------------------------------------------------------------------------------------------------------------------------

test('EDH: only a first year is the year; two are a span; a whole century is a century; a year before Christ', () => {
  assert.deepEqual(edhDate('52', ''), { start: { y: 52, p: 'year' }, end: { y: 52, p: 'year' } });
  assert.equal(edhDate('101', '200').start!.p, 'century');
  assert.equal(edhDate('150', '200').start!.p, 'circa');
  assert.equal(edhDate('-27', '').start!.y, -27);
  assert.deepEqual(edhDate('', ''), {});
  assert.deepEqual([edhDate('', '200').start, edhDate('', '200').words, edhDate('200', '100').words], [undefined, 'to 200', '200 to 100']);
});
test('EDH: a minus sign before a dimension says that the stone is broken; a 0 says nothing', () => {
  const s = edh({ hoehe: '-85', breite: '12.5', tiefe: '0' });
  assert.deepEqual([fact(s, 'height, broken'), fact(s, 'height'), fact(s, 'width'), fact(s, 'depth')], [85, undefined, 12.5, undefined]);
});
test('EDH: "bei" is near, "aus" comes from, "inter" lies between, and a "?" stays a doubt', () => {
  assert.deepEqual(edhSpot('Test Port'), { spot: { is: 'at' }, label: 'Test Port' });
  assert.deepEqual(edhSpot('Test Port, bei'), { spot: { is: 'at', doubt: 'near the place, not in it: "Test Port, bei"' }, label: 'near Test Port' });
  assert.deepEqual(edhSpot('Test Port?').spot, { is: 'at', doubt: 'the edition is not sure of the place: "Test Port?"' });
  assert.deepEqual(edhSpot('Test Port, aus').spot, { is: 'from' });
  assert.deepEqual(edhSpot('Test Port - Test Quay, inter'), { spot: { is: 'between', words: 'Test Port - Test Quay, inter' }, label: 'between Test Port and Test Quay' });
  assert.equal(edh({ fo_antik: 'Test Port, bei', i_gattung: 'titsep' }).label, 'Epitaph from near Test Port (HD000001)');
  assert.equal(edh({ fo_modern: 'Testköy' }).label, 'Inscription from Testköy (HD000001)');
  assert.equal(edh({}).label, 'Inscription (HD000001)');
});
test('EDH: a code with a "?" keeps it in the fact and not in the label; a word that is in no table is listed and never written', () => {
  const s = edh({ i_gattung: 'titsep?', denkmaltyp: 'Teststein', material: 'Marmor?' });
  assert.deepEqual([s.label, fact(s, 'type of text'), fact(s, 'material'), fact(s, 'object type')], ['Epitaph (HD000001)', 'epitaph?', 'marble?', undefined]);
  assert.deepEqual(listed(s, /no table/), ['EDH, denkmaltyp: Teststein']);
  assert.ok(!JSON.stringify(factsOf(s)).includes('Teststein'));
  assert.equal(fact(edh({ denkmaltyp: 'constructor' }), 'object type'), undefined);
});
test('EDH: two fields in two scripts are two texts, with every sign of the editor', () => {
  const s = edh({ atext: 'Test[us] / f(ilius) // Τεστ[ος] / ὑ(ιός)' });
  assert.deepEqual(s.texts, [{ role: 'edition', lang: 'la', t: 'Test[us] / f(ilius)' }, { role: 'edition', lang: 'grc', t: 'Τεστ[ος] / ὑ(ιός)' }]);
  assert.equal(edh({ atext: '𐡀𐡁' }).texts[0]!.lang, 'und');
  assert.deepEqual(scriptOf('Τεστος Τεστος ab'), { lang: 'grc', mixed: true });
});
test('EDH: a name that was erased in antiquity stays between its signs, and a fact says what they mean', () => {
  const s = edh({ atext: 'Imp(erator) [[Testus]] / votum' });
  assert.equal(s.texts[0]!.t, 'Imp(erator) [[Testus]] / votum');
  assert.equal(fact(s, 'signs in the text'), 'double square brackets: erased in antiquity');
  assert.deepEqual(listed(s, /erased/), ['HD000001']);
  assert.equal(fact(edh({}), 'signs in the text'), undefined);
});
test('EDH: at most six references; one that names PAT or IGLS 17 is listed as a pair, another volume is not', () => {
  const s = edh({ literatur: 'AE 1, 1.#PAT 9.#IGLS 17, 5.#IGLS 13, 7.#B#C#D' });
  assert.equal(fact(s, 'edition'), 'AE 1, 1.; PAT 9.; IGLS 17, 5.; IGLS 13, 7.; B; C');
  assert.deepEqual(listed(s, /^pairs/), ['HD000001: PAT 9', 'HD000001: IGLS 17, 5']);
});

// ---- The text of the XML ----------------------------------------------------------------------------------------------------------------

test('the signs: lost, abbreviated, not legible, left out by the writer, erased', () => {
  assert.deepEqual(text('<ab>τ<supplied reason="lost">εσ</supplied>τ <expan>υ<ex>ιος</ex></expan> <gap reason="lost"/> <supplied reason="omitted">α</supplied> <del>βγ</del> <unclear>δ</unclear></ab>'), ['τ[εσ]τ υ(ιος) […] ⟨α⟩ [[βγ]] δ']);
  assert.deepEqual(text('<ab><supplied reason="lost" cert="low">εσ</supplied></ab>'), ['[εσ?]']);
});
test('a line ends with " / "; a word that goes on has a "/" without spaces', () => {
  assert.deepEqual(text('<ab><lb n="1"/>ab<lb n="2"/>cd<lb n="3" type="worddiv"/>ef</ab>'), ['ab / cd/ef']);
});
test('the word of the stone stays, also where the editor would write another', () => {
  assert.deepEqual(text('<ab><choice><sic>τεστ</sic><corr>τεστα</corr></choice> <note>a note of the editor</note></ab>'), ['τεστ']);
});
test('two parts of an edition are two texts; a part without a letter is none', () => {
  assert.deepEqual(text('<div type="textpart"><ab>α</ab></div><div type="textpart"><ab><gap/></ab></div><div type="textpart"><ab>β</ab></div>'), ['α', 'β']);
});
test('a translation keeps its paragraphs and loses the notes of the translator', () => {
  assert.equal(translationText(readXml('<div><head>Translation</head><p>One <supplied>two</supplied>.</p><p>Three<note>four</note>.</p></div>')), 'One [two].\nThree.');
});

// ---- IAph -------------------------------------------------------------------------------------------------------------------------------

test('IAph: the words that say there is no translation are none, and a short translation is one', () => {
  for (const t of ['No translation yet (2007)', 'No translation possible..', 'No words discernible.', 'None', 'Not usefully translatable.', '...', 'Νo translation possible.', 'No text', '']) assert.ok(saysNone(t), t);
  for (const t of ['Holy.', 'None shall open this tomb.', 'Nothing is stronger than the test.', 'Perhaps numbers', '[…] of Testos […]', 'No one may bury another here.']) assert.ok(!saysNone(t), t);
  assert.equal(iaph({ translation: 'No translation yet (2007)' }).texts.length, 1);
});
test('IAph: a file without an edition gives a record without a text, and is listed', () => {
  const s = iaph({ edition: ' ', translation: 'None' });
  assert.deepEqual([s.texts, s.label], [[], 'Test stone']);
  assert.deepEqual(listed(s, /without an edition/), ['iAph010002']);
});
test('IAph: one date with its words; two dates, reversed years and a year 0 give none, and their words stay', () => {
  assert.deepEqual(iaphDate([{ from: '-0033', to: '-0001', words: 'Late first century B.C.' }]).start, { y: -33, p: 'circa', note: 'Late first century B.C.' });
  assert.equal(iaphDate([{ from: '0119', to: '0119', exact: 'both', words: 'A.D. 119' }]).start!.p, 'year');
  for (const d of [[{ from: '0101', to: '0200', words: 'A' }, { from: '0301', to: '0400', words: 'B' }], [{ from: '0200', to: '0101', words: 'A; B' }], [{ from: '0000', to: '0100', words: 'A; B' }]]) assert.deepEqual([iaphDate(d).start, iaphDate(d).words], [undefined, 'A; B']);
  assert.deepEqual(iaphDate([{ words: 'Unknown' }]), {});
});
test('IAph: a part of the city is certain; a stray find, a distance and another village are not', () => {
  assert.deepEqual(iaph().spot, { is: 'at' });
  assert.match((iaph({ found: 'Stray find' }).spot as { doubt: string }).doubt, /names no spot: "Stray find"/);
  assert.match((iaph({ found: 'Necropolis, West: 3 km west of the city' }).spot as { doubt: string }).doubt, /not in the city itself/);
  assert.match((iaph({ found: 'Walls, East; later in Karaçasu' }).spot as { doubt: string }).doubt, /names another place too/);
  assert.equal(iaph({ found: 'Neighbouring settlement, Testköy' }).spot.is, 'elsewhere');
});
test('IAph: the licence that a file states is asked, and a file of another number is refused', () => {
  assert.ok(iaphLicence(iaphXml('iAph010002')));
  assert.ok(!iaphLicence(iaphXml('iAph010002', { licence: 'All rights reserved' })));
  assert.throws(() => readIaph('iAph010003.xml', iaphXml('iAph010002'), W), /not that of its file/);
});

// ---- DHARMA -----------------------------------------------------------------------------------------------------------------------------

test('DHARMA: a full day wins, and the Śaka year stays in the note and as a fact', () => {
  const d = dharmaDate('Charter of Testa, 829 Śaka (907-11-18 CE)');
  assert.deepEqual(d.start, { y: 907, m: 11, d: 18, p: 'day', note: '829 Śaka' });
  assert.deepEqual(d.end, d.start);
  assert.equal(d.stone, '829 Śaka');
  assert.equal(dharmaDate('Testa, 829 Śaka (950-11-18 CE)').start, undefined, 'a year and a day that do not agree are no date');
});
test('DHARMA: a century; a Śaka year alone is made a span by the function and never by hand', () => {
  const c = dharmaDate('Testa (ca. 8th c. CE)');
  assert.deepEqual([c.start!.y, c.end!.y, c.start!.p, c.start!.note], [701, 800, 'century', 'ca. 8th c. CE']);
  assert.deepEqual(dharmaDate('Testa [824 Ś]').start, { y: 902, p: 'circa', note: '824 Śaka, which is 902 or 903' });
  assert.deepEqual(dharmaDate('Testa'), {});
});
test('DHARMA: two years of two texts, and "after", give no date; their words stay', () => {
  for (const t of ['Testa 772 and 786 Śaka', 'Testa 802 Śaka; 827 Śaka', 'Testa, in or after 968 Śaka']) { const d = dharmaDate(t); assert.equal(d.start, undefined, t); assert.ok(d.words, t); }
  const s = dharmaDate('Testa, between 1177 and 1208 Śaka');
  assert.deepEqual([s.start!.y, s.end!.y], [1255, 1286]);
});
test('DHARMA: the label loses the number of a list and a bracket with a date, and keeps the others', () => {
  assert.equal(dharmaLabel('N. 24. Testa (829 Śaka, 907-11-18 CE)'), 'Testa');
  assert.equal(dharmaLabel('Stone from Testa (no. 17)'), 'Stone from Testa (no. 17)');
  assert.equal(dharmaLabel('Testa (date lost)'), 'Testa');
});
test('DHARMA: an edition without words has no text; the credit of the edition stands beside each text', () => {
  assert.deepEqual(dharma().texts, [{ role: 'transliteration', lang: 'kaw-Latn', t: 'svasti/testa', by: 'Test Editor' }, { role: 'translation', lang: 'en', t: 'Hail, a test.', by: 'Test Editor' }]);
  for (const e of ['<lb n="1"/>', '<p>Blank.</p>', '<p>Illegible.</p>']) assert.deepEqual(listed(dharma({ edition: e }), /without a text/), ['INSIDENK00001']);
  const side = dharma({ edition: '<p>Blank <lb n="1"/>svasti [[2 letters illegible]]</p>' });
  assert.deepEqual([side.texts[0]!.t, side.signs], ['svasti [[2 letters illegible]]', []], 'brackets that the editor typed are not the mark for erased words');
  assert.equal(dharma({ lang: '' }).texts[0]!.lang, 'und', 'a language that the file does not say is not guessed');
});
test('DHARMA: a translation that the file took from a printed book is not copied, and is listed', () => {
  const s = dharma({ translation: '<div type="translation" xml:lang="nld" source="bib:Test1941_01"><p>Een test.</p></div>' });
  assert.deepEqual(s.texts.map((t) => t.role), ['transliteration']);
  assert.deepEqual(listed(s, /printed book/), ['INSIDENK00001: bib:Test1941_01']);
  assert.equal(dharma({ translation: '<div type="translation" xml:lang="nld"><p>Een test.</p></div>' }).texts[1]!.lang, 'nl');
});
test('DHARMA: the licence of the file is asked', () => {
  assert.equal(dharmaLicence(readXml(dharmaXml())), DHARMA_LICENCE);
  assert.notEqual(dharmaLicence(readXml(dharmaXml({ licence: 'https://creativecommons.org/licenses/by-nc/4.0/' }))), DHARMA_LICENCE);
});

// ---- The two files of the museum --------------------------------------------------------------------------------------------------------

test('the settings: an unknown key, a site without its number and a wrong name stop the step', () => {
  assert.deepEqual(readSettings('{"v":1}'), { off: [], sites: {}, holders: {}, keep: [] });
  assert.throws(() => readSettings(''), /has no ingest\/inscriptions\.json/);
  assert.throws(() => readSettings('{"v":1,"site":{}}'), /unknown key\(s\): site/);
  assert.throws(() => readSettings('{"v":1,"sites":{"iaph2007":{"place":"place/test"}}}'), /"sites": iaph2007 is/);
  assert.throws(() => readSettings('{"v":1,"sites":{"edh":{"place":"place/test","pleiades":"1"}}}'), /no data set about one site/);
  assert.throws(() => readSettings('{"v":1,"off":["nothing"],"keep":["44"],"holders":{"Museum":"place/x"}}'), /"off"[\s\S]*"holders"[\s\S]*"keep"/);
});
test('the table of places: a row without a source is refused', () => {
  assert.deepEqual(readPlaceRows(''), []);
  assert.throws(() => readPlaceRows('{"v":1,"places":[{"words":"Testa","place":"place/test"}]}'), /a place without a source is a guess/);
  assert.equal(readPlaceRows('{"v":1,"places":[{"words":"Testa","place":"out","from":"source/test-book"}]}').length, 1);
});

// ---- Whole imports ----------------------------------------------------------------------------------------------------------------------

test('EDH: a number of Pleiades joins; a number that belongs to no place, a name alone and a modern name do not; the country is asked by the point', (t) => {
  const m = inscriptionsMuseum(t, { settings: { ...SETTINGS, keep: ['HD000009'] }, edh: [
    { hd_nr: 'HD000001', ...PORT, tm_nr: '77' },
    { hd_nr: 'HD000002', ...PORT, fo_antik: 'Test Port, bei', tm_nr: '77' },
    { hd_nr: 'HD000003', fo_antik: 'Test Port', pl_ancient_loc1: '9999', koordinaten1: '2.1,2.1' },
    { hd_nr: 'HD000004', fo_antik: 'Test Quay', koordinaten1: '2.0,3.0' },
    { hd_nr: 'HD000005', fo_modern: 'Test Quay', koordinaten1: '2.0,3.0' },
    { hd_nr: 'HD000006', fo_antik: 'Far Town', pl_ancient_loc1: '9100', koordinaten1: '20.0,20.0' },
    { hd_nr: 'HD000007', fo_antik: 'Coast Town', koordinaten1: '10.02,5.0' },
    { hd_nr: 'HD000008', ...PORT, koordinaten1: '' },
    { hd_nr: 'HD000009', ...PORT, koordinaten1: '30.0,30.0' },
    { hd_nr: 'HD000010', fo_antik: 'Nowhere' },
    { hd_nr: 'HD000011', ...PORT, fo_antik: 'Test Port, aus' },
    { hd_nr: 'HD000012', fo_antik: 'Test Port - Test Quay, inter', pl_ancient_loc1: '9003', koordinaten1: '2.0,2.5' },
  ] });
  const got = m.ingest(DAY);
  const of = (n: number) => m.record(`object/edh-hd${String(n).padStart(6, '0')}`);
  assert.deepEqual(of(1)?.rel, [['found_at', 'place/test-port', { s: 0 }]], got.text);
  assert.equal(of(1)!.geo, undefined, 'the point is not used when the place is joined');
  assert.deepEqual([of(1)!.ext, of(2)!.ext], [{ edh: 'HD000001', trismegistos: '77' }, { edh: 'HD000002', trismegistos: '77' }], 'a number of Trismegistos that stands twice makes no one record of two');
  assert.deepEqual(of(2)!.rel, [['found_at', 'place/test-port', { s: 0, note: 'near the place, not in it: "Test Port, bei"' }]]);
  for (const n of [3, 4, 5, 12]) { assert.equal(of(n)!.rel, undefined, `HD ${n}`); assert.equal(of(n)!.geop, 'approx'); }
  assert.equal(of(6), undefined);
  assert.deepEqual(of(7)!.geo, [10.02, 5]);
  assert.equal(of(8)!.rel!.length, 1);
  assert.deepEqual([of(9)!.rel!.length, of(9)!.geo], [1, undefined]);
  assert.equal(of(10), undefined);
  assert.equal(of(11)!.rel![0]![0], 'from_place');
  const said = report(m);
  assert.match(said, /outside the country of today, by place \(1\)\n\n- Far Town/);
  assert.match(said, /HD000006: Far Town, \d+ km/);
  assert.match(said, /the edition gives them no number \(4\)/);
  assert.match(said, /no place with their number \(1\)\n\n- Test Port \(Pleiades 9999\)/);
});

test('the terms: a record of EDH and of DHARMA is shared alike, one of the table and of IAph is not', (t) => {
  const m = inscriptionsMuseum(t, { edh: [{ hd_nr: 'HD000001', ...PORT }], palmyra: [{ PAT_number: '9' }], iaph: { iAph010001: {} }, dharma: { INSIDENK00001: {} } });
  m.ingest(DAY);
  const base = load(), store = { ...base, byId: new Map([...base.byId, ...SOURCES.map((x) => [x.id, x as unknown as Rec] as const)]) } as unknown as typeof base;
  for (const [id, source, terms] of [['edh-hd000001', 'edh', 'by-sa'], ['palmyra-pat-9', 'palmyra-public-inscriptions', 'by'], ['iaph-010001', 'iaph2007', 'by'], ['dharma-insidenk00001', 'dharma-nusantara', 'by-sa']] as const) {
    const r = m.record(`object/${id}`)!;
    assert.equal(r.src![0]!.id, `source/${source}`);
    assert.equal(termsOf(store, r as never), terms, id);
  }
});

test('IAph and DHARMA: two equal titles get their numbers; the table of places joins by whole words, and a doubt stays', (t) => {
  const m = inscriptionsMuseum(t, {
    iaph: { iAph010002: { title: 'Fragment' }, iAph120034: { title: 'Fragment' }, iAph130001: { title: 'Another' }, iAph140002: { found: 'Neighbouring settlement, Testköy' } },
    dharma: { INSIDENK00001: { title: 'Stone from Testa' }, INSIDENK00002: { title: 'Stone from Testamento' }, INSIDENK00003: { title: 'Plate from Testa or Portus' }, INSIDENK00004: { title: 'Plate said to be from Testa' }, INSIDENK00005: { title: 'Plate from Farland' } },
    places: [{ words: 'Testa', place: 'place/test-port', from: 'source/test-book', loc: 'p. 3' }, { words: 'Portus', place: 'place/test-quay', from: 'source/test-book' }, { words: 'Farland', place: 'out', from: 'source/test-book' }, { words: 'Unused', place: 'out', from: 'source/test-book' }],
  });
  const got = m.ingest(DAY);
  assert.deepEqual(['010002', '120034', '130001'].map((n) => m.record(`object/iaph-${n}`)?.label), ['Fragment (IAph 1.2)', 'Fragment (IAph 12.34)', 'Another'], got.text);
  assert.equal(m.record('object/iaph-140002')!.rel, undefined, 'a stone of another village is not of the site');
  const of = (n: number) => m.record(`object/dharma-insidenk0000${n}`);
  assert.deepEqual(of(1)!.rel, [['found_at', 'place/test-port', { s: 1 }]]);
  assert.deepEqual(of(1)!.src!.map((s) => s.id), ['source/dharma-nusantara', 'source/test-book']);
  assert.equal(of(2)!.rel, undefined, 'a part of a word is not the word');
  assert.equal(of(3)!.rel, undefined, 'two places are none');
  assert.match(JSON.stringify(of(4)!.rel), /the edition is not sure/);
  assert.equal(of(5), undefined);
  assert.match(report(m), /that fit no title\n\n- Unused/);
});

test('a data set without an entry in "sites" is held and named; "off" is respected; archives that wait are named', (t) => {
  const m = inscriptionsMuseum(t, { settings: { v: 1, off: ['edh'] }, edh: [{ hd_nr: 'HD000001', ...PORT }], palmyra: [{ PAT_number: '9' }], dharma: { INSIDENK00001: {} }, outline: false });
  const got = m.ingest(DAY);
  assert.ok(m.record('object/dharma-insidenk00001'), got.text);
  assert.deepEqual([m.record('object/palmyra-pat-9'), m.record('object/edh-hd000001')], [undefined, undefined]);
  assert.match(report(m), /Palmyra: no entry "zenodo:18934260" in "sites"/);
  assert.match(report(m), /EDH: "off" names it/);
});

test('the step stops before it writes: a missing source, wrong terms, a site without its number, no outline', (t) => {
  const stop = (given: Parameters<typeof inscriptionsMuseum>[1], why: RegExp): void => { const m = inscriptionsMuseum(t, given), got = m.ingest(DAY); assert.notEqual(got.code, 0); assert.match(got.text, why); assert.ok(!m.has('ingest/reports/inscriptions.md')); };
  const rows = { palmyra: [{ PAT_number: '9' }] };
  stop({ ...rows, sources: SOURCES.filter((s) => !s.id.includes('palmyra')) }, /has no source\/palmyra-public-inscriptions/);
  stop({ iaph: { iAph010001: {} }, sources: SOURCES.map((s) => (s.id === 'source/iaph2007' ? { ...s, terms: 'CC BY 4.0' } : s)) }, /source\/iaph2007 needs "terms": "CC BY 2\.5"/);
  stop({ ...rows, settings: { v: 1, sites: { 'zenodo:18934260': { place: 'place/test-oasis', pleiades: '1' } } } }, /does not have the Pleiades number 1/);
  stop({ ...rows, settings: { v: 1, sites: { 'zenodo:18934260': { place: 'place/test-none', pleiades: '1' } } } }, /the museum has no place\/test-none/);
  stop({ edh: [{ hd_nr: 'HD000001', ...PORT }], outline: false }, /no shape of the country/);
});

test('a closed licence in the line is not read, and one bad file does not stop the others', (t) => {
  const m = inscriptionsMuseum(t, { edh: [{ hd_nr: 'HD000001', ...PORT }], lines: { edh: { license: 'CC BY-NC 4.0', license_class: 'cc-by-nc' } }, iaph: { iAph010001: {}, iAph010002: { licence: 'All rights reserved' } } });
  const got = m.ingest(DAY);
  assert.equal(m.record('object/edh-hd000001'), undefined);
  assert.ok(m.record('object/iaph-010001'), got.text);
  assert.equal(m.record('object/iaph-010002'), undefined);
  assert.match(report(m), /iAph010002\.xml: it does not state the licence/);
});

test('a person joins only by the number that the edition gives, when the name stands in the row', (t) => {
  const person = readdirSync(join(ENGINE, 'fixture/data/person')).filter((f) => !f.startsWith('im-')).flatMap((f) => readFileSync(join(ENGINE, 'fixture/data/person', f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { id: string; label: string; ext?: { wikidata?: string } })).find((p) => p.ext?.wikidata)!;
  const uri = `https://www.wikidata.org/wiki/${person.ext!.wikidata}`;
  const m = inscriptionsMuseum(t, { edh: [{ hd_nr: 'HD000001', ...PORT, atext: person.label, people_uris: uri }, { hd_nr: 'HD000002', ...PORT, atext: 'nemo', fo_modern: person.label, people_uris: uri }] });
  const got = m.ingest(DAY);
  assert.deepEqual(m.record('object/edh-hd000001')?.rel?.[1], ['features', person.id, { s: 0 }], got.text);
  assert.equal(m.record('object/edh-hd000002')!.rel!.length, 1);
});

test('a row with an entry of the list is held back at the door, and no file of the museum says it', (t) => {
  const at = BLOCKED.findIndex((b) => findBlocked(b.label).length > 0), name = BLOCKED[at]!.label;
  const m = inscriptionsMuseum(t, { edh: [{ hd_nr: 'HD000001', fo_antik: name, koordinaten1: '2.0,2.0' }, { hd_nr: 'HD000002', ...PORT }] });
  const got = m.ingest([...DAY, '--blocked-report', m.out]);
  assert.equal(m.record('object/edh-hd000001'), undefined);
  assert.ok(m.record('object/edh-hd000002'), 'the other row came in');
  assert.ok(!got.text.includes(name), 'the screen');
  for (const [f, s] of Object.entries(kept(m))) assert.ok(!s.includes(name), f);
  assert.ok(existsSync(m.out) && !readFileSync(m.out, 'utf8').includes(name));
});

test('a second run changes nothing; a row that is gone takes its record away; a file that is away stops the step', (t) => {
  const rows = [{ hd_nr: 'HD000001', ...PORT }, { hd_nr: 'HD000002', ...PORT }];
  const m = inscriptionsMuseum(t, { edh: rows, dharma: { INSIDENK00001: {} } });
  m.ingest(DAY);
  const first = kept(m);
  assert.match(m.ingest(DAY).text, /inscriptions: nothing new/);
  assert.deepEqual(kept(m), first);
  // Also when the step runs in full again.
  m.write('ingest/inscription-places.json', { v: 1, places: [] });
  assert.doesNotMatch(m.ingest(DAY).text, /inscriptions: nothing new/);
  assert.deepEqual(kept(m), first);
  m.publish();
  harvest(m, { edh: rows.slice(0, 1), dharma: { INSIDENK00001: {} } });
  m.ingest(DAY);
  assert.ok(m.record('object/edh-hd000001'));
  assert.equal(m.record('object/edh-hd000002'), undefined);
  const file = join(m.raw, PATHS.edh), before = kept(m);
  writeFileSync(`${file}.away`, ''); renameSync(file, `${file}.away`);
  m.write('ingest/inscription-places.json', { v: 1, places: [{ words: 'Testa', place: 'place/test-port', from: 'source/test-book' }] });
  const got = m.ingest(DAY);
  assert.notEqual(got.code, 0);
  assert.match(got.text, /its file is away/);
  assert.deepEqual(kept(m), before);
});

test('the importer says what it reads, so that a new row starts it', () => { assert.equal(typeof importer.inputs, 'function'); assert.equal(importer.v, 1); });
