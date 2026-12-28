import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyHeight, eligible, MODEL, heightFault } from '../tools/ingest/lib/heights.ts';
import { heightProblems } from '../tools/check/heights.ts';
import type { Rec } from '../tools/ingest/lib/types.ts';

const row = { m: 530, geo: [15.4, 44.3] as [number, number], square: 'N15 E044', cell: 30 };
const place = (): Rec => ({
  id: 'place/test', label: 'Test', kind: 'town', geo: [15.4, 44.3], geop: 'exact',
  src: [{ id: 'source/wikidata' }], facts: [{ k: 'elevation', v: 415, s: 0, u: 'm' }], prov: { by: 'ingest/places', v: 1 },
});
const table = (value: unknown) => JSON.stringify({ v: 1, heights: { 'place/test': value } });

test('sourced Wikidata heights win and large differences are reported', () => {
  const r = place();
  r.x = { sourced_elevation: true };
  assert.match(applyHeight(r, row)!, /415 m, model 530 m/);
  assert.equal(r.facts![0]!.v, 415);
  assert.equal(r.src.length, 1);
  assert.equal(applyHeight(r, { ...row, m: 510 }), undefined);
});

test('an unsourced height gives way to the model and retains its provenance', () => {
  const r = place();
  applyHeight(r, row);
  assert.deepEqual(r.facts, [{ k: 'elevation', v: 530, s: 1, u: 'm' }]);
  assert.deepEqual(r.src[1], { id: MODEL, loc: 'N15 E044', note: 'from the height model' });
  assert.deepEqual(heightProblems([r], table(row)), []);
  assert.equal(heightProblems([r], '').length, 2);
  assert.equal(heightProblems([r], table({ ...row, m: 540 })).length, 1);
});

test('a unit, a mountain or an uncertain point is excluded', () => {
  for (const extra of [{ kind: 'governorate' }, { kind: 'mountain' }, { geop: 'approx' as const }, { flags: ['rough-position'] }, { flags: ['doubtful-position'] }]) {
    assert.equal(eligible({ ...place(), ...extra }), false);
  }
});

test('stale, misplaced and out-of-range heights fail before use', () => {
  const r = place();
  for (const extra of [{ geo: [15.4, 44.31] as [number, number] }, { square: 'N16 E044' }, { m: 531 }, { m: -460 }, { m: 8910 }, { cell: 60 }]) {
    assert.ok(heightFault(r, { ...row, ...extra }));
  }
  assert.equal(heightProblems([], table(row)).length, 1);
  assert.equal(heightFault({ ...r, geo: [-1.5, -21.5] }, { ...row, geo: [-1.5, -21.5], square: 'S02 W022', cell: 90 }), undefined);
});

test('the north edge of a raster is half a cell beyond the integer latitude', () => {
  const geo: [number, number] = [16, 44.8];
  assert.equal(heightFault({ ...place(), geo }, { ...row, geo, square: 'N15 E044' }), undefined);
});
