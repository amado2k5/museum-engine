import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageData, resolveLeaves } from '../tools/cite/leaves.ts';
import { waitingForPages } from '../tools/check/title-pages.ts';

const text = 'A book from 1907. {cite:book v.1 p.121}';
const source = new Map([['source/book', [{ v: '1', ia: 'book' }]]]);

test('only the cited leaf is recorded and printed numbers are never extrapolated', () => {
  const pages = resolveLeaves([text], source, (_v, leaf) => leaf === 121 ? '97' : undefined);
  assert.deepEqual(pages, { 'source/book': { '1': { '121': '97' } } });
  assert.deepEqual(resolveLeaves([text], source, () => undefined), {});
});
test('the scan data outrank OCR and both OCR confidence values must pass', () => {
  const xml = '<book><page leafNum="119"><addToAccessFormats>false</addToAccessFormats></page>' +
    '<page leafNum="120"><pageNumber>97</pageNumber></page><page leafNum="121"/><page leafNum="122"/></book>';
  const json = { confidence: 90, pages: [
    { leafNum: 120, pageNumber: '100', confidence: 98 },
    { leafNum: 121, pageNumber: '98', confidence: 89 },
    { leafNum: 122, pageNumber: '99', confidence: 90 },
  ] };
  assert.deepEqual([...pageData(xml, json)], [[1, '97'], [3, '99']]);
  assert.equal(pageData(undefined, json).size, 0);
  assert.equal(pageData(xml, { ...json, confidence: 89 }).size, 1);
});
test('a scanned citation waits until both its title and index are available', () => {
  const volumes = source.get('source/book')!;
  const scans = new Map([['source/book', { vols: volumes, indexed: false, title_page: { leaf: 0, text: '' } }]]);
  assert.match(waitingForPages(text, scans)[0]!, /title page and a page index/);
  scans.set('source/book', { vols: volumes, indexed: true, title_page: { leaf: 7, text: 'Book' } });
  assert.deepEqual(waitingForPages(text, scans), []);
});
