import test from 'node:test';
import assert from 'node:assert/strict';
import { fold, identify, type Subject } from '../tools/registry/identify.ts';
import { identifyCopies } from '../tools/registry/im-ids.ts';
import { sharedMaterial } from '../tools/registry/shared-material.ts';
import type { WdEntity } from '../tools/ingest/lib/wd.ts';
import type { ManifestLine } from '../tools/ingest/lib/manifest.ts';

const subject = (id = 'person/test'): Subject => ({ id, label: 'The Tést, Writer', wikidata: null, im: null });
const item = (q: string, data: Partial<WdEntity> = {}): WdEntity => ({
  q, en: 'Test Writer', c: { P31: ['Q5'] }, nsl: 1, sl: {}, ...data,
});
const propose = (items: WdEntity[], s = subject()) => identify([s], [{ museum: 'iraq', items }]);
const person = item('Q90000001');

test('folding removes an article, punctuation and accents', () => assert.equal(fold('The Tést, Writer'), 'test writer'));
test('English labels give a proposal', () => assert.match(propose([person]), /\tone\tQ90000001/));
test('English aliases give a proposal', () => assert.match(propose([item('Q90000002', { en: 'Author', aen: ['Test Writer'] })]), /\tone\tQ90000002/));
test('a person cannot match an event', () => assert.match(propose([person], subject('event/test')), /\tnone\t/));
test('two different items remain separate', () => assert.match(propose([person, item('Q90000003')]), /\tseveral\t/));
test('a repeated number is one candidate', () => assert.match(propose([person, person]), /\tone\t/));
test('a missing label cannot be printed even on an alias hit', () => assert.match(propose([item('Q90000004', { en: undefined, aen: ['Test Writer'] })]), /\tnone\t/));
test('no hit stays open', () => assert.match(propose([]), /\tnone\t/));
test('an existing identifier is left alone', () => assert.doesNotMatch(propose([person], { ...subject(), wikidata: person.q }), /person\/test/));
test('a second run gives the same bytes', () => assert.equal(propose([person]), propose([person])));
test('a route can use an item without a known type', () => assert.match(propose([item('Q90000005', { c: {} })], subject('route/test')), /\tone\t/));

const copy = (id: string) => ({ id, status: { review: 'published' }, external_ids: { wikidata: person.q } });
const subjectWithId = () => ({ ...subject(), wikidata: person.q });
test('one published copy gives an id', () => {
  const s = subjectWithId();
  identifyCopies([s], [copy('person/writer')]);
  assert.equal(s.im, 'person/writer');
});
test('a draft is ignored', () => {
  const s = subjectWithId();
  identifyCopies([s], [{ ...copy('person/writer'), status: { review: 'draft' } }]);
  assert.equal(s.im, null);
});
test('two copies leave the id open', () => {
  const s = subjectWithId();
  assert.equal(identifyCopies([s], [copy('person/writer'), copy('person/other')]).length, 1);
  assert.equal(s.im, null);
});

const sha256 = 'a'.repeat(64);
const line = (local_path: string): ManifestLine => ({
  local_path, sha256, source: 'test', source_id: '1', source_url: 'https://example.org/', license: 'CC0',
  license_class: 'public-domain', file_size_bytes: 1, timestamp_utc: '2026-01-01T00:00:00Z',
});
test('a shared checksum lists each country path once', () => {
  const result = sharedMaterial([{ museum: 'syria', lines: [line('a')] }, { museum: 'iraq', lines: [line('b'), line('b')] }]);
  assert.deepEqual(result.files[sha256], ['iraq:b', 'syria:a']);
});
test('two paths in one country are not shared', () => {
  assert.deepEqual(sharedMaterial([{ museum: 'iraq', lines: [line('a'), line('b')] }]).files, {});
});
