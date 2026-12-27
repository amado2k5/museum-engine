// The check `map` of the built site: each fault is put into a small build that passes, and the check must find it. Then the stand-ins for
// the archives that the browser check serves.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { PMTiles } from 'pmtiles';
import { rangeOf, serveSite, standIns, stateOf, statesOf } from '../tools/check/browser.ts';
import { scriptedParts, type Scripted } from '../tools/check/check-pages.ts';
import { MAP_SCRIPTS, mapFaults, lastZoom, mapPartOfPage, mapScriptOf, packedBytes, viewFault, type MapFacts } from '../tools/check/map.ts';
import { join } from 'node:path';
import { ENGINE } from '../tools/lib/paths.ts';

const [LIGHT, DARK] = ['light-20261227.pmtiles', 'dark-20261227.pmtiles'];
const HTML = `<div data-fills="map" data-tiles-light="/tiles/${LIGHT}" data-tiles-dark="/tiles/${DARK}"><div class="map-still"><svg></svg></div><div id="map-moving"></div>
<p>The Sanjak &amp; its <b>borders</b>.</p><p>Sources: Land by <a href="https://x.example/">© OpenStreetMap contributors</a>, ODbL 1.0.</p><div class="map-lists"><a href="/place/a/">A</a></div><div id="map-list"></div></div>`;
const point = (id: string, group = 'g', lat = 1, lon = 2) => [lat, lon, id, id, group, 2, 1, null, null];
const INDEX = { v: 1, tiles: { light: `/tiles/${LIGHT}`, dark: `/tiles/${DARK}` }, first: '/map/first.json', files: [{ file: '/map/g.json', box: [0, 0, 5, 5], group: 'g' }] };
const FILES: Record<string, unknown> = { '/map/index.json': INDEX, '/map/first.json': [point('place/a')], '/map/g.json': [point('place/a')], '/place/a/index.html': 'x', '/search/map.json': {}, '/assets/a.js': 'x' };
const facts = (more: Partial<MapFacts> = {}, files: Record<string, unknown> = {}): MapFacts => {
  const all = { ...FILES, ...files };
  return { promises: { atlas: { page: '/map/', index: '/map/index.json' }, search: ['/search/map.json'] }, list: { v: 1, credit: 'Land by © OpenStreetMap contributors, ODbL 1.0.', archives: [LIGHT, DARK].map((name) => ({ name, sha256: '', bytes: 1 })) },
    notes: ['The Sanjak & its borders.'], read: (p) => (all[p] === undefined ? undefined : Buffer.isBuffer(all[p]) ? all[p] : Buffer.from(typeof all[p] === 'string' ? all[p] : JSON.stringify(all[p]))), isPlace: (u) => u === '/place/a/', scripts: ['/assets/a.js'], others: [], ...more };
};
const one = (html: string | undefined, o: MapFacts, why: RegExp) => { const f = mapFaults(html, o); assert.equal(f.length, 1, f.join('\n')); assert.match(f[0]!, why); };

test('a whole map has no fault', () => assert.deepEqual(mapFaults(HTML, facts()), []));
test('a search file that is promised and not built is a fault, with a map and without one', () => {
  const gone = { '/search/map.json': undefined };
  one(HTML, facts({}, gone), /promises the search file \/search\/map\.json, which is not in the build/);
  one(undefined, facts({ list: undefined, promises: { atlas: false, search: ['/search/map.json'] } }, gone), /\/search\/map\.json/);
});
test('without a land the promise must be false, and no page loads a script of the map', () => {
  assert.deepEqual(mapFaults(undefined, facts({ list: undefined, promises: { atlas: false } })), []);
  for (const promises of [{ atlas: { page: '/map/', index: '/map/index.json' } }, {}, undefined]) one(HTML, facts({ list: undefined, promises }), /must say "atlas": false/);
  one(undefined, facts({ list: undefined, promises: { atlas: false }, others: [['/x/', 'loads /assets/atlas.js']] }), /the museum has no map/);
});
test('with a land the promise has exactly the page and the index', () => {
  for (const atlas of [false, undefined, { page: '/map/' }, { page: '/map/', index: '/map/index.json', top: 1 }]) one(HTML, facts({ promises: { atlas } }), /must be \{ "page": "\/map\/", "index": "\/map\/index\.json" \}/);
});
test('the promised page or index is not in the build', () => {
  one(undefined, facts(), /the page \/map\/.* is not in the build/);
  one(HTML, facts({}, { '/map/index.json': undefined }), /the index \/map\/index\.json.* is not in the build/);
});
test('what the page must hold: the part, the still map, the note, the whole credit, both archives, a link to a place', () => {
  one(HTML.replace('data-fills="map"', ''), facts(), /no element with data-fills="map"/);
  one(HTML.replace('<svg></svg>', 'words'), facts(), /has no still map/);
  one(HTML.replace('borders', 'edges'), facts(), /does not say the first note/);
  one(HTML.replace(', ODbL 1.0', ''), facts(), /does not say the whole credit/);
  one(HTML.replace(`"/tiles/${DARK}"`, '""'), facts(), /does not name the archive \/tiles\/dark-/);
  one(HTML.replace('<a href="/place/a/">A</a>', '<a href="/area/n/">N</a>').replace('id="map-list">', 'id="map-list"><a href="/place/a/">A</a>'), facts(), /no link to a place in \.map-lists/);
});
test('the index: another archive, a file that is missing, too large, outside its box, with two groups, with another group, a point without a page', () => {
  one(HTML, facts({}, { '/map/index.json': { ...INDEX, tiles: { light: `/tiles/${LIGHT}`, dark: '/tiles/dark-1.pmtiles' } } }), /index\.json does not name the archive/);
  one(HTML, facts({}, { '/map/g.json': undefined }), /names \/map\/g\.json, which is not in the build/);
  one(HTML, facts({}, { '/map/first.json': undefined }), /names \/map\/first\.json/);
  one(HTML, facts({}, { '/map/g.json': `[${' '.repeat(100_000)}]` }), /has 100002 bytes; the most is 100000/);
  one(HTML, facts({}, { '/map/g.json': [point('place/a', 'g', 6)] }), /place\/a lies outside the box/);
  one(HTML, facts({}, { '/map/g.json': [point('place/a'), point('place/a', 'h')] }), /more than one group: g, h/);
  one(HTML, facts({}, { '/map/g.json': [point('place/a', 'h')] }), /holds the group "h", and the index says "g"/);
  one(HTML, facts({}, { '/map/first.json': [point('place/b')] }), /the point place\/b has no page/);
});
test('a map without a place of step 1: the smoke test would find it only after the deploy', () => {
  one(HTML, facts({}, { '/map/first.json': [] }), /\/map\/first\.json holds no point.*step 1/);
  one(HTML, facts({}, { '/map/first.json': '[\n]\n' }), /holds no point/);
});
test('a script of the map on another page', () => {
  one(HTML, facts({ others: [['/', 'loads /assets/vendor/leaflet.js']] }), /the page \/ loads \/assets\/vendor\/leaflet\.js/);
  assert.equal(mapScriptOf('<script defer src="/assets/vendor/pmtiles.js"></script>'), '/assets/vendor/pmtiles.js');
  assert.equal(mapScriptOf('<script src="/assets/site.js"></script>'), undefined);
  // Without this a second page with the mark would stand outside both budgets.
  assert.equal(mapPartOfPage('<div data-fills="map"></div>'), 'has data-fills="map"');
  assert.equal(mapPartOfPage('<div data-fills="search"></div>'), undefined);
  // A museum without a land may call its own outline map "map"; a script of the moving map is out of place there too.
  assert.equal(mapPartOfPage('<div data-fills="map"></div>', false), undefined);
  assert.equal(mapPartOfPage('<div data-fills="map"></div><script src="/assets/atlas.js"></script>', false), 'loads /assets/atlas.js');
});
test('the budget: 75,000 compressed bytes pass, and one more does not', () => {
  // Bytes that no program makes smaller, so that one byte more is one byte more.
  const noise = randomBytes(MAP_SCRIPTS);
  const read = (size: number) => ({ '/assets/a.js': noise.subarray(0, size) });
  let size = MAP_SCRIPTS - 100;
  while (packedBytes(['/assets/a.js'], facts({}, read(size)).read) < MAP_SCRIPTS) size++;
  assert.equal(packedBytes(['/assets/a.js'], facts({}, read(size)).read), MAP_SCRIPTS);
  assert.deepEqual(mapFaults(HTML, facts({}, read(size))), []);
  one(HTML, facts({}, read(size + 1)), /have 75001 bytes compressed; the most is 75000/);
});

const VIEWS = { index: { ...INDEX, frame: [0, 0, 10, 10], groups: [{ id: 'towns', label: 'Towns' }] } as never, lastZoom: 9, readAddress: (hash: string) => (hash === 'coast' ? { group: 'towns' } : hash === 'far' ? { view: [8, 50, 50] } : null) };
test('a fragment on the page of the map: a view inside the frame and the zooms, and a form of the museum', () => {
  for (const right of ['8/7.1/4.1', '0/0/0', '9/10/10', '8/7.1/4.1/towns', 'coast']) assert.equal(viewFault(right, VIEWS), undefined, right);
  for (const wrong of ['tows', '8/7.1', '8/7.1/4.1/tows', '8/7.1/4.1/', '8/91/4', '']) assert.match(viewFault(wrong, VIEWS) ?? '', /is no view of the map/, wrong);
  assert.match(viewFault('10/7.1/4.1', VIEWS)!, /asks for the zoom 10, and the map has the zooms 0 to 9/);
  for (const out of ['8/10.1/4', '8/-0.1/4', '8/4/10.1', '8/4/-0.1']) assert.match(viewFault(out, VIEWS)!, /outside the frame of the map/, out);
  assert.match(viewFault('far', VIEWS)!, /leads to 50, 50, outside the frame/, 'a view of the museum is held to the frame too');
  assert.match(viewFault('coast', { ...VIEWS, readAddress: null })!, /is no view/);
});
test('the last zoom is two above the last one of the archives', () => assert.deepEqual([lastZoom([4, 7]), lastZoom([4, 12])], [9, 14]));

const entry = { fills: 'map', page: '/map/#7/1/1', service: 'map', ready: 'x', region: 'x', empty: '/map/#9/9/9' } satisfies Scripted;
test('the moving map has four states, and waits while the museum has no land; every other part counts', () => {
  assert.deepEqual(statesOf(entry), ['answer', 'empty', 'away', 'no-land']);
  assert.deepEqual(statesOf({ service: 'search' }), ['answer', 'empty', 'away']);
  assert.deepEqual(stateOf(entry, 'no-land'), { url: '/map/#7/1/1', reply: undefined });
  const search = { ...entry, service: 'search' };
  assert.deepEqual(scriptedParts({ families: {}, scripted: [entry, search] }, false), [search]);
  assert.deepEqual(scriptedParts({ families: {}, scripted: [entry, search] }, true), [entry, search]);
});
test('a range: from and to, to the end, the last bytes, cut at the end of the file, and outside it', () => {
  assert.deepEqual([rangeOf('bytes=0-9', 100), rangeOf('bytes=90-', 100), rangeOf('bytes=-10', 100), rangeOf('bytes=0-16383', 100)], [[0, 9], [90, 99], [90, 99], [0, 99]]);
  assert.deepEqual([rangeOf('bytes=100-200', 100), rangeOf('bytes=9-1', 100), rangeOf(undefined, 100), rangeOf('lines=1-2', 100)], [null, null, undefined, undefined]);
});
test('the server of the browser check answers a part with 206 and its place, and 416 outside the file', async (t) => {
  const { base, server } = await serveSite(join(ENGINE, 'fixture'), standIns([LIGHT, DARK], [0, 0, 10, 10]));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const ask = (range?: string, name = LIGHT) => fetch(`${base}/tiles/${name}`, range ? { headers: { range } } : {});
  const part = await ask('bytes=0-6');
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 0-6/6954', 'PMTiles']);
  assert.deepEqual([(await ask('bytes=7000-7001')).status, (await ask()).status, (await ask(undefined, 'other.pmtiles')).status], [416, 200, 404]);
});
test('the stand-in of a museum with another frame lies in the frame of the museum', async () => {
  const bytes = standIns(['dark-20270101.pmtiles'], [33.5, 30.7, 44.5, 38.9]).get('/tiles/dark-20270101.pmtiles')!;
  const header = await new PMTiles({ getKey: () => 'x', getBytes: async (at, n) => ({ data: new Uint8Array(bytes.subarray(at, at + n)).buffer }) }).getHeader();
  assert.deepEqual([header.minZoom, header.maxZoom, header.minLon, header.minLat, header.maxLon, header.maxLat], [4, 12, 31.5, 29.2, 46.5, 40.4]);
});
