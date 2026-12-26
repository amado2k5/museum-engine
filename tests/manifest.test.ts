import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { harvestMonth, isWithdrawn, manifestFiles, manifestFor, manifestLines } from '../tools/ingest/lib/manifest.ts';

function harvest(t: { after(f: () => void): void }, files: Record<string, object[]>): string {
  const raw = mkdtempSync(join(tmpdir(), 'manifest-'));
  t.after(() => rmSync(raw, { recursive: true }));
  mkdirSync(join(raw, 'manifests'));
  for (const [name, rows] of Object.entries(files)) writeFileSync(join(raw, 'manifests', name), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return raw;
}

test('every manifest of the harvest is read, one line at a time', (t) => {
  const none = mkdtempSync(join(tmpdir(), 'manifest-'));
  t.after(() => rmSync(none, { recursive: true }));
  assert.deepEqual(manifestFiles(none), [], 'a harvest that has not started is no error');
  const raw = harvest(t, {
    'harvest_manifest.jsonl': [
      { source: 'test', local_path: 'a/1.jpg', timestamp_utc: '2026-12-02T00:00:00Z' },
      { source: 'test', local_path: 'a/2.jpg', timestamp_utc: '2026-11-30T00:00:00Z' },
      { source: 'test', local_path: 'b/3.jpg' },
    ],
    'harvest_manifest-2.jsonl': [{ source: 'test', local_path: 'a/2.jpg', license_class: 'withdrawn', withdrawn: true, reason: 'by the provider', timestamp_utc: '2026-12-03T00:00:00Z' }, { source: 'test', local_path: 'a/4.jpg' }],
    '._harvest_manifest-2.jsonl': [{ source: 'test', local_path: 'a/6.jpg' }],
    'other.jsonl': [{ source: 'test', local_path: 'a/5.jpg' }],
  });
  assert.deepEqual([...manifestFor(['a/'], raw).keys()].sort(), ['a/1.jpg', 'a/4.jpg']);
  assert.equal([...manifestLines(raw)].length, 5, 'the reader itself shows the withdrawn line');
  assert.equal(harvestMonth(manifestLines(raw)), '2026-11');
});

// The three shapes of the manifests of Turkey and Iraq, with made-up values.
test('a withdrawn line is known in each shape that the harvest writes', () => {
  assert.ok(isWithdrawn({ license_class: 'withdrawn', withdrawn: '26 Dec 2026: the robots.txt of the site says no' }));
  assert.ok(isWithdrawn({ license_class: 'withdrawn', withdrawn: true }));
  assert.ok(isWithdrawn({ license_class: 'withdrawn' }), 'the reason stands in the licence, and there is no key "withdrawn"');
  assert.ok(!isWithdrawn({ license_class: 'cc0' }));
  assert.ok(!isWithdrawn({}));
});

test('a line from before the withdrawal does not bring a file back, and a file that was taken again later is there', (t) => {
  const line = (local_path: string, timestamp_utc: string | undefined, more: object = { license_class: 'cc0' }) => ({ source: 'test', local_path, timestamp_utc, ...more });
  const gone = { license_class: 'withdrawn', withdrawn: true, reason: 'failed a check; file deleted' };
  const raw = harvest(t, {
    // Marked in place, with the time of the harvest; the joined file still has the line from before.
    'harvest_manifest-one.jsonl': [line('x/in-place', '2026-12-26T02:00:00Z', { ...gone, withdrawn: 'the site says no' })],
    // Marked by a new line at the end, and taken again after it.
    'harvest_manifest-two.jsonl': [line('x/again', '2026-12-26T07:00:00Z', { license_class: 'cc0', title: 'first' }), line('x/again', '2026-12-26T08:00:00Z', gone), line('x/again', '2026-12-26T09:00:00Z', { license_class: 'cc0', title: 'second' }), line('x/no-time', undefined, gone)],
    'harvest_manifest-recheck.jsonl': [line('x/rechecked', '2026-12-26T03:00:00Z', gone)],
    'harvest_manifest.classified.jsonl': [line('x/in-place', '2026-12-26T02:00:00Z'), line('x/rechecked', '2026-12-26T01:00:00Z'), line('x/again', '2026-12-26T07:00:00Z', { license_class: 'cc0', title: 'first' }), line('x/no-time', '2026-12-26T01:00:00Z')],
  });
  const found = manifestFor(['x/'], raw);
  assert.deepEqual([...found.keys()], ['x/again']);
  assert.equal(found.get('x/again')!.title, 'second');
});
