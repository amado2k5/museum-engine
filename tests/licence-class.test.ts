import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLASS_TABLE, classOfLine, closes, mayCopy } from '../tools/ingest/lib/licence-class.ts';
import type { Licence } from '../tools/ingest/lib/licence.ts';
import { schema } from '../tools/lib/schema.ts';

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
    ['odbl', 'ODbL 1.0 (OpenStreetMap contributors)', 'odbl', 'data'],
    ['copernicus', 'Copernicus DEM GLO-30 licence (free, with attribution)', 'copernicus', 'data'],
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
