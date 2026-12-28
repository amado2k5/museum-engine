// The two halves of the engine, joined: the generator builds Testland, the local server answers it with the code of the
// site Worker, and the smoke test of a deploy asks for everything that Testland promises (fixture/site/promises.json).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { main as smoke } from '../tools/deploy/smoke.mjs';
import { listen } from '../tools/dev/serve.mjs';

const ENGINE = join(import.meta.dirname, '..');
const FIXTURE = join(ENGINE, 'fixture');

test('the smoke test of a deploy passes on the build of Testland', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'testland-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const [dist, media] = [join(root, 'dist'), join(root, 'media')];
  execFileSync(process.execPath, [join(ENGINE, 'bin', 'museum.ts'), 'build', '--out', dist], { env: { ...process.env, MUSEUM_ROOT: FIXTURE }, stdio: 'pipe' });
  // Each data file says its licence in words too, and a licence that asks to share alike stands in the name of its file.
  const files = JSON.parse(readFileSync(join(dist, 'data', 'index.json'), 'utf8')).files;
  const words = readFileSync(join(dist, 'data', 'LICENCES.txt'), 'utf8');
  for (const f of files) {
    const credit = f.credit.map((c) => `  credit: ${c.name}${c.licence ? `, ${c.licence}` : ''}${c.page ? `, ${c.page}` : ''}`).join('\n');
    assert.ok(words.includes(`${f.file.slice(6)}: ${f.licence}\n${credit}${credit ? '\n' : ''}`), f.file);
  }
  assert.ok(files.some((f) => f.file === '/data/object.cc-by-sa-4.0.jsonl.gz' && f.licence === 'CC BY-SA 4.0'));
  // The media index of Testland names files that do not exist. The preview cards are the ones that a page names.
  const index = join(FIXTURE, 'derived', 'media');
  const cards = readdirSync(index).filter((f) => /^files-.*\.jsonl$/.test(f)).flatMap((f) => readFileSync(join(index, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l).k)).filter((k) => k.startsWith('cards/'));
  assert.ok(cards.length > 0);
  for (const key of cards) { mkdirSync(dirname(join(media, key)), { recursive: true }); copyFileSync(join(dist, 'share.jpg'), join(media, key)); }
  const { origin, close } = await listen({ slug: 'testland', dist, media, tiles: join(ENGINE, 'tests', 'fixtures', 'atlas', 'tiles') });
  t.after(close);
  const lines = [];
  const code = await smoke(['--country', 'testland', '--origin', origin, '--dist', dist, '--promises', join(FIXTURE, 'site', 'promises.json'), '--tiles', join(FIXTURE, 'derived', 'tiles', 'tiles.json')], { env: {}, log: (line) => lines.push(line) });
  assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []);
  assert.equal(code, 0, lines.join('\n'));
  assert.ok(lines.some((l) => l.startsWith('ok    the texts: a search for "walk" finds passages')));
  // The map: the page, the index, both files of points, and the first and the last part of both archives.
  const map = lines.filter((l) => /^ok {4}the (?:atlas|land under the atlas):/.test(l)).join('\n');
  for (const said of ['its page answers and names the land under it', 'its index /map/index.json answers and lists places', 'the points of /map/first.json', 'the points of /map/old.json',
    ...['light', 'dark'].flatMap((x) => ['first', 'last'].map((y) => `the ${y} part of /tiles/${x}-20261227.pmtiles`))]) assert.ok(map.includes(said), `${said}\n${map}`);
});
