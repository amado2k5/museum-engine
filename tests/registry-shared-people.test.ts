import assert from 'node:assert/strict';
import { test } from 'node:test';
import { homes } from '../tools/registry/shared-people.ts';
import type { Rec } from '../tools/ingest/lib/types.ts';

const person = (ext: Record<string, string>, n = 0): Rec => ({
  id: 'person/a', label: 'A', kind: 'person', ext, src: [], prov: { by: 'test', v: 1 },
  rel: Array.from({ length: n }, (_, i) => ['lived_in', 'place/' + i]),
});
const museum = (slug: string, p: Rec) => ({
  slug, records: [p, ...Array.from({ length: 5 }, (_, i): Rec => ({
    id: 'place/' + i, label: 'A place', kind: 'village', src: [], prov: { by: 'test', v: 1 },
  }))],
});
const compare = (a: Rec, b: Rec) => homes([museum('iraq', a), museum('syria', b)], [], () => false);
const q = { wikidata: 'Q1' };
const im = { im: 'person/a' };

test('an islam.museum copy takes precedence over local relations', () => {
  const { assigned } = compare(person(q, 4), person({ ...q, ...im }));
  assert.equal(assigned[0]?.home, 'im');
  assert.deepEqual(assigned[0]?.also, ['iraq', 'syria']);
  assert.equal(assigned[0]?.live, false);
});
test('a clear lead with three local relations assigns the home', () => {
  const result = compare(person(q, 2), person(q, 3));
  assert.equal(result.assigned[0]?.home, 'syria');
  assert.deepEqual(result.assigned[0]?.also, ['iraq']);
});
test('a tie remains doubtful', () => {
  assert.deepEqual(compare(person(q, 4), person(q, 4)), { assigned: [], doubtful: ['- Q1 (iraq 4, syria 4)'] });
});
test('two relations are insufficient', () => assert.equal(compare(person(q, 2), person(q)).doubtful.length, 1));
test('a shared islam.museum id is enough', () => assert.equal(compare(person(im), person(im)).assigned[0]?.home, 'im'));
test('the same name alone is never evidence', () => {
  assert.deepEqual(compare(person(q), person({ wikidata: 'Q2' })), { assigned: [], doubtful: [] });
});
test('a private record is withheld from both lists', () => {
  const result = homes([museum('iraq', person(q)), museum('syria', person(q))], [], (_, slug) => slug === 'iraq');
  assert.deepEqual(result, { assigned: [], doubtful: [] });
});
test('a record without a Wikidata id can match via its copy', () => {
  assert.equal(compare(person({ ...q, ...im }), person(im)).assigned[0]?.wikidata, 'Q1');
});
test('an existing subject is not duplicated', () => {
  const rows = [museum('iraq', person(q, 3)), museum('syria', person(q))];
  const existing = homes(rows, [], () => false).assigned;
  assert.deepEqual(homes(rows, existing, () => false), { assigned: [], doubtful: [] });
});
test('a foreign or absent place cannot supply a local relation', () => {
  const a = museum('iraq', person(q, 4));
  a.records[1]!.facts = [{ k: 'country', v: 'Egypt', s: 0 }];
  a.records.splice(3, 1);
  assert.equal(homes([a, museum('syria', person(q))], [], () => false).doubtful.length, 1);
});
test('one copy with incompatible Wikidata numbers is held', () => {
  const result = compare(person({ ...q, ...im }), person({ wikidata: 'Q2', ...im }));
  assert.deepEqual(result.assigned, []);
});
