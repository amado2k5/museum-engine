import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { CLASS_TABLE, classOfLine, closes, linkOnly, mayCopy } from '../tools/ingest/lib/licence-class.ts';
import { noteFaults, sheetBox, type MapRules } from '../tools/ingest/lib/map-notes.ts';
import type { Licence } from '../tools/ingest/lib/licence.ts';
import { ENGINE } from '../tools/lib/paths.ts';
import { schema } from '../tools/lib/schema.ts';

const NOTICE = (JSON.parse(readFileSync(join(ENGINE, 'schema', 'copernicus-notice.json'), 'utf8')) as { notice: string }).notice;

const of = (license_class: string, license: string, law = true) => classOfLine({ license, license_class }, undefined, law);
const reads = (cls: string) => (): Licence => ({ cls, copy: true, version: '1.0' });

test('every class that the table gives is a class of the engine, and only an open one is copied', () => {
  const classes = schema('licences').classes as Record<string, { copy: boolean }>;
  for (const [name, row] of Object.entries(CLASS_TABLE.classes)) {
    assert.ok(classes[row.engine], `${name} gives ${row.engine}`);
    if (row.copied === 'yes') assert.ok(classes[row.engine]!.copy, name);
    if (row.copied === 'no') assert.ok(!classes[row.engine]!.copy, name);
  }
});

test('the classes of the harvest map as the contract says', () => {
  const rows: [string, string, string, string][] = [
    ['cc0', 'CC0 1.0 (The Met Open Access, isPublicDomain=true)', 'cc0', 'yes'],
    ['pd', 'Public domain (published before 1931; US)', 'pd', 'yes'],
    ['pdm', 'Public Domain Mark 1.0 (https://creativecommons.org/publicdomain/mark/1.0/)', 'pd', 'yes'],
    ['cc-by', 'Attribution 4.0 International (CC BY 4.0)', 'cc-by', 'yes'],
    ['cc-by-sa', 'CC BY-SA 4.0', 'cc-by-sa', 'yes'],
    ['us-gov', 'Public domain (US government work; made by a test bureau)', 'us-gov', 'yes'],
    ['official', 'Official document, excluded from protection by the law of Testland, Art. 8', 'official', 'yes'],
    ['official', 'Official text of a law', 'official', 'yes'],
    ['odbl', 'ODbL 1.0 (OpenStreetMap contributors)', 'odbl', 'data'],
    ['copernicus', `Copernicus DEM GLO-30 licence (free, with attribution; required credit: '${NOTICE}')`, 'copernicus', 'data'],
    ['read-only', 'Edition may be in copyright: read and cite only, never republish', 'link-only', 'no'],
    ['unknown', 'metadata: open API (facts); image: not saved', 'link-only', 'no'],
  ];
  for (const [cls, statement, engine, copied] of rows) {
    const v = of(cls, statement);
    assert.deepEqual([v.cls, v.copied, v.look], [engine, copied, undefined], `${cls}: ${statement}`);
  }
  assert.deepEqual([of('ofl', 'SIL Open Font License 1.1').copied, of('ofl', 'OFL 1.1').copied, of('withdrawn', '').cls], ['fonts', 'fonts', 'withdrawn']);
  // The reader has no word for these two licences: a doubt or a restriction beside the name still stops the line.
  for (const s of ['Copernicus DEM licence, status unknown', 'Copernicus DEM licence, non-commercial use only', 'Maybe the Copernicus licence']) assert.ok(of('copernicus', s).look, s);
});

test('where the class and the statement differ nothing is copied, and a person looks', () => {
  for (const [cls, statement] of [
    ['cc0', 'CC BY 4.0'], ['pd', 'CC BY-SA 4.0 (terms of use for the transcription); underlying text public domain, published 1890'], ['cc-by', 'CC BY-NC 4.0'], ['cc-by', 'CC BY-SA 4.0'],
    ['unknown', 'CC0 1.0'], ['odbl', 'CC BY 4.0'],
  ] as const) { const v = of(cls, statement); assert.equal(v.copied, 'no', statement); assert.ok(v.look, statement); }
});

test('the public domain needs its reason, a licence its version, an official text its law, and a class its row', () => {
  assert.match(of('pd', 'Public domain').look!, /does not name the reason/);
  assert.match(of('cc-by', 'CC BY').look!, /version/);
  assert.match(of('us-gov', 'Public domain (a library says so)').look!, /government of the United States/);
  assert.match(of('official', 'Official document, excluded from protection by the law of Testland', false).look!, /names no law/);
  assert.match(of('toString', 'CC0 1.0').look!, /is not in/);
  assert.match(of('another', 'CC0 1.0').look!, /is not in/);
});

test('"no known restrictions" is no licence in any class', () => {
  for (const cls of ['pd', 'pdm', 'cc0', 'unknown', 'nkcr']) for (const s of ['No known copyright restrictions', 'No restrictions', 'no known restrictions on publication, 1920']) {
    const v = of(cls, s);
    assert.deepEqual([v.cls, v.copied, Boolean(v.look)], ['no-known-restrictions', 'no', true], `${cls}: ${s}`);
  }
});

test('a statement that closes the work is never open, in any language, whatever the class says', () => {
  for (const s of ['All rights reserved', 'In copyright', 'Non-commercial use only', 'no derivatives', 'Tous droits réservés', "Pas d'utilisation commerciale", 'Alle Rechte vorbehalten', 'nicht-kommerziell',
    'Todos los derechos reservados', 'Tutti i diritti riservati', 'Tüm hakları saklıdır', 'Ticari olmayan kullanım', 'Hak cipta dilindungi undang-undang', 'NonKomersial', 'جميع الحقوق محفوظة', 'غير تجاري', 'تمامی حقوق محفوظ است', 'جملہ حقوق محفوظ ہیں']) {
    assert.ok(closes(s), s);
    assert.equal(classOfLine({ license_class: 'cc0', license: `CC0 1.0. ${s}` }, reads('cc0')).copied, 'no', s);
  }
  for (const s of ['Not in copyright', 'CC BY 4.0', 'NYU has researched copyright requirements']) assert.ok(!closes(s), s);
});

test('a statement that names data and pictures apart: what it says of the data opens no picture', () => {
  for (const s of ['CC0 1.0 (data); images: contact the museum', 'Data CC0 1.0; images: contact the museum', 'CC0 1.0 for data. Photographs are available by request', 'CC0 1.0 (dataset)']) {
    const v = of('cc0', s);
    assert.deepEqual([mayCopy(v, 'picture'), mayCopy(v, 'data')], [false, true], s);
  }
  for (const s of ['CC0 1.0 (data); images: CC0 1.0', 'Data and images: CC0 1.0', 'CC0 1.0 (Open Access data)', 'CC0 1.0 (open data); photograph by A. Person']) assert.ok(mayCopy(of('cc0', s), 'picture'), s);
});

test('data is no picture, and a typeface is nothing else', () => {
  const verdict = (copied: 'yes' | 'data' | 'fonts' | 'no', look?: string) => ({ cls: 'x', copied, ...(look ? { look } : {}) });
  assert.deepEqual((['picture', 'text', 'data', 'font'] as const).map((u) => mayCopy(verdict('yes'), u)), [true, true, true, false]);
  assert.deepEqual((['picture', 'text', 'data', 'font'] as const).map((u) => mayCopy(verdict('data'), u)), [false, false, true, false]);
  assert.deepEqual((['picture', 'text', 'data', 'font'] as const).map((u) => mayCopy(verdict('fonts'), u)), [false, false, false, true]);
  assert.ok(!mayCopy(verdict('yes', 'a doubt'), 'picture'));
});

test('the closed forms of every language stop a line, in every way to write the letters', () => {
  for (const s of ['kommerzielle Nutzung nicht gestattet', 'Bearbeitung nicht erlaubt', 'Bütün hakları saklıdır', 'BÜTÜN HAKLARI SAKLIDIR', 'TİCARİ OLMAYAN', 'TICARI OLMAYAN', 'ticarî olmayan', 'Ticari kullanım yasaktır', 'حقوق الطبع محفوظة', 'حُقُوقُ الطَّبْعِ مَحْفُوظَة', 'حقـــوق الطبع محفوظة',
    'Tidak untuk tujuan komersial', 'Dilindungi hak cipta', "Interdiction d'usage commercial", 'Interdiction d\u2019usage commercial', 'Prohibido el uso comercial', 'uso comercial prohibido', 'Uso commerciale vietato', 'Uso comercial proibido', 'commercieel gebruik niet toegestaan', 'استفاده تجاری ممنوع است', 'تجارتی استعمال ممنوع ہے', 'Commercial use is not permitted']) {
    const v = of('cc-by', `CC BY 4.0. ${s}`);
    assert.equal(v.copied, 'no', s);
    assert.ok(v.look, s);
  }
  for (const s of ['CC BY 4.0', 'CC BY 4.0, commercial use allowed', 'CC BY 4.0. Kommerzielle Nutzung gestattet', '© Test Name, CC BY 4.0']) assert.equal(of('cc-by', s).copied, 'yes', s);
});

test('"no known restrictions" is no licence in any language', () => {
  for (const s of ['Keine bekannten Urheberrechtsbeschränkungen', 'Keine bekannten Einschränkungen', 'Bilinen bir telif hakkı kısıtlaması yoktur', 'لا توجد قيود معروفة', 'Tidak ada pembatasan hak cipta yang diketahui', 'Aucune restriction connue', 'Sin restricciones conocidas']) {
    const v = of('pd', `Public domain, published 1890. ${s}`);
    assert.deepEqual([v.cls, v.copied], ['no-known-restrictions', 'no'], s);
  }
});

test('a statement on the metadata, the data or the record lets no picture through, and an open licence beside a © does', () => {
  const open = [['cc0', 'CC0 metadata; image © 2015 The Museum'], ['cc0', 'CC0 1.0 for the data'], ['cc0', 'CC0 1.0 (Metadaten)'], ['cc0', 'CC0 1.0 pour les métadonnées'], ['cc0', 'CC0 1.0, metadatos'], ['cc0', 'CC0 1.0, üstveri'], ['cc0', 'CC0 1.0, metadata saja'], ['cc0', 'CC0 1.0، البيانات الوصفية'], ['cc0', 'This record is CC0 1.0']] as const;
  for (const [cls, s] of open) assert.ok(!mayCopy(of(cls, s), 'picture'), s);
  assert.ok(mayCopy(of('cc0', 'CC0 1.0 for the data'), 'data'));
  assert.ok(mayCopy(of('cc-by-sa', '© Test Name, CC BY-SA 4.0'), 'picture'));
  assert.ok(mayCopy(of('cc0', 'CC0 1.0 (Open Data of a test museum)'), 'picture'));
});

test('a negation refuses, and an address or a number is no reason', () => {
  for (const [cls, s] of [['us-gov', 'Not a work of the U.S. Government'], ['us-gov', 'Public domain; not a work of the U.S. Government'], ['us-gov', 'Public domain, never a work of the United States Government'], ['pd', 'nicht gemeinfrei; public domain in the US, published 1950'], ['pd', 'not in the public domain, published 1950'], ['cc0', 'CC0 1.0 requested; not in the public domain'], ['pd', "n'est pas dans le domaine public, 1950"], ['pd', 'nicht gemeinfrei, published 1950']] as const) assert.equal(of(cls, s).copied, 'no', s);
  assert.equal(of('pd', 'Public domain: not in copyright, published 1890').copied, 'yes');
  for (const s of ['Public domain', 'Public domain https://collection.example/published/1900', 'Public domain 1234567', 'https://collection.example/publicdomain/', 'Public domain 1900']) {
    const v = of('pd', s);
    assert.equal(v.copied, 'no', s);
    assert.ok(v.look, s);
  }
});

// The founder's decision of 26 December 2026: some bodies of the United Nations use non-commercial licences, so "CC BY-IGO" names no licence.
const BARE_IGO = ['CC BY-IGO', 'CC-BY-IGO', 'CC BY IGO', 'cc-by-igo', 'IGO licence', 'IGO license', 'CC BY-SA IGO', 'Creative Commons Attribution IGO',
  'Creative Commons Attribution for Intergovernmental Organisations (CC BY-IGO) (cc-by-igo); HDX dataset cod-ab-tst, source: a test office',
  'CC BY-IGO; HDX dataset of 3.0 million rows', 'CC BY-IGO, table version 4.0', 'CC BY-IGO; background map CC BY 4.0', 'CC BY-IGO; pictures CC BY-SA 3.0 IGO'];

test('"CC BY-IGO" without a version gives facts and a link, under a reason of its own', () => {
  for (const s of BARE_IGO) for (const cls of ['cc-by', 'cc-by-sa', 'unknown']) {
    const v = of(cls, s);
    assert.deepEqual([v.cls, v.copied, v.version, v.sort, v.look], ['link-only', 'no', undefined, 'IGO licence without a version', undefined], `${cls}: ${s}`);
    assert.ok(linkOnly({ license_class: cls }, v), s);
    for (const use of ['picture', 'text', 'data', 'font'] as const) assert.ok(!mayCopy(v, use), s);
  }
  // Any other class says something else than its statement: a person looks.
  assert.match(of('cc0', 'CC BY-IGO').look!, /reads "unknown"/);
  assert.ok(!linkOnly({ license_class: 'cc-by' }, of('cc-by', 'CC BY')), 'another line of the class cc-by is not link-only');
});

test('a licence for intergovernmental organisations that is named in full is open, and one with NC or ND never', () => {
  for (const [s, version] of [['CC BY 3.0 IGO', '3.0'], ['CC-BY-3.0-IGO', '3.0'], ['Creative Commons Attribution 3.0 IGO', '3.0'], ['CC BY 4.0 IGO', '4.0'], ['Creative Commons Attribution 4.0 IGO', '4.0'],
    ['Creative Commons Attribution 3.0 Intergovernmental Organisations', '3.0'], ['CC BY-IGO, https://creativecommons.org/licenses/by/3.0/igo/', '3.0'], ['https://creativecommons.org/licenses/by/3.0/igo/legalcode', '3.0'],
    ['Table version 1.2, CC BY 3.0 IGO', '3.0'], ['Photo Igo Test, CC BY 4.0', '4.0']] as const) {
    const v = of('cc-by', s);
    assert.deepEqual([v.cls, v.copied, v.version, v.look], ['cc-by', 'yes', version, undefined], s);
  }
  assert.deepEqual([of('cc-by-sa', 'CC BY-SA 3.0 IGO').copied, of('cc-by-sa', 'CC BY-SA 3.0 igo').version], ['yes', '3.0']);
  for (const s of ['CC BY-NC-SA 3.0 IGO', 'CC BY-NC 3.0 IGO', 'CC BY-ND 3.0 IGO', 'CC BY-NC-IGO', 'CC BY-NC-ND 3.0 IGO', 'CC BY-IGO, non-commercial use only', 'https://creativecommons.org/licenses/by-nc-sa/3.0/igo/']) {
    const v = of('cc-by', s);
    assert.equal(v.copied, 'no', s);
    assert.ok(v.look, s);
    assert.notEqual(v.sort, 'IGO licence without a version', s);
    assert.ok(!linkOnly({ license_class: 'cc-by' }, v), s);
  }
});

// The notice that Copernicus asks for has the words "all rights reserved" (contracts/maps.md, section 3.0).
const COPERNICUS = (notice: string, after = '') => `Copernicus DEM GLO-30 licence (free of charge, worldwide, any use incl. commercial and derivatives; required credit: '${notice}'); copy on the AWS Open Data Registry bucket copernicus-dem-30m${after}`;

test('the exact notice of Copernicus passes, as data and never as a picture', () => {
  assert.equal(NOTICE, '© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved');
  const v = of('copernicus', COPERNICUS(NOTICE));
  assert.deepEqual([v.cls, v.copied, v.look], ['copernicus', 'data', undefined]);
  assert.deepEqual((['picture', 'text', 'data', 'font'] as const).map((u) => mayCopy(v, u)), [false, false, true, false]);
});

test('the notice of Copernicus with one word changed, or without it, is held', () => {
  for (const s of [NOTICE.replace('2014-2018', '2017-2018'), NOTICE.replace('DLR e.V.', 'DLR'), NOTICE.replace('all rights', 'All rights'), NOTICE.replace('; ', ', '), 'with attribution']) {
    const v = of('copernicus', COPERNICUS(s));
    assert.deepEqual([v.copied, v.look], ['no', 'the notice of Copernicus is missing or changed'], s);
  }
});

test('the exact notice of Copernicus closes the file in every other class', () => {
  for (const [cls, s] of [['cc-by', 'CC BY 4.0'], ['pd', 'Public domain, published 1890'], ['cc0', 'CC0 1.0']] as const) {
    assert.equal(of(cls, s).copied, 'yes', s);
    assert.equal(of(cls, `${s}; ${NOTICE}`).sort, 'the statement closes the work', cls);
  }
});

// Since the reader holds every line that names commercial use without clear words, "incl. commercial" beside "required credit" would hold all squares.
test('the words of the Copernicus lines on their use are read letter for letter, once, and in this class alone', () => {
  const USE = 'any use incl. commercial and derivatives';
  assert.ok(COPERNICUS(NOTICE).includes(USE));
  for (const s of [COPERNICUS(NOTICE).replace(USE, 'any use excl. commercial and derivatives'), COPERNICUS(NOTICE).replace(USE, 'any non-commercial use'), COPERNICUS(NOTICE, `; ${USE}`)]) assert.equal(of('copernicus', s).copied, 'no', s);
  assert.equal(of('cc-by', `CC BY 4.0 (${USE}; required credit: 'a')`).copied, 'no');
});

test('beside the notice of Copernicus every word counts as before', () => {
  for (const after of ['. All rights reserved', `. ${NOTICE}`, '; non-commercial use only', ', status unknown']) {
    const v = of('copernicus', COPERNICUS(NOTICE, after));
    assert.equal(v.copied, 'no', after);
    assert.ok(v.look, after);
  }
  assert.ok(of('copernicus', `${NOTICE} Copernicus DEM licence`).look, 'the statement begins with the name of the licence');
});

// The scans of printed maps of the University of Texas (contracts/maps.md, section 7a). The lines are made up; the library's words are its own.
const LIBRARY = "Public domain (University of Texas Libraries, Perry-Castañeda Library Map Collection FAQ: 'Most of the maps scanned ... are in the public domain. No permissions are needed to copy them'; this map is not marked as copyrighted; credit 'University of Texas Libraries')";
const scan = (maker: string, series = 'test-100k', license_class = 'us-gov', source = 'pcl-maps') => classOfLine({ source, local_path: `maps/pcl/${series}/sheet_1.jpg`, license_class, license: `${LIBRARY}. ${maker}` });
const AMS = 'Producer: U.S. Army Map Service, Series T1, Test 1:100,000, 1950 (U.S. government work).';

test('a scan whose maker is an agency of the United States is accepted, for each of the ten', () => {
  const { agencies } = JSON.parse(readFileSync(join(ENGINE, 'schema', 'pcl-maps.json'), 'utf8')) as { agencies: string[] };
  assert.equal(agencies.length, 10);
  for (const a of agencies) assert.deepEqual(scan(`Producer: ${a}, Test 1:100,000, 1950 (U.S. government work).`), { cls: 'us-gov', copied: 'yes' }, a);
  assert.ok(mayCopy(scan(AMS), 'picture'));
});

test('a scan that fails one of the five tests is held, with that test as the reason', () => {
  const rows: [string, ReturnType<typeof scan>, RegExp][] = [
    ['the class pd', scan(AMS, 'test-100k', 'pd'), /the class is "pd"/],
    ['historical', scan(AMS, 'historical'), /"historical" waits/],
    ['no producer', scan('U.S. Army Map Service, Test 1:100,000 (U.S. government work).'), /does not say who made the map/],
    ['a producer before the credit alone', classOfLine({ source: 'pcl-maps', local_path: 'maps/pcl/test-100k/a.jpg', license_class: 'us-gov', license: `Producer: CIA. ${LIBRARY}.` }), /does not say who made the map/],
    ['another agency', scan('Producer: U.S. Test Survey (U.S. government work).'), /no agency of the United States of the list/],
    ['CIA inside another word', scan('Producer: SOCIAL and CIAO Maps (U.S. government work).'), /no agency of the United States of the list/],
    ['an agency before "Producer:"', scan('Copy of the CIA. Producer: Test House, London.'), /no agency of the United States of the list/],
    ['reproduced', scan('Producer: Test Survey, as reproduced by the U.S. Army Map Service.'), /"reproduced by"/],
    ['closing words', scan(`${AMS} All rights reserved.`), /closes the map/],
    ['no folder of a series', classOfLine({ source: 'pcl-maps', local_path: 'maps/other/a.jpg', license_class: 'us-gov', license: `${LIBRARY}. ${AMS}` }), /does not lie in a folder of a series/],
  ];
  for (const s of ['turkey-200k-k511', 'turkey-800k', 'imw-1m']) rows.push([s, scan(AMS, s), new RegExp(`"${s}" is closed`)]);
  for (const [what, v, why] of rows) {
    assert.equal(v.copied, 'no', what);
    assert.match(v.look ?? '', why, what);
    assert.ok(!mayCopy(v, 'picture'), what);
  }
});

test('the guard is for the source pcl-maps alone, and leaves the class read-only as it is', () => {
  assert.ok(scan(AMS, 'test-100k', 'us-gov', 'another-library').look);
  assert.equal(of('us-gov', `${LIBRARY}. ${AMS}`).copied, 'no', 'a line without a source');
  const v = classOfLine({ source: 'pcl-maps', local_path: 'maps/pcl/historical/a.jpg', license_class: 'read-only', license: "read-only (producer's copyright status unclear, kept to read and cite). Producer: Test Office, 1970." });
  assert.deepEqual([v.cls, v.copied, v.look], ['link-only', 'no', undefined]);
});

// ---- The findings of the second reader of E-09 (27 December 2026) ---------------------------------------------
test('a scan passes only when its whole line is the statement of the library, the agency, a title and "U.S. government work"', () => {
  for (const maker of [
    'Producer: U.S. Army Map Service, Test 1:100,000, 1950 (U.S. government work), CC BY-NC 4.0.',
    'Producer: U.S. Army Map Service, Test, CC BY-SA, 1950 (U.S. government work).',
    'Producer: U.S. Army Map Service, Test, 1950, licence unknown (U.S. government work).',
    'Producer: U.S. Army Map Service, Test, © Test House, 1950 (U.S. government work).',
    'Producer: U.S. Army Map Service, Test, 1950 (U.S. government work). Copyright Test House, London.',
    'Producer: Test House, London; distributed by the U.S. Army Map Service, 1950 (U.S. government work).',
    'Producer: Test Survey for the U.S. Army Map Service, 1950 (U.S. government work).',
    'Producer: U.S. Army Map Service, from a map of the Test Survey, 1950 (U.S. government work).',
    'Producer: U.S. Army Map Service, Test, 1950 (no U.S. government work).',
    'Producer: U.S. Army Map Service, Test, 1950.',
    'Test 1950. Producer: U.S. Army Map Service, Test, 1950 (U.S. government work).',
  ]) {
    const v = scan(maker);
    assert.equal(v.copied, 'no', maker);
    assert.ok(v.look, maker);
  }
  const other = classOfLine({ source: 'pcl-maps', local_path: 'maps/pcl/test-100k/a.jpg', license_class: 'us-gov', license: `Licence unknown (University of Texas Libraries; credit 'University of Texas Libraries'). ${AMS}` });
  assert.match(other.look ?? '', /statement of the library is not the one/);
  for (const good of [
    'Producer: U.S. Army Map Service / Defense Mapping Agency, Test 1:50,000, 1942- (U.S. government work). Sheet H-10 I.',
    'Producer: CIA (U.S. government work), 1990.'.replace(' (U.S. government work), 1990', ', Test, 1990 (U.S. government work)'),
  ]) assert.ok(mayCopy(scan(good), 'picture'), good);
});

test('"any use" of Copernicus counts as the whole statement on use, and never inside another sentence', () => {
  const line = (use: string, set = 'GLO-30'): string => `Copernicus DEM ${set} licence (${use}; required credit: '${NOTICE}')`;
  const all = 'free of charge, worldwide, any use incl. commercial and derivatives';
  assert.equal(of('copernicus', line(all)).copied, 'data');
  assert.equal(of('copernicus', `${line(all)}; copy on the AWS Open Data Registry bucket copernicus-dem-30m`).copied, 'data');
  for (const use of ['any use incl. commercial and derivatives is prohibited', 'not any use incl. commercial and derivatives', 'it is not true that any use incl. commercial and derivatives is allowed', 'free of charge, many use incl. commercial and derivatives', `${all}, except in Testland`, 'any use is prohibited', 'free of charge, any use but the sale', 'free, with attribution, not in Testland']) assert.equal(of('copernicus', line(use)).copied, 'no', use);
  assert.equal(of('copernicus', line(all, 'EEA-10')).copied, 'no', 'another set has another licence');
});

// ---- The notes on printed maps (contracts/maps.md, section 7b) ------------------------------------------------
const RULES = { country: 'testland', lands: [{ id: 'east-test', name: 'East Test', words: ['east test'], box: [36, 32, 36.6, 33.5], states: ['testland'] }], notes: [] } as MapRules;
const seen = (path: string, maker: string, rules: Partial<MapRules> = {}) => classOfLine({ source: 'pcl-maps', local_path: `maps/pcl/${path}`, license_class: 'us-gov', license: `${LIBRARY}. Producer: ${maker} (U.S. government work).` }, undefined, undefined, undefined, () => ({ ...RULES, ...rules }));

test('a scan that shows a disputed border waits for the note of the museum, and then carries it', () => {
  const shows: [string, string][] = [
    ['test-100k/east_test_1950.jpg', 'CIA, Test, 1950'], ['test-100k/a.jpg', 'CIA, East Test, 1950'], ['country/testland_1990.jpg', 'CIA, Testland, 1990'], ['test-100k/index_map.jpg', 'CIA, Test 1:100,000, 1950'],
    ['test-jog/txu-oclc-1-ni37-9.jpg', 'Defense Mapping Agency, Joint Operations Graphic 1:250,000, 1980'], ['test-onc/a.jpg', 'Defense Mapping Agency, Test 1:1,000,000, 1980'],
  ];
  for (const [path, maker] of shows) {
    const v = seen(path, maker);
    assert.equal(v.copied, 'no', path);
    assert.match(v.look ?? '', /shows East Test, where a border is disputed: it waits for the note/, path);
    const noted = seen(path, maker, { notes: [{ land: 'east-test', note: 'A made-up note on the line.' }] });
    assert.deepEqual([noted.copied, noted.note], ['yes', 'A made-up note on the line.'], path);
  }
  for (const [path, maker] of [['test-100k/b_1950.jpg', 'CIA, Test 1:100,000, 1950'], ['test-jog/ni36-1.jpg', 'Defense Mapping Agency, Joint Operations Graphic 1:250,000, 1980']] as const) assert.deepEqual([seen(path, maker).copied, seen(path, maker).note], ['yes', undefined], path);
  assert.equal(seen('country/testland_1990.jpg', 'CIA, Testland, 1990', { country: 'otherland' }).copied, 'yes', 'the land of another museum');
});

test('a scan with a doubtful date waits for a note on that map alone', () => {
  const doubtful: [string, string][] = [['test-100k/a.jpg', 'CIA, Test'], ['test-100k/a.jpg', 'CIA, Test, undated, 1950'], ['test-100k/a.jpg', 'CIA, Test, circa 1950'], ['test-100k/a.jpg', 'CIA, Test, 1950?'], ['test-100k/a_1991.jpg', 'CIA, Test, 1992']];
  for (const [path, maker] of doubtful) {
    assert.match(seen(path, maker).look ?? '', /its date is doubtful/, maker);
    assert.match(seen(path, maker, { notes: [{ land: 'east-test', note: 'A made-up note on the line.' }] }).look ?? '', /its date is doubtful/, maker);
    assert.equal(seen(path, maker, { notes: [{ map: `maps/pcl/${path}`, note: 'The date of this made-up map is not known.' }] }).note, 'The date of this made-up map is not known.');
  }
  for (const [path, maker] of [['test-100k/a_1954.jpg', 'CIA, Test 1:50,000, 1942-'], ['test-100k/a_1954.jpg', 'CIA, Test, 1950-1960'], ['test-100k/a_1954.jpg', 'CIA, Test']] as const) assert.equal(seen(path, maker).copied, 'yes', maker);
});

test('the rows of the notes and of the lands are read strictly, and the list of the engine is whole', () => {
  const { lands } = JSON.parse(readFileSync(join(ENGINE, 'schema', 'disputed-borders.json'), 'utf8')) as Pick<MapRules, 'lands'>;
  assert.deepEqual(noteFaults({ lands, notes: [] }), []);
  for (const id of ['golan', 'western-sahara', 'kashmir', 'halaib', 'abyei', 'hatay', 'papua']) assert.ok(lands.some((l) => l.id === id), id);
  const note = 'A made-up note on the line.';
  for (const [notes, why] of [[[{ land: 'nowhere', note }], /is no land of the table/], [[{ note }], /for a "land" or for a "map"/], [[{ land: 'golan', map: 'maps/pcl/a.jpg', note }], /for one of them/], [[{ land: 'golan', note: 'short' }], /is no sentence/], [[{ land: 'golan', note }, { land: 'golan', note }], /has two notes/]] as const) {
    const f = noteFaults({ lands, notes: [...notes] as MapRules['notes'] });
    assert.equal(f.length, 1, f.join('; '));
    assert.match(f[0]!, why);
  }
  assert.deepEqual([sheetBox('NI 37-9'), sheetBox('SA 54-1'), sheetBox('NI 37-17')], [[36, 33, 37.5, 34], [138, -1, 139.5, 0], undefined]);
});

test('a scan of the library is under the guard whatever a harvest calls its source', () => {
  const line = { local_path: 'maps/kashmir/kashmir_disputed_2003.jpg', license_class: 'us-gov', license: 'Public domain (US government work)' };
  for (const from of [{ source: 'ut-austin-pcl' }, { source: 'another-name', source_url: 'https://maps.lib.utexas.edu/maps/a.jpg' }]) {
    const v = classOfLine({ ...line, ...from });
    assert.equal(v.copied, 'no');
    assert.match(v.look ?? '', /a scan of the University of Texas/);
  }
  assert.equal(classOfLine({ ...line, source: 'another-library', source_url: 'https://example.org/lib.utexas.edu/a.jpg' }).copied, 'yes');
});
