import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imprint } from '../tools/ingest/lib/imprint.ts';
import { dateFromHijriYear } from '../tools/ingest/lib/chronology.ts';

const read = (date: string) => imprint(date, 2026);
test('the catalogue gives one year of printing', () => {
  for (const [date, y] of [['1907', 1907], ['1939.', 1939], ['c1914', 1914]] as const) {
    assert.deepEqual(read(date), { start: { y, p: 'year' } });
  }
});
test('both years of a span are retained', () => {
  assert.deepEqual(read('1948-1949.'), { start: { y: 1948, p: 'year' }, end: { y: 1949, p: 'year' } });
});
test('a supplied date takes precedence over a Hijri inscription', () => {
  const date = '1360-1362 H. = 1941-1943 M.';
  assert.deepEqual(read(date), { start: { y: 1941, p: 'year', note: date }, end: { y: 1943, p: 'year' } });
  assert.equal(read('1309 [1891]').start?.y, 1891);
  assert.equal(read('1353-1379 H. [1935-1959]').end?.y, 1959);
});
test('uncertain dates keep their precision', () => {
  for (const date of ['[1903?]', 'ca. 1903']) assert.deepEqual(read(date).start, { y: 1903, p: 'circa' });
});
test('an incomplete catalogue year is a fact only', () => {
  for (const date of ['18uu', '195u', '19uu']) assert.deepEqual(read(date), { fact: { k: 'date in the catalogue', v: date }, review: false });
});
test('a Hijri year needs its calendar and a real year', () => {
  assert.deepEqual(read('1299 H.').start, dateFromHijriYear(1299));
  for (const date of ['1299', '1905 A.H.', '2000-1999', '2035']) assert.equal(read(date).review, true);
});
