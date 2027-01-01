// The small readers under the importer of inscriptions: zip archives, tables, XML, an identifier in a table, and the Śaka year.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dateFromSakaYear } from '../tools/ingest/lib/chronology.ts';
import { identifierFits, jsonOf } from '../tools/ingest/lib/identifiers.ts';
import { needColumns, sheetRows, tableRows } from '../tools/ingest/lib/table.ts';
import { all, readXml, textOf } from '../tools/ingest/lib/inscription-xml.ts';
import { zipFiles } from '../tools/ingest/lib/zip.ts';
import { xlsxOf, zipOf } from './lib/zip-made.ts';

test('zip: the files by their names, packed or not, each read alone', () => {
  for (const store of [false, true]) {
    const files = zipFiles(zipOf({ 'a.txt': 'one', 'b/': '', 'b/c.txt': 'Ἔτους '.repeat(400) }, { store }));
    assert.deepEqual([...files.keys()], ['a.txt', 'b/c.txt'], 'a folder is no file');
    assert.equal(files.get('a.txt')!().toString(), 'one');
    assert.equal(files.get('b/c.txt')!().toString(), 'Ἔτους '.repeat(400));
  }
});
test('zip: an entry that unpacks to more than the limit is refused, also when the list does not say so', () => {
  const big = zipOf({ 'big.txt': 'a'.repeat(5000), 'small.txt': 'b' });
  const files = zipFiles(big, 1000);
  assert.throws(() => files.get('big.txt')!(), /unpacks to 5000 bytes, more than 1000/);
  assert.equal(files.get('small.txt')!().toString(), 'b');
  // The size in the list is lowered: what comes out is more than the list says.
  const lie = Buffer.from(big), at = lie.lastIndexOf('big.txt');
  lie.writeUInt32LE(10, at - 46 + 24);
  assert.throws(() => zipFiles(lie).get('big.txt')!(), /cannot be unpacked/);
});
test('zip: a damaged archive is refused', () => {
  const good = zipOf({ 'a.txt': 'one two three one two three' });
  assert.throws(() => zipFiles(Buffer.from('no archive at all, only words')), /is no zip archive/);
  assert.throws(() => zipFiles(good.subarray(0, good.length - 30)), /is no zip archive/);
  const list = Buffer.from(good); list.writeUInt32LE(good.length + 5, good.length - 6);
  assert.throws(() => zipFiles(list), /cut off or broken/);
  const byte = Buffer.from(good); byte[30 + 5 + 3]! ^= 0xff;
  assert.throws(() => zipFiles(byte).get('a.txt')!(), /cannot be unpacked|not what the archive says/);
  const sum = zipOf({ 'a.txt': 'one' }, { store: true }); sum[30 + 5]! ^= 1;
  assert.throws(() => zipFiles(sum).get('a.txt')!(), /not what the archive says/);
});
test('zip: a name that leads out of the folder', () => {
  for (const name of ['../a.txt', 'x/../../a.txt', '/etc/a.txt', 'C:\\a.txt', '..\\a.txt']) assert.throws(() => zipFiles(zipOf({ [name]: 'x' })), /leads out of its folder/, name);
  assert.equal(zipFiles(zipOf({ 'a..b.txt': 'x' })).size, 1);
});

test('table: an empty cell in the middle of an Excel row moves nothing', () => {
  const rows = sheetRows(xlsxOf([['PAT_number', 'Medium ', 'building_name'], ['1', undefined, 'Temple & Court'], [undefined, 'Marble'], [], ['3', ' Bronze ', 4]]));
  assert.deepEqual(rows, [
    { PAT_number: '1', Medium: '', building_name: 'Temple & Court' }, { PAT_number: '', Medium: 'Marble', building_name: '' }, { PAT_number: '3', Medium: ' Bronze ', building_name: '4' }]);
});
test('table: two columns with one head stop the reading, and so does a missing one', () => {
  assert.throws(() => sheetRows(xlsxOf([['a', 'a '], ['1', '2']])), /two columns with the head "a"/);
  assert.throws(() => needColumns('x.csv', [{ a: '1' }], ['a', 'b']), /x\.csv has no b/);
  assert.throws(() => needColumns('x.csv', [], ['a']), /any row/);
});
test('table: commas, quotes, a line break inside quotes, and a mark at the start of the file', () => {
  assert.deepEqual(tableRows('x.csv', Buffer.from('\ufeffa,b\r\n"1, ""x""","two\nlines"\r\n,3\r\n')), [{ a: '1, "x"', b: 'two\nlines' }, { a: '', b: '3' }]);
  assert.throws(() => tableRows('x.txt', Buffer.from('')), /no reader/);
});

test('an identifier is read in a table, beside its name', () => {
  const rows = jsonOf('edh.csv', Buffer.from('hd_nr,fo_antik,pl_ancient_loc1\nHD1,Palmyra,668331\nHD2,"Dura, bei",893989\n'));
  assert.equal(rows.length, 2);
  assert.equal(identifierFits(rows, '668331', ['Palmyra']), true);
  assert.equal(identifierFits(rows, '668331', ['Dura']), false, 'it stands beside another name');
  assert.equal(identifierFits(rows, '999999', ['Palmyra']), undefined);
  assert.equal(identifierFits(rows, '893989', ['Dura, bei']), true);
});

test('XML: elements, attributes and text', () => {
  const x = readXml('\ufeff<?xml version="1.0"?>\n<!-- <a> --><TEI xmlns="x"><p n=\'1\' xml:lang="grc">Ἔ&#x3c4;ους &amp; <hi>γ</hi><!-- no --><![CDATA[<b>]]></p><lb/></TEI>\n');
  assert.equal(x.name, 'TEI');
  assert.equal(textOf(all(x, 'p')[0]!), 'Ἔτους & γ<b>');
  assert.deepEqual(all(x, 'p')[0]!.attrs, { n: '1', 'xml:lang': 'grc' });
  assert.deepEqual(all(x, 'lb')[0]!.kids, []);
});
test('XML: a DOCTYPE is refused; only a plain outside one is passed over, and only when it is asked for', () => {
  const plain = '<!DOCTYPE TEI.2 SYSTEM "tei-epidoc.dtd" ><TEI.2>a</TEI.2>';
  assert.throws(() => readXml(plain), /DOCTYPE/);
  assert.equal(textOf(readXml(plain, { doctype: 'pass over' })), 'a');
  assert.throws(() => readXml('<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>', { doctype: 'pass over' }), /DOCTYPE/);
  assert.throws(() => readXml('<a>&x;</a>'), /the entity "&x;" is not known/);
});
test('XML: what is not whole is refused', () => {
  for (const bad of ['', 'words', '<a>', '<a></b>', '<a/><b/>', '<a b="1" b="2"/>', '<a b=1/>', '<a>1 & 2</a>', '<a', '<a><!-- </a>', '<a>&#0;</a>', '<a/>words', '<a>'.repeat(600) + '</a>'.repeat(600)]) assert.throws(() => readXml(bad), /no whole XML/, bad.slice(0, 30));
});

test('the Śaka year: both years are in the note, and none is guessed', () => {
  assert.deepEqual(dateFromSakaYear(829), { y: 907, p: 'circa', note: '829 Śaka, which is 907 or 908' });
  assert.deepEqual(dateFromSakaYear(1), { y: 79, p: 'circa', note: '1 Śaka, which is 79 or 80' });
  assert.equal(dateFromSakaYear(1900)?.y, 1978);
  for (const no of [0, -5, 1901, 829.5, NaN]) assert.equal(dateFromSakaYear(no), undefined, String(no));
});

test('a GeoNames statement uses the name of its enclosing Wikidata item', () => {
  const entry = { id: 'Q5725', labels: { en: { value: 'Mohenjo-daro' } },
    claims: { P1566: [{ rank: 'normal', mainsnak: { property: 'P1566', datavalue: { value: '1170156' } } }] } };
  assert.equal(identifierFits([entry], '1170156', ['Mohenjo-daro'], 'geonames'), true);
  assert.equal(identifierFits([entry], '1170156', ['Chitral'], 'geonames'), false);
  assert.equal(identifierFits([entry], '1170156', ['Mohenjo-daro'], 'wikidata'), false);
  entry.claims.P1566[0]!.rank = 'deprecated';
  assert.equal(identifierFits([entry], '1170156', ['Mohenjo-daro'], 'geonames'), false);
});
