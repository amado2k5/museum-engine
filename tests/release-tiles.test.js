// The hand-over of the archives of the map (tools/maps/release-tiles.mjs): it compares and prints, and changes nothing.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { folderFaults, main, MOST_BYTES, releaseFaults } from '../tools/maps/release-tiles.mjs';

const ENGINE = join(import.meta.dirname, '..');
const root = join(ENGINE, 'fixture');
const TILES = join(ENGINE, 'tests', 'fixtures', 'atlas', 'tiles');
const { archives } = JSON.parse(readFileSync(join(root, 'derived', 'tiles', 'tiles.json'), 'utf8'));
const LIGHT = 'light-20261227.pmtiles';
const run = async (argv, more = {}) => {
  const lines = [];
  const code = await main(argv, { log: (l) => lines.push(l), root, slug: 'testland', ask: () => { throw new Error('the network was asked'); }, ...more });
  return { code, text: lines.join('\n') };
};
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'release tiles-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(TILES, dir, { recursive: true });
  return dir;
}
const release = (change = (r) => r) => change({ draft: false, assets: archives.map((a) => ({ name: a.name, size: a.bytes, digest: `sha256:${a.sha256}` })) });
const answer = (status, value) => async () => ({ status, json: async () => value });

test('a folder that agrees: the commands for the founder, with the repository and the whole paths, and no network', async (t) => {
  const dir = folder(t);
  const { code, text } = await run(['--from', dir]);
  assert.equal(code, 0);
  assert.ok(text.includes(`gh release upload media-packs --repo amado2k5/testland-museum '${dir}/dark-20261227.pmtiles' '${dir}/light-20261227.pmtiles'`), text);
  assert.match(text, /The list derived\/tiles\/tiles\.json has the SHA-256 [0-9a-f]{64}\./);
});
test('a wrong byte, a missing file and one file too many stop it, and it prints no command', async (t) => {
  const wrong = folder(t);
  const bytes = readFileSync(join(wrong, LIGHT));
  bytes[bytes.length - 1] ^= 1;
  writeFileSync(join(wrong, LIGHT), bytes);
  const missing = folder(t);
  rmSync(join(missing, LIGHT));
  const more = folder(t);
  writeFileSync(join(more, 'light-20270101.pmtiles'), 'x');
  for (const [dir, why] of [[wrong, /light-20261227\.pmtiles has the SHA-256/], [missing, /is in the list and not in the folder/], [more, /light-20270101\.pmtiles is in the folder and not in the list/]]) {
    const { code, text } = await run(['--from', dir]);
    assert.equal(code, 1);
    assert.match(text, why);
    assert.doesNotMatch(text, /gh release/);
  }
});
test('a file of 2 GB is refused', () => {
  const a = { name: 'light-1.pmtiles', bytes: MOST_BYTES, sha256: 'x' };
  assert.match(folderFaults([a], [a]).join(), /2 GB or more/);
  assert.deepEqual(folderFaults([{ ...a, bytes: 5 }], [{ ...a, bytes: 5 }]), []);
});
test('--check: the public release with the bytes and the hashes of the list passes, and is asked once, without a token', async () => {
  const asked = [];
  const { code } = await run(['--check'], { ask: async (url, init) => { asked.push([url, Object.keys(init.headers), init.method]); return { status: 200, json: async () => release() }; } });
  assert.deepEqual([code, asked], [0, [['https://api.github.com/repos/amado2k5/testland-museum/releases/tags/media-packs', ['accept', 'user-agent'], undefined]]]);
});
test('--check: a draft or no release, a missing file, another size, another digest and another answer fail', async () => {
  const first = (change) => release((r) => { change(r); return r; });
  for (const [ask, why] of [
    [answer(404), /there is no public release/], [answer(200, first((r) => { r.draft = true; })), /there is no public release/],
    [answer(200, first((r) => r.assets.pop())), /light-20261227\.pmtiles is not in the release/], [answer(200, first((r) => { r.assets[0].size = 1; })), /dark-20261227\.pmtiles has 1 bytes in the release/],
    [answer(200, first((r) => { r.assets[0].digest = 'sha256:00'; })), /has the digest sha256:00/], [answer(200, first((r) => { delete r.assets[0].digest; })), /has the digest \(none\)/],
    [answer(403), /GitHub answered 403/],
  ]) { const { code, text } = await run(['--check'], { ask }); assert.equal(code, 1); assert.match(text, why); }
  assert.deepEqual(releaseFaults(release(), archives), []);
});
test('there is no option that uploads, and one of the two is needed', async () => {
  for (const argv of [[], ['--upload'], ['--from', TILES, '--check'], ['--from']]) await assert.rejects(run(argv), (e) => e.usage === true, argv.join(' '));
});
