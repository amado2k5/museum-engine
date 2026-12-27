// The list of the map archives (tools/maps/tile-list.mjs): what it writes, the publisher reads.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { loadTileList } from '../tools/deploy/publish-tiles.mjs';
import { PMTILES_MAGIC, tileList } from '../tools/maps/tile-list.mjs';

const TOOL = join(import.meta.dirname, '..', 'tools', 'maps', 'tile-list.mjs');
const CREDIT = 'Land: made up for the tests, © Test Name, CC0 1.0.';
/** A made-up archive: the header names the place of the metadata, and `text` stands for the tiles. */
function archive(text, metadata = { attribution: CREDIT }, packed = 2) {
  const plain = Buffer.from(typeof metadata === 'string' ? metadata : JSON.stringify(metadata));
  const body = packed === 2 ? gzipSync(plain) : plain;
  const head = Buffer.alloc(127);
  PMTILES_MAGIC.copy(head);
  head.writeBigUInt64LE(127n, 24);
  head.writeBigUInt64LE(BigInt(body.length), 32);
  head[97] = packed;
  return Buffer.concat([head, body, Buffer.from(text)]);
}
const [LIGHT, DARK] = ['light-20261227.pmtiles', 'dark-20261227.pmtiles'];
function folder(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'tiles-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes);
  return dir;
}

test('the list holds the credit, and the name, the size and the hash of both archives in the order of their names, and the publisher reads it', async (t) => {
  const files = { [LIGHT]: archive('the day'), [DARK]: archive('night', undefined, 1), [`._${LIGHT}`]: 'a side file of macOS', 'notes.txt': 'no archive' };
  const dir = folder(t, files);
  const out = join(dir, 'derived', 'tiles', 'tiles.json');
  const said = execFileSync(process.execPath, [TOOL, '--from', dir, '--out', out], { stdio: 'pipe' }).toString();
  const row = (name) => ({ name, sha256: createHash('sha256').update(files[name]).digest('hex'), bytes: files[name].length });
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), { v: 1, credit: CREDIT, archives: [row(DARK), row(LIGHT)] });
  assert.deepEqual(await loadTileList(out), [row(DARK), row(LIGHT)]);
  assert.match(said, /^an upload of both: 2 Class A operations$/m);
  assert.ok(said.includes(`credit: ${CREDIT}`));
});

test('a file that is no archive of version 3, a name that the publisher refuses and an empty folder stop the tool', async (t) => {
  for (const bytes of ['', 'PMTiles', 'PMTiles\x02 old', '<html>not found</html>']) await assert.rejects(tileList(folder(t, { [LIGHT]: bytes, [DARK]: archive('x') })), /light-20261227\.pmtiles is not a PMTiles archive of version 3/);
  await assert.rejects(tileList(folder(t, { 'light-One.pmtiles': archive('x'), [DARK]: archive('x') })), /refusing "light-One\.pmtiles"/);
  await assert.rejects(tileList(folder(t, {})), /0 archives whose name begins with "light-"/);
  assert.equal(spawnSync(process.execPath, [TOOL], { stdio: 'pipe' }).status, 2, 'without --from the tool shows its use');
});

test('an archive without a credit stops the tool, and so do two credits', async (t) => {
  const both = (light, dark = archive('x')) => tileList(folder(t, { [LIGHT]: light, [DARK]: dark }));
  for (const metadata of [{}, { attribution: '' }, { attribution: ' ' }, { attribution: 7 }, 'null']) await assert.rejects(both(archive('x', metadata)), /light-20261227\.pmtiles has no credit/);
  await assert.rejects(both(archive('x', '')), /cannot be read|no credit/);
  await assert.rejects(both(archive('x', 'no JSON')), /metadata that cannot be read/);
  await assert.rejects(both(archive('x').subarray(0, 130)), /ends inside its metadata/);
  await assert.rejects(both(PMTILES_MAGIC), /ends inside its header/);
  await assert.rejects(both(archive('x', { attribution: 'Another line.' })), /have two credits/);
});

test('there is one light archive and one dark one, and no third', async (t) => {
  const x = archive('x');
  await assert.rejects(tileList(folder(t, { [LIGHT]: x })), /0 archives whose name begins with "dark-"/);
  await assert.rejects(tileList(folder(t, { [LIGHT]: x, [DARK]: x, 'light-20261228.pmtiles': x })), /2 archives whose name begins with "light-"/);
  await assert.rejects(tileList(folder(t, { [LIGHT]: x, [DARK]: x, 'night.pmtiles': x })), /night\.pmtiles is neither/);
});
