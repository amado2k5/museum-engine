import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSettings } from '../tools/ingest/library.ts';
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
  const first = m.ingest();
  assert.equal(first.code, 0, first.text);
  const book = m.record('source/a-test-volume');
  assert.equal(book?.ext?.ia, 'trial-book');
  assert.equal(book?.start?.y, 1907);
  const next = m.ingest();
  assert.equal(next.code, 0, next.text);
  assert.deepEqual(m.record('source/a-test-volume'), book);
});
