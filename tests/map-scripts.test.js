// The scripts of the moving map: their pure parts in Node, and the page of Testland in a browser, under the page policy of a museum.
// Without an installed browser the tests in the browser are skipped, and they say so.
import './lib/own-work.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { byRank, nameSides, readHash, say, stepAt } from '../site/scripts/atlas.js';
import { ancestor, basemapLayer, findTile, fullZoomOf, lastZoomOf, zoomsToTry } from '../site/scripts/basemap.js';
import { archive, FRAME, makeArchives, NO_TILE } from './fixtures/atlas/make-archives.mjs';
import { listen } from '../tools/dev/serve.mjs';

const ENGINE = join(import.meta.dirname, '..');
const TILES = join(ENGINE, 'tests', 'fixtures', 'atlas', 'tiles');

// ---- The pure parts ----
const index = { groups: [{ id: 'towns', label: 'Towns' }, { id: 'old', label: 'Old places' }] };
const own = (hash) => ({ towns: { group: 'towns' }, far: { view: [8, 1, 2], group: 'old' }, sea: { group: 'sea' }, bad: { view: [8, 'x', 2] } })[hash];
test('the address: the form of the engine, the form of the museum, a wrong one, and an anchor of the page', () => {
  assert.deepEqual(readHash('7/7.1/-4.1', null, index), { view: [7, 7.1, -4.1] });
  assert.deepEqual(readHash('7/7.1/-4.1/old', null, index), { view: [7, 7.1, -4.1], group: 'old' });
  for (const wrong of ['', '7/7/4/sea', '7/7/4/', '7/7.1', '7/95/4', '7/7/200', '7.5/7/4', 'x7/7/4', 'map-list', '7/7/4/2']) assert.equal(readHash(wrong, null, index), null, wrong);
  assert.deepEqual(readHash('towns', own, index), { group: 'towns' });
  assert.deepEqual(readHash('far', own, index), { view: [8, 1, 2], group: 'old' });
  for (const wrong of ['sea', 'bad', 'map-list']) assert.equal(readHash(wrong, own, index), null, wrong);
  assert.equal(readHash('towns', () => { throw new Error('x'); }, index), null);
});
test('the steps by zoom, and one group alone', () => {
  assert.deepEqual([4, 7, 8, 10, 11].map((z) => stepAt(z, false)), [1, 1, 2, 2, 3]);
  assert.deepEqual([4, 8, 11].map((z) => stepAt(z, true)), [2, 2, 3]);
});
test('the values go into a sentence once, and a value with braces stays as it is', () => assert.equal(say('{0} of {1}', '{1}', 7), '{1} of 7'));

const row = (id, x, y, rank, name = 'Name') => [y, x, id, name, 'g', 1, rank, null, null];
const sides = (list, size = { x: 1000, y: 1000 }) => nameSides(list.slice().sort(byRank), { size, at: (p) => ({ x: p[1], y: p[0] }), width: (t) => t.length * 7, tall: 16 });
const overlaps = (a, b, wide, tall) => a.x < b.x + wide && b.x < a.x + wide && a.y < b.y + tall && b.y < a.y + tall;
test('two names in one place: the better known keeps the right side, and the other goes elsewhere', () => {
  const [a, b] = [row('a', 500, 500, 90), row('b', 500, 500, 10)];
  const got = sides([b, a]);
  assert.deepEqual(got.get(a), { x: 509, y: 492 });
  assert.ok(got.get(b) && !overlaps(got.get(a), got.get(b), 32, 16));
});
test('a name covers no other name and no edge, and no point of a higher rank', () => {
  const crowd = Array.from({ length: 200 }, (_, i) => row(`p${i}`, (i * 137) % 400, (i * 89) % 300, i % 100));
  const got = [...sides(crowd, { x: 400, y: 300 })];
  assert.ok(got.length > 0 && got.length <= 10, `${got.length} names on 120,000 square pixels`);
  for (const [i, [p, at]] of got.entries()) {
    assert.ok(at.x >= 0 && at.y >= 0 && at.x + 32 <= 400 && at.y + 16 <= 300);
    for (const [, other] of got.slice(i + 1)) assert.ok(!overlaps(at, other, 32, 16));
    for (const q of crowd) if (q !== p && q[6] > p[6]) assert.ok(!(at.x < q[1] + 7 && at.x + 32 > q[1] - 7 && at.y < q[0] + 7 && at.y + 16 > q[0] - 7), `${p[2]} covers ${q[2]}`);
  }
});
test('no name goes below the buttons or the card', () => {
  const p = row('a', 500, 500, 90);
  const at = (taken) => nameSides([p], { size: { x: 1000, y: 1000 }, at: () => ({ x: 500, y: 500 }), width: () => 28, tall: 16, taken }).get(p);
  assert.deepEqual(at([]), { x: 509, y: 492 });
  assert.deepEqual(at([[505, 0, 1000, 1000]]), { x: 459, y: 492 }, 'the left side is free');
  assert.equal(at([[0, 0, 1000, 1000]]), undefined);
});
test('a lower tile that stands in for a missing one is drawn from its right part', async (t) => {
  const drawn = [];
  const canvas = { setAttribute() {}, getContext: () => ({ drawImage: (_, ...where) => drawn.push(where) }) };
  const had = ['window', 'document', 'createImageBitmap'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  t.after(() => { for (const [k, d] of had) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; });
  for (const [k, value] of [['window', { devicePixelRatio: 2 }], ['document', { createElement: () => canvas }], ['createImageBitmap', async () => ({ close() {} })]]) Object.defineProperty(globalThis, k, { value, configurable: true });
  const L = { GridLayer: { extend: (methods) => class { constructor() { Object.assign(this, methods); } on() {} } } };
  const held = { getZxy: async (z, x, y) => (`${z}/${x}/${y}` === '10/602/403' ? { data: new Uint8Array(1) } : undefined) };
  const layer = basemapLayer(L, held, { minZoom: 4, maxZoom: 12, tileType: 4 });
  await new Promise((done, fail) => { layer.createTile({ z: 12, x: 2411, y: 1615 }, (e) => (e ? fail(e) : done())); });
  assert.deepEqual(drawn, [[384, 384, 128, 128, 0, 0, 512, 512]]);
});
test('the ancestor of a missing tile: which tile, and which part of it', () => {
  assert.deepEqual(ancestor(12, 2411, 1615, 2), { z: 10, x: 602, y: 403, left: 384, top: 384, size: 128 });
  assert.deepEqual([zoomsToTry(12, 10), zoomsToTry(10, 10), zoomsToTry(6, 10)], [[0, 1, 2], [0], [0]]);
  assert.deepEqual([fullZoomOf({ maxZoom: 7 }), fullZoomOf({ maxZoom: 12 }), lastZoomOf({ maxZoom: 7 })], [7, 10, 9]);
});
test('a tile is looked for up to the zoom that is whole, and no further: then it is the ground', async () => {
  const asked = [];
  const holds = (...have) => ({ getZxy: async (z, x, y) => { asked.push(z); return have.includes(`${z}/${x}/${y}`) ? { data: 'x' } : undefined; } });
  assert.deepEqual((await findTile(holds('10/602/403'), 10, 12, 2411, 1615)).part, ancestor(12, 2411, 1615, 2));
  assert.equal(await findTile(holds('9/301/201'), 10, 12, 2411, 1615), null);
  assert.deepEqual(asked, [12, 11, 10, 12, 11, 10]);
});
test('the made-up land: two runs give the same bytes, and the list names the bytes of the files', async (t) => {
  const [a, b] = [0, 1].map(() => mkdtempSync(join(tmpdir(), 'land-')));
  t.after(() => { for (const d of [a, b]) rmSync(d, { recursive: true, force: true }); });
  await makeArchives(a);
  await makeArchives(b);
  const { createHash } = await import('node:crypto');
  for (const { name, bytes, sha256 } of JSON.parse(readFileSync(join(ENGINE, 'fixture', 'derived', 'tiles', 'tiles.json'), 'utf8')).archives) {
    assert.ok(readFileSync(join(a, name)).equals(readFileSync(join(b, name))), name);
    const file = readFileSync(join(TILES, name));
    assert.deepEqual([file.length, createHash('sha256').update(file).digest('hex')], [bytes, sha256], name);
  }
  assert.deepEqual([FRAME, NO_TILE, typeof archive], [[0, 0, 10, 10], [7, 67, 60], 'function']);
});

// ---- The page in a browser ----
const skip = existsSync(chromium.executablePath()) ? false : 'no browser: PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium';
const dist = mkdtempSync(join(tmpdir(), 'map-scripts-'));
let browser;
let site;
before(async () => {
  if (skip) return;
  const built = spawnSync(process.execPath, [join(ENGINE, 'bin', 'museum.ts'), 'build', '--out', dist], { env: { ...process.env, MUSEUM_ROOT: join(ENGINE, 'fixture') }, encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr);
  site = await listen({ slug: 'testland', dist, tiles: TILES });
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await site?.close(); rmSync(dist, { recursive: true, force: true }); });

/** Opens the map. `routes` answers some addresses in another way. Fails on an error of the page, and on a request to another host. */
async function open(t, { hash = '', routes = {}, edit, wait = true, ...context } = {}) {
  const c = await browser.newContext({ viewport: { width: 1000, height: 900 }, ...context });
  t.after(() => c.close());
  const page = await c.newPage();
  const wrong = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  page.on('request', (r) => { if (!/^(?:data|blob):/.test(r.url()) && new URL(r.url()).origin !== site.origin) wrong.push(`asked ${r.url()}`); });
  for (const [path, answer] of Object.entries(routes)) await page.route((u) => (path.endsWith('*') ? u.pathname.startsWith(path.slice(0, -1)) : u.pathname === path), answer);
  if (edit) await page.route((u) => u.pathname === '/map/', async (r) => { const response = await r.fetch(); await r.fulfill({ response, body: edit(await response.text()) }); });
  await page.goto(`${site.origin}/map/${hash}`);
  if (wait) await page.waitForSelector('#map-part[data-answered]');
  t.after(() => assert.deepEqual(wrong, []));
  return page;
}
const state = (page) => page.getAttribute('#map-part', 'data-answered');
const listed = (page) => page.$$eval('#map-list a', (all) => all.map((a) => a.getAttribute('href')));
const zoom = async (page) => Number((await page.evaluate('location.hash')).slice(1).split('/')[0]);
const settled = (page) => page.waitForTimeout(500);
const gone = (r) => r.fulfill({ status: 404, body: 'gone' });
const words = (page) => page.evaluate(() => JSON.parse(document.querySelector('#map-part').dataset.words));
const status = (page) => page.textContent('#map-status');
const inBrowser = (name, run) => test(`in the browser: ${name}`, { skip }, run);
/** The pixel of a place on the map of the window, while its name stands right of it. */
const pointOf = async (page, name) => { const b = await page.locator('.map-name', { hasText: name }).boundingBox(); return [b.x - 9, b.y + b.height / 2]; };

inBrowser('an answer: the still map goes, the land is drawn, and the list holds what the map shows', async (t) => {
  const page = await open(t);
  assert.equal(await state(page), 'answer');
  assert.deepEqual(await page.$$eval('.map-still, #map-moving, .map-keys, .map-switches', (all) => all.map((e) => e.hidden)), [true, false, false, false, false]);
  assert.deepEqual(await listed(page), ['/place/test-town-alpha/', '/place/test-harbour/', '/place/test-town-beta/']);
  await page.waitForFunction(() => [...document.querySelectorAll('.leaflet-tile-loaded')].some((c) => c.getContext('2d').getImageData(256, 256, 1, 1).data[3] === 255));
  assert.equal(await page.evaluate('location.hash'), '', 'no address before the hand of the visitor');
});
inBrowser('a view without a place is empty, and says so', async (t) => {
  const page = await open(t, { hash: '#9/9.5/9.5' });
  assert.equal(await state(page), 'empty');
  assert.match(await page.textContent('#map-status'), /\S/);
});
for (const [what, routes] of [['the land', { '/tiles/*': gone }], ['the index', { '/map/index.json': gone }], ['the first points', { '/map/first.json': gone }], ['a script of another maker', { '/assets/vendor/pmtiles.js': gone }],
  ['an index of another version', { '/map/index.json': (r) => r.fulfill({ json: { v: 2 } }) }],
  ['the script of the land', { '/assets/basemap.js': gone }], ['a script of the land of today', { '/assets/basemap.js': (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const basemapLayer = () => {};' }) }],
  ['a tile behind the header of the land', { '/tiles/*': (r) => (r.request().headers().range?.startsWith('bytes=0-') ? r.continue() : gone(r)) }]]) {
  inBrowser(`away without ${what}: the still map stays, and nothing is left over`, async (t) => {
    const page = await open(t, { routes });
    await page.waitForSelector('#map-part[data-answered=away]');
    assert.equal(await status(page), (await words(page)).off, 'and it says so');
    assert.deepEqual(await page.$$eval('.map-to-list, .map-still, #map-moving, .map-keys, .map-switches, #map-list', (all) => all.map((e) => e.hidden)), [true, false, true, true, true, true, true]);
  });
}
inBrowser('an old copy of the page or a missing word ends as away', async (t) => {
  for (const edit of [(s) => s.replace('data-v="1"', 'data-v="0"'), (s) => s.replace('&quot;close&quot;:', '&quot;shut&quot;:')]) assert.equal(await state(await open(t, { edit })), 'away');
});
inBrowser('the address: a view, the form of the museum, a zoom outside the archive, an anchor, and a change of it', async (t) => {
  const page = await open(t, { hash: '#8/3.3/6.5' });
  assert.deepEqual((await listed(page)).sort(), ['/monument/test-temple/', '/place/test-ruin-delta/', '/place/test-town-beta/']);
  await page.evaluate(() => { location.hash = '#towns'; });
  await settled(page);
  assert.deepEqual(await page.$$eval('[data-group]', (all) => all.map((b) => b.checked)), [true, false]);
  const far = await open(t, { hash: '#19/7.1/4.1' });
  assert.equal(await state(far), 'answer');
  await far.click('[data-act=north]');
  await settled(far);
  assert.equal(await zoom(far), 9, 'two zooms above the archive is the last');
  const anchor = await open(t, { hash: '#map-list' });
  assert.equal(await anchor.evaluate('location.hash'), '#map-list');
  assert.equal((await listed(anchor)).length, 3);
});
inBrowser('one group alone shows its steps 1 and 2 at every zoom, and loads its file once', async (t) => {
  let asked = 0;
  const page = await open(t, { routes: { '/map/old.json': (r) => { asked++; return r.continue(); } } });
  assert.equal(asked, 0);
  await page.uncheck('[data-group=towns]');
  await settled(page);
  assert.deepEqual(await listed(page), ['/monument/test-temple/', '/place/test-ruin-delta/']);
  await page.check('[data-group=towns]');
  await page.uncheck('[data-group=towns]');
  await settled(page);
  assert.equal(asked, 1);
});
inBrowser('a file of points that fails is said, and the next move asks again', async (t) => {
  let answers = false;
  const page = await open(t, { hash: '#8/3.3/6.5', routes: { '/map/old.json': (r) => (answers ? r.continue() : gone(r)) } });
  const off = await page.evaluate(() => JSON.parse(document.querySelector('#map-part').dataset.words)['part-off']);
  assert.ok((await page.textContent('#map-status')).includes(off));
  answers = true;
  await page.click('[data-act=north]');
  await settled(page);
  assert.ok(!(await page.textContent('#map-status')).includes(off));
  assert.equal((await listed(page)).length, 3);
});
inBrowser('a name with < and " is text on the map, on the card and in the list', async (t) => {
  const name = '<img src=x onerror="document.title=1">';
  const page = await open(t, { hash: '#7/7.1/4.1', routes: { '/map/first.json': (r) => r.fulfill({ json: [[7.1, 4.1, 'place/test-town-alpha', name, 'towns', 1, 90, name, 'ar']] }) } });
  await page.mouse.click(...await pointOf(page, name));
  assert.equal(await page.textContent('#map-card a'), name);
  assert.equal(await page.textContent('#map-list a'), name);
  assert.equal(await page.locator('#map-part img[src=x]').count(), 0);
});
inBrowser('the card: the link, the own name with its language, Escape and the button', async (t) => {
  const page = await open(t, { hash: '#7/7.1/4.1' });
  const at = await pointOf(page, 'Test Town Alpha');
  await page.mouse.click(...at);
  assert.equal(await page.getAttribute('#map-card a', 'href'), '/place/test-town-alpha/');
  assert.deepEqual(await page.$eval('#map-card .map-own', (e) => [e.lang, e.dir, e.textContent]), ['ar', 'auto', 'ألفا']);
  await page.keyboard.press('Escape');
  assert.equal(await page.isHidden('#map-card'), true);
  await page.mouse.click(...at);
  await page.click('#map-card button');
  assert.equal(await page.isHidden('#map-card'), true);
  assert.equal(await page.evaluate('document.activeElement.id'), 'map-moving', 'the focus is not lost');
});
inBrowser('the wheel scrolls the page without the focus, and zooms with it', async (t) => {
  const page = await open(t, { hash: '#5/5/5', viewport: { width: 1000, height: 600 } });
  const { x, y } = await page.locator('#map-moving').boundingBox();
  await page.mouse.move(x + 60, y + 60);
  await page.mouse.wheel(0, 100);
  await settled(page);
  assert.ok(await page.evaluate('scrollY') > 0);
  assert.equal(await page.evaluate('location.hash'), '#5/5/5');
  await page.evaluate('scrollTo(0, 0)');
  await page.focus('#map-moving', { preventScroll: true });
  await page.evaluate('scrollTo(0, 0)');
  await page.mouse.wheel(0, -200);
  await settled(page);
  assert.equal(await page.evaluate('scrollY'), 0);
  const near = await zoom(page);
  assert.ok(near > 5);
  // Without the focus again it scrolls the page again.
  await page.evaluate('document.activeElement.blur()');
  await page.mouse.wheel(0, 100);
  await settled(page);
  assert.deepEqual([await zoom(page), await page.evaluate('scrollY') > 0], [near, true]);
});
inBrowser('a mouse drags the map', async (t) => {
  const page = await open(t, { hash: '#8/5/5', reducedMotion: 'reduce' }); // without the glide after the hand
  const { x, y } = await page.locator('#map-moving').boundingBox();
  await page.mouse.move(x + 100, y + 100);
  await page.mouse.down();
  await page.mouse.move(x + 200, y + 160, { steps: 5 });
  await page.mouse.up();
  await settled(page);
  const [, lat, lon] = (await page.evaluate('location.hash')).split('/').map(Number);
  assert.ok(lat > 5 && lon < 5, `${lat}, ${lon}`);
});
inBrowser('the keys of the map: the arrows, + and −, while it has the focus', async (t) => {
  const page = await open(t, { hash: '#6/5/5' });
  await page.focus('#map-moving');
  await page.keyboard.press('+');
  await settled(page);
  assert.equal(await zoom(page), 7);
  await page.keyboard.press('ArrowUp');
  await settled(page);
  assert.ok(Number((await page.evaluate('location.hash')).split('/')[1]) > 5);
});
inBrowser('one finger scrolls the page and leaves the map, two fingers zoom the map', async (t) => {
  const page = await open(t, { hash: '#5/5/5', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const box = await page.locator('#map-moving').boundingBox();
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const centre = () => page.evaluate(() => document.querySelector('#map-moving .leaflet-map-pane').style.transform);
  const before = await centre();
  await touch('touchStart', [cx, cy]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [cx, cy - i * 15]);
  await touch('touchEnd');
  await settled(page);
  assert.ok(await page.evaluate('scrollY') > 60, 'the page has scrolled');
  assert.equal(await centre(), before, 'the map has not moved');
  await page.evaluate('scrollTo(0, 0)');
  await settled(page);
  await touch('touchStart', [cx - 40, cy], [cx + 40, cy]);
  for (let i = 1; i <= 10; i++) await touch('touchMove', [cx - 40 - i * 10, cy], [cx + 40 + i * 10, cy]);
  await touch('touchEnd');
  await settled(page);
  assert.ok(await zoom(page) > 5, 'the map is closer');
});
inBrowser('with reduced motion a step is there at once; without it the map glides', async (t) => {
  const moving = async (reducedMotion) => {
    const page = await open(t, { hash: '#7/5/5', reducedMotion });
    return page.evaluate(() => {
      const where = () => document.querySelector('.leaflet-map-pane').style.transform;
      const before = where();
      document.querySelector('[data-act=north]').click();
      const at = where();
      return [at !== before, document.querySelectorAll('.leaflet-pan-anim, .leaflet-zoom-anim').length > 0];
    });
  };
  assert.deepEqual(await moving('reduce'), [true, false]);
  assert.equal((await moving('no-preference'))[1], true);
});
inBrowser('a change of the theme brings the other land and its colours, and ends as away when that land is gone', async (t) => {
  const asked = [];
  const page = await open(t, { colorScheme: 'light', routes: { '/tiles/dark-20261227.pmtiles': (r) => { asked.push('dark'); return r.continue(); } } });
  const ground = () => page.$eval('#map-part', (e) => e.style.getPropertyValue('--map-ground'));
  assert.deepEqual([asked.length, await ground()], [0, '#ffffff']);
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForFunction(() => document.querySelector('#map-part').style.getPropertyValue('--map-ground') === '#16181c');
  assert.ok(asked.length > 0);
  assert.equal(await state(page), 'answer');
  const other = await open(t, { colorScheme: 'light', routes: { '/tiles/dark-20261227.pmtiles': gone } });
  await other.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await other.waitForSelector('#map-part[data-answered=away]');
  assert.deepEqual([await other.isVisible('.map-still'), await other.isHidden('#map-moving'), await status(other)], [true, true, (await words(other)).off]);
  const held = await open(t, { colorScheme: 'light', routes: { '/tiles/dark-20261227.pmtiles': gone } });
  await held.focus('[data-act=north]');
  await held.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await held.waitForSelector('#map-part[data-answered=away]');
  assert.equal(await held.evaluate('document.activeElement.id'), 'map-status', 'the focus is not lost');
});
inBrowser('the lines of a year are asked for only when the visitor turns them on', async (t) => {
  let asked = 0;
  const page = await open(t, { routes: { '/map/lines/test-shires.json': (r) => { asked++; return r.continue(); } } });
  assert.deepEqual([asked, await page.isChecked('[data-lines]')], [0, false]);
  const drawing = () => page.$eval('.leaflet-overlay-pane canvas', (c) => c.toDataURL());
  const before = await drawing();
  await page.check('[data-lines]');
  await settled(page);
  assert.notEqual(await drawing(), before, 'the lines are drawn');
  assert.deepEqual([asked, await page.isChecked('[data-lines]')], [1, true]);
  await page.uncheck('[data-lines]');
  await settled(page);
  assert.equal(await drawing(), before, 'and gone again');
});
inBrowser('lines that do not come are said as lines, and the switch is off again', async (t) => {
  const page = await open(t, { routes: { '/map/lines/test-shires.json': gone } });
  await page.click('[data-lines]');
  await settled(page);
  assert.deepEqual([await page.isChecked('[data-lines]'), await status(page)], [false, (await words(page))['lines-off']]);
});
inBrowser('lines that fail after the map is away do not write over its sentence', async (t) => {
  let fail;
  const page = await open(t, { colorScheme: 'light', routes: { '/map/lines/test-shires.json': (r) => { fail = () => gone(r); }, '/tiles/dark-20261227.pmtiles': gone } });
  await page.click('[data-lines]');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForSelector('#map-part[data-answered=away]');
  await fail();
  await settled(page);
  assert.equal(await status(page), (await words(page)).off);
});
inBrowser('while a file of points is on its way, the list and the status speak of this view', async (t) => {
  let answer;
  const page = await open(t, { hash: '#7/7.1/4.1', routes: { '/map/old.json': (r) => { answer = () => r.continue(); } } });
  assert.deepEqual(await listed(page), ['/place/test-town-alpha/', '/place/test-harbour/']);
  await page.evaluate(() => { location.hash = '#8/3.3/6.5'; });
  await settled(page);
  const { count, loading } = await words(page);
  assert.deepEqual([await listed(page), await status(page)], [['/place/test-town-beta/'], `${say(count, 1)} ${loading}`]);
  await answer();
  await settled(page);
  assert.deepEqual([(await listed(page)).length, await status(page)], [3, say(count, 3)]);
});
inBrowser('some tiles that do not come are said', async (t) => {
  let some = 0;
  const page = await open(t, { hash: '#7/5/5', routes: { '/tiles/*': (r) => (r.request().headers().range?.startsWith('bytes=0-') || some++ ? r.continue() : gone(r)) } });
  await settled(page);
  const { count, 'land-off': off } = await words(page);
  assert.deepEqual([await state(page), await status(page)], ['answer', `${say(count, 3)} ${off}`]);
});
inBrowser('at most 1,200 points are drawn and 40 are listed, and the status says how many there are', async (t) => {
  const rows = Array.from({ length: 1500 }, (_, i) => [2 + (i % 50) / 10, 2 + Math.floor(i / 50) / 6, `place/p${i}`, `P${i}`, 'towns', 1, 50, null, null]);
  const page = await open(t, { routes: { '/map/first.json': (r) => r.fulfill({ json: rows }) } });
  assert.equal(await status(page), say((await words(page))['count-most'], 1200, 1500));
  assert.equal((await listed(page)).length, 40);
});
inBrowser('an arrow key with reduced motion moves the map at once; without it the map glides', async (t) => {
  const moving = async (reducedMotion) => {
    const page = await open(t, { hash: '#7/5/5', reducedMotion });
    await page.focus('#map-moving');
    // Leaflet stops the event on the document. The window hears it first, and looks when every listener is through.
    await page.evaluate(() => {
      const where = () => document.querySelector('.leaflet-map-pane').style.transform;
      const before = where();
      window.addEventListener('keydown', () => setTimeout(() => { window.heard = [where() !== before, document.querySelectorAll('.leaflet-pan-anim').length > 0]; }), true);
    });
    await page.keyboard.press('ArrowUp');
    return (await page.waitForFunction(() => window.heard)).jsonValue();
  };
  assert.deepEqual(await moving('reduce'), [true, false]);
  assert.equal((await moving('no-preference'))[1], true);
});
inBrowser('a browser that refuses the address still gets its view, and a held key asks for few addresses', async (t) => {
  const page = await open(t, { hash: '#8/3.3/6.5', reducedMotion: 'reduce' });
  await page.evaluate(() => { history.replaceState = () => { throw new DOMException('too often', 'SecurityError'); }; });
  await page.focus('#map-moving');
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowUp');
  await settled(page);
  assert.deepEqual(await listed(page), ['/place/test-town-alpha/'], 'the list is that of the last view');
  const other = await open(t, { hash: '#7/5/5', reducedMotion: 'reduce' });
  await other.evaluate(() => { window.calls = 0; const real = history.replaceState.bind(history); history.replaceState = (...a) => { window.calls++; real(...a); }; });
  await other.focus('#map-moving');
  for (let i = 0; i < 30; i++) await other.keyboard.press(i % 2 ? 'ArrowUp' : 'ArrowRight');
  await settled(other);
  const calls = await other.evaluate('window.calls');
  assert.ok(calls >= 1 && calls < 30, `${calls} calls`);
  assert.match(await other.evaluate('location.hash'), /^#7\//);
});
inBrowser('the address holds the group that is on alone, and opens with it', async (t) => {
  const page = await open(t, { hash: '#towns' });
  await page.click('[data-act=in]');
  await settled(page);
  const hash = await page.evaluate('location.hash');
  assert.match(hash, /^#\d+\/[\d.]+\/[\d.]+\/towns$/);
  const other = await open(t, { hash });
  assert.deepEqual(await other.$$eval('[data-group]', (all) => all.map((b) => b.checked)), [true, false]);
  await other.check('[data-group=old]');
  await settled(other);
  assert.match(await other.evaluate('location.hash'), /^#\d+\/[\d.]+\/[\d.]+$/, 'with both groups on, the address names none');
});
inBrowser('the buttons of the zoom say when the end is reached, and keep the focus', async (t) => {
  const page = await open(t, { hash: '#8/5/5' });
  const ends = () => page.$$eval('[data-act=in], [data-act=out]', (all) => all.map((b) => b.getAttribute('aria-disabled')));
  assert.deepEqual(await ends(), ['false', 'false']);
  await page.click('[data-act=in]');
  await settled(page);
  assert.deepEqual([await ends(), await page.evaluate('document.activeElement.dataset.act')], [['true', 'false'], 'in']);
});
inBrowser('no name lies below a button, and the names are measured again when a typeface comes', async (t) => {
  const page = await open(t, { viewport: { width: 320, height: 568 } });
  const covered = await page.evaluate(() => {
    const boxes = (s) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect());
    return boxes('.map-name').filter((a) => boxes('.map-keys button').some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)).length;
  });
  assert.equal(covered, 0);
  await page.evaluate(() => { document.querySelector('.map-names').firstChild.dataset.old = ''; document.fonts.dispatchEvent(new Event('loadingdone')); });
  await settled(page);
  assert.equal(await page.locator('.map-names [data-old]').count(), 0);
});
