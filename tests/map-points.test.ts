// The points of the moving map (site/lib/map-points.ts): which records are points, how they are cut into files, and the index.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutPoints, mapIndex, MOST_BYTES, pointOf, type MapCut, type TileList } from '../site/lib/map-points.ts';
import type { R } from '../site/lib/store.ts';

const place = (slug: string, more: Record<string, unknown> = {}): R => ({ id: `place/${slug}`, kind: 'town', label: slug, url: `/place/${slug}/`, geo: [1.23456, 2.34567], geop: 'exact', ...more } as unknown as R);
const cut = (more: Partial<MapCut> = {}) => (): MapCut => ({ file: 'towns', group: 'towns', step: 2, rank: 50, ...more });
const groups = [{ id: 'towns', label: 'Towns' }, { id: 'old', label: 'Old places' }];
const cutAll = (records: R[], how: (r: R) => MapCut | null = cut(), noPoints: string[] = []) => cutPoints(records, { groups, noPoints, cut: how });

test('a point is one row: four decimals, the address without its slashes, the cut, the own name', () => {
  const got = pointOf(place('konya', { names: [{ t: 'Konia', lang: 'fr' }, { t: 'قديم', lang: 'ar', type: 'old' }, { t: 'قونية', lang: 'ar' }, { t: 'אלפא', lang: 'he' }] }), { noPoints: [], cut: cut() });
  assert.deepEqual(got, { point: [1.2346, 2.3457, 'place/konya', 'konya', 'towns', 2, 50, 'قونية', 'ar'], file: 'towns' });
});
test('a record at an address of the museum has that address as its id, and a record without another script has no own name', () => {
  const got = pointOf(place('java', { url: '/island/java/', names: [{ t: 'Jawa', lang: 'id' }] }), { noPoints: [], cut: cut() });
  assert.deepEqual('point' in got && [got.point[2], got.point[7], got.point[8]], ['island/java', null, null]);
});
const leftOf = (r: R, how: () => MapCut | null = cut(), noPoints: string[] = []) => { const g = pointOf(r, { noPoints, cut: how }); return 'left' in g ? g.left : 'a point'; };
test('left out: no position', () => assert.equal(leftOf(place('a', { geo: undefined, geop: undefined })), 'no-position'));
test('left out: a kind and a flag of no_points, before the question whether the position is sure', () => {
  assert.equal(leftOf(place('a', { geop: 'approx' }), cut(), ['kind:town']), 'no-points');
  assert.equal(leftOf(place('a', { flags: ['human-remains'] }), cut(), ['flag:human-remains']), 'no-points');
  assert.equal(leftOf(place('a', { flags: ['town'] }), cut(), ['flag:human-remains', 'kind:village', 'flag:kind']), 'a point');
});
test('left out: every kind of position but "exact", none at all, and the three flags', () => {
  for (const geop of ['approx', 'centroid', undefined]) assert.equal(leftOf(place('a', { geop })), 'not-sure', String(geop));
  for (const f of ['rough-position', 'doubtful-position', 'snapped']) assert.equal(leftOf(place('a', { flags: [f] })), 'not-sure', f);
});
test('left out: the museum gives it no cut', () => assert.equal(leftOf(place('a'), () => null), 'cut'));

test('the counts of what is left out, the box of a file, and step 1 in first.json whatever file it names', () => {
  const got = cutAll([place('a', { geo: [1, 9] }), place('b', { geo: [4, 6] }), place('c'), place('d', { geo: undefined }), place('e', { geop: 'approx' })], (r) => cut(r.label === 'c' ? { step: 1, file: 'index', group: 'old' } : {})());
  assert.deepEqual(got.left, { 'no-position': 1, 'no-points': 0, 'not-sure': 1, cut: 0 });
  assert.deepEqual(got.files.map(({ file, box, group }) => ({ file, box, group })), [{ file: '/map/towns.json', box: [6, 1, 9, 4], group: 'towns' }]);
  assert.deepEqual(JSON.parse(got.first.body).map((p: unknown[]) => p[2]), ['place/c']);
  assert.equal(got.points, 3);
});
test('two cuts give the same bytes, whatever the order of the records: files by name, rows by rank and then by id', () => {
  const records = ['d', 'b', 'c', 'a'].map((s) => place(s));
  const how = (r: R) => cut({ rank: r.label === 'c' ? 90 : 10, file: r.label === 'd' ? 'a-file' : 'towns' })();
  const [one, two] = [cutAll(records, how), cutAll(records.slice().reverse(), how)];
  assert.deepEqual(one, two);
  assert.deepEqual(one.files.map((f) => f.file), ['/map/a-file.json', '/map/towns.json']);
  assert.deepEqual(JSON.parse(one.files[1]!.body).map((p: unknown[]) => p[2]), ['place/c', 'place/a', 'place/b']);
});
test('a group without a point is left out of the index', () => assert.deepEqual(cutAll([place('a')]).groups, [groups[0]]));

const stops = (what: string, how: (r: R) => MapCut | null, why: RegExp, records = [place('a'), place('b')]) => test(`the cut stops: ${what}`, () => assert.throws(() => cutAll(records, how), why));
stops('a group that is not in the list', cut({ group: 'coast' }), /place\/a: the group "coast" is not in "groups"/);
stops('two groups in one file', (r) => cut({ group: r.label === 'a' ? 'towns' : 'old' })(), /"towns" would hold two groups, "towns" and "old"/);
stops('a step outside 1 to 3', cut({ step: 4 as 3 }), /the step is 1, 2 or 3, not 4/);
stops('a rank above 99', cut({ rank: 100 }), /from 0 to 99, not 100/);
stops('a rank that is no whole number', cut({ rank: 1.5 }), /not 1\.5/);
stops('the name of a file that is taken', cut({ file: 'index' }), /the name "index" of a file is taken/);
stops('the name of a file with another form', cut({ file: '../Towns' }), /small letters, digits and dashes, not "\.\.\/Towns"/);
const many = Array.from({ length: 2000 }, (_, i) => place(`a-place-with-a-long-name-${i}`));
stops('a file above the limit, with its name and its size', cut(), /\/map\/towns\.json has \d{6} bytes; the most is 100000\. Cut it finer/, many);
stops('too many places of step 1', cut({ step: 1 }), /\/map\/first\.json has \d{6} bytes.*Give fewer places step 1/, many);
test('the limit is the one of the contract', () => assert.equal(MOST_BYTES, 100_000));

const row = (name: string) => ({ name, sha256: '0'.repeat(64), bytes: 1 });
const list: TileList = { v: 1, credit: 'The land.', archives: [row('dark-20261227.pmtiles'), row('light-20261227.pmtiles')] };
const index = (more: Partial<Parameters<typeof mapIndex>[0]> = {}) => mapIndex({ frame: [0, 0, 10, 10], list, cut: cutAll([place('a')]), notes: ['On borders.'], ...more });
test('the index names both archives, the files, the groups, the notes and every credit', () => {
  assert.deepEqual(index({ credits: ['The lines.'] }), {
    v: 1, frame: [0, 0, 10, 10], tiles: { light: '/tiles/light-20261227.pmtiles', dark: '/tiles/dark-20261227.pmtiles' }, first: '/map/first.json',
    files: [{ file: '/map/towns.json', box: [2.3457, 1.2346, 2.3457, 1.2346], group: 'towns' }], groups: [groups[0]], notes: ['On borders.'], credits: 'The land. The lines.',
  });
});
test('the index stops without a note, without a credit, and with other archives than one of each theme', () => {
  for (const notes of [[], [' ']]) assert.throws(() => index({ notes }), /has no note/);
  assert.throws(() => index({ list: { v: 1, archives: list.archives } }), /has no credit/);
  for (const names of [['light-1.pmtiles'], ['light-1.pmtiles', 'light-2.pmtiles', 'dark-1.pmtiles'], ['day.pmtiles', 'dark-1.pmtiles']]) assert.throws(() => index({ list: { ...list, archives: names.map(row) } }), /exactly one archive that begins with "light-" and one with "dark-"/, names.join());
});
