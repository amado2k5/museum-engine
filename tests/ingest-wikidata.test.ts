import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSettings } from '../tools/ingest/wikidata.ts';

const settings = {
  v: 1, max_records: 80000, aliases: { en: 8, other: 4 }, imp: [40, 10],
  person_needs: ['enwiki', 'arwiki', 'office'], living_needs: ['must-not-miss', 'imp-1', 'imp-2'],
  patterns: true, contested: [], keep: [], leave_out: [],
};

test('Wikidata settings retain named editorial decisions and reject ambiguous rows', () => {
  const row = ['Q90000001', 'Test Person', 'A dispute'];
  const read = (over: object) => readSettings(JSON.stringify({ ...settings, ...over }));
  assert.deepEqual(read({ contested: [row] }).contested, [row]);
  assert.throws(() => read({ contested: [row, row] }), /names one item twice/);
  assert.throws(() => read({ keep: [['Q90000001', 'Test Person']] }), /the reason/);
  assert.throws(() => read({ leave_out: [['Q0', 'Test Person', 'A reason']] }), /the label/);
  assert.throws(() => read({ living_needs: [] }), /living_needs/);
  assert.throws(() => read({ max_records: 0 }), /max_records/);
  assert.throws(() => read({ unknown: true }), /unknown key/);
});
