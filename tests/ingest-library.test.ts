import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCreator, cleanTitle, decodeEntities, langCodes, mainTitle, parseVolume, parseYear, restriction } from '../tools/ingest/lib/library.ts';
import { titleMatches } from '../tools/ingest/lib/library-titles.ts';
import { readSettings, similarBooks } from '../tools/ingest/library.ts';
import { marc, frus, pmc, words } from '../tools/ingest/lib/library-metadata.ts';
import { TestMuseum } from './lib/ingest-museum.ts';

test('library settings default to the whole harvest and reject unknown keys', () => {
  assert.deepEqual(readSettings(''), { v: 1, off: [], datasets: [], works: {} });
  assert.throws(() => readSettings('{"v":1,"foo":0}'), /unknown key/);
  assert.throws(() => readSettings('{"v":1,"works":{"source/a":"person/b"}}'), /work ids/);
});
test('the catalogue can name several authors or none', () => {
  assert.equal(words(['Writer A', 'Writer B']), 'Writer A; Writer B');
  assert.equal(words('Writer A'), 'Writer A');
  assert.equal(words(undefined), undefined);
});
test('MARC 880 repeats the title in its own script', () => {
  const record = marc('<record><datafield tag="245"><subfield code="a">A trial book</subfield></datafield><datafield tag="880"><subfield code="6">245-02</subfield><subfield code="a">كتاب</subfield></datafield></record>');
  assert.equal(record.title, 'A trial book');
  assert.equal(record.titleAr, 'كتاب');
});
test('the FRUS reader uses the complete title and only printed page labels', () => {
  const record = frus('<TEI><teiHeader><titleStmt><title type="complete">Test volume</title></titleStmt><idno type="frus">test</idno></teiHeader><text><pb n="[II]"/><pb n="5"/></text></TEI>');
  assert.equal(record.title, 'Test volume');
  assert.deepEqual(record.pages, ['5']);
});
test('the article reader reads names from XML and the DOI from the article record', () => {
  const record = pmc({ title: 'Trial article', doi: '10.1234/abc', citation: 'Test. 2000 May', is_retracted: 'False' }, '<article><contrib contrib-type="author"><surname>Writer</surname><given-names>Test</given-names></contrib></article>');
  assert.deepEqual([record.author, record.doi, record.year, record.retracted], ['Test Writer', '10.1234/abc', '2000', false]);
});
test('a scan is imported once and a repeat run keeps its address', (t) => {
  const m = new TestMuseum(t);
  m.steps({ name: 'first-objects', run: 'selected', stage: 'objects', list: 'first' }, { name: 'library', run: 'library', stage: 'library' });
  const data = { source: 'archive-org', source_id: 'trial-book', source_url: 'https://archive.org/details/trial-book',
    license: 'CC0 1.0', license_class: 'cc0', kind: 'metadata' };
  m.harvest('harvest_manifest-books.jsonl',
    m.file('books-public-domain/archive-org/trial-book/_meta.json', JSON.stringify({ metadata: { title: 'A test volume', date: '1907', creator: 'Test Writer' } }), data),
    m.file('books-public-domain/archive-org/trial-book/trial-book.pdf', 'dummy file', { ...data, kind: 'pdf' }));
  const page = { scan: 'ia:trial-book', file: 'books-public-domain/archive-org/trial-book/trial-book.pdf', leaf: 2,
    text: 'A test volume', by: 'Reader', on: '2026-12-28' };
  m.write('ingest/title-pages.jsonl', JSON.stringify(page) + '\n');
  const first = m.ingest();
  assert.equal(first.code, 0, first.text);
  const book = m.record('source/a-test-volume');
  assert.equal(book?.ext?.ia, 'trial-book');
  assert.equal(book?.start?.y, 1907);
  assert.deepEqual(book?.x?.title_page, { v: '1', leaf: 2, text: page.text, by: 'Reader' });
  const next = m.ingest();
  assert.equal(next.code, 0, next.text);
  assert.deepEqual(m.record('source/a-test-volume'), book);
});

for (const [input, expected] of [
  ['[c1894]', 1894], ['1901-03-13', 1901], ['1871-02', 1871], ['1900.', 1900],
  ['1449', undefined], ['2027', undefined], ['1897?', undefined], ['1890–1899', undefined],
] as const) {
  test('catalogue date ' + input, () => assert.equal(parseYear(input), expected));
}

for (const [input, expected] of [
  ['Vol. 01', '1'], ['Copy 1, Vol. 2', '2'], ['v.11-20', '11-20'], ['2, Plates', '2-plates'],
  ['Band 3', '3'], ['Tome 4', '4'], ['fasc. 5', '5'], ['7, Atlas', '7-plates'],
  ['Copy 3', undefined], ['v. II', undefined], ['Index', undefined],
] as const) {
  test('volume label ' + input, () => assert.equal(parseVolume(input), expected));
}

for (const [input, expected] of [
  ['eng,English;en', ['en']], ['ara;tur;ota', ['ar', 'tr', 'ota']], ['fra;fre;fr', ['fr']],
  ['deu, ger; Arabic', ['de', 'ar']], ['unknown', []], ['spa;ita;lat', ['es', 'it', 'la']],
] as const) {
  test('catalogue languages ' + input, () => assert.deepEqual(langCodes(input), expected));
}

for (const [input, expected] of [
  ['A &amp; B', 'A & B'], ['&#x627;', 'ا'], ['&#65;', 'A'], ['&unknown;', '&unknown;'],
  ['&#0;', '&#0;'], ['&#x110000;', '&#x110000;'],
] as const) {
  test('catalogue entity ' + input, () => assert.equal(decodeEntities(input), expected));
}

test('catalogue number is separate from the Arabic title', () => assert.equal(cleanTitle('086901_النجوم_الزاهرة'), 'النجوم الزاهرة'));
test('catalogue directions are removed', () => assert.equal(cleanTitle('\u202bA title\u202c'), 'A title'));
test('author order is preserved', () => assert.equal(cleanCreator('Writer A.; Writer B,'), 'Writer A; Writer B'));
test('main title stops before the subtitle', () => assert.equal(mainTitle('The history of Iraq : a study'), 'The history of Iraq'));
test('copyright statement limits use', () => assert.equal(restriction('Protected by copyright'), 'read-only'));
test('a missing rights note grants no new classification', () => assert.equal(restriction(undefined), undefined));
test('empty dataset identifiers are rejected', () => assert.throws(() => readSettings('{"v":1,"datasets":[" "]}'), /list of names/));
test('an incorrect settings version fails before import', () => assert.throws(() => readSettings('{"v":2}'), /version 1/));

test('matching titles in distinct volumes are reported without joining their records', () => {
  const book = { kind: 'book', title: 'A history of Iraq', number: '1', paths: ['a'], volumes: [], page: 'https://example.org/a' };
  assert.deepEqual(similarBooks([book, { ...book, kind: 'article', paths: ['b'] }]), []);
  assert.deepEqual(similarBooks([book, { ...book, author: 'Another author', number: '2', paths: ['c'] }]), ['a | c']);
});

test('a title page may repeat a shortened or accented catalogue title', () => {
  assert.ok(titleMatches('Samarra : Aufnahmen und Untersuchungen', 'SAMARRA'));
  assert.ok(titleMatches('A history of Baghdad', 'History of Baghdad and its people'));
  assert.ok(!titleMatches('A history of Baghdad', 'The flowers of Paris'));
  assert.ok(!titleMatches('A history of Baghdad', ''));
});
