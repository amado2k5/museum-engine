// The local server shows a build through the code of the site Worker: a page, the 404 page and a folder address.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// The Worker and the deploy tools come in a set of their own. While they are not there, the test says so and is skipped.
const at = (...p) => join(import.meta.dirname, '..', ...p);
const skip = existsSync(at('workers', 'site', 'src', 'route.js')) && existsSync(at('tools', 'deploy', 'lib', 'args.mjs')) ? false : 'this engine has no workers/site/ yet';

test('the local server answers as the site Worker does, for the museum of this process', { skip }, async () => {
  const { listen } = await import(at('tools', 'dev', 'serve.mjs'));
  const dist = mkdtempSync(join(tmpdir(), 'serve-'));
  mkdirSync(join(dist, 'place', 'a'), { recursive: true });
  mkdirSync(join(dist, '_meta'));
  writeFileSync(join(dist, 'index.html'), '<title>Home</title>');
  writeFileSync(join(dist, 'place', 'a', 'index.html'), '<title>Place</title>');
  writeFileSync(join(dist, '404.html'), '<title>Nothing here</title>');
  writeFileSync(join(dist, '_meta', 'redirects.json'), '{}');
  const { origin, close } = await listen({ dist });
  try {
    const get = async (path) => { const r = await fetch(origin + path); return [r.status, await r.text()]; };
    assert.deepEqual(await get('/'), [200, '<title>Home</title>']);
    assert.deepEqual(await get('/place/a/'), [200, '<title>Place</title>']);
    assert.deepEqual(await get('/no-such-page/'), [404, '<title>Nothing here</title>']);
    assert.equal((await get('/_meta/redirects.json'))[0], 404, 'the notes of the build are no part of the site');
  } finally {
    await close();
    rmSync(dist, { recursive: true, force: true });
  }
});
