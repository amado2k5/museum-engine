import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { harvestMonth, manifestFiles, manifestFor, manifestLines } from '../tools/ingest/lib/manifest.ts';

test('every manifest of the harvest is read, and a withdrawn line gives no file', (t) => {
  const raw = mkdtempSync(join(tmpdir(), 'manifest-'));
  t.after(() => rmSync(raw, { recursive: true }));
  assert.deepEqual(manifestFiles(raw), [], 'a harvest that has not started is no error');
  mkdirSync(join(raw, 'manifests'));
  const write = (name: string, rows: object[]) => writeFileSync(join(raw, 'manifests', name), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  write('harvest_manifest.jsonl', [
    { source: 'test', local_path: 'a/1.jpg', timestamp_utc: '2026-12-02T00:00:00Z' },
    { source: 'test', local_path: 'a/2.jpg', timestamp_utc: '2026-11-30T00:00:00Z' },
    { source: 'test', local_path: 'b/3.jpg' },
  ]);
  write('harvest_manifest-2.jsonl', [{ source: 'test', local_path: 'a/2.jpg', _withdrawn: 'by the provider' }, { source: 'test', local_path: 'a/4.jpg' }]);
  write('other.jsonl', [{ source: 'test', local_path: 'a/5.jpg' }]);
  assert.deepEqual([...manifestFor(['a/'], raw).keys()].sort(), ['a/1.jpg', 'a/4.jpg']);
  assert.equal([...manifestLines(raw)].length, 5, 'the reader itself shows the withdrawn line');
  assert.equal(harvestMonth(manifestLines(raw)), '2026-11');
});
