// The page of the moving map (site/kit/atlas.ts): what the kit prints and writes, what stops the build, and Testland with and without its land.
import './lib/own-work.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { mapPartOf, SCRIPT_WORDS, type MapOptions } from '../site/kit/atlas.ts';
import { h } from '../site/lib/html.ts';
import type { R } from '../site/lib/store.ts';
import { ENGINE } from '../tools/lib/paths.ts';

const FIXTURE = join(ENGINE, 'fixture');
const top = mkdtempSync(join(tmpdir(), 'map-page-'));
after(() => rmSync(top, { recursive: true, force: true }));
let n = 0;
/** A copy of what mapPart reads of Testland. `change` puts a fault into it. */
function museum(change: (file: (path: string, edit?: (v: any) => unknown) => void, root: string) => void = () => {}): string {
  const root = join(top, String(n++));
  for (const f of ['ingest/maps.json', 'derived/tiles', 'derived/geo', 'site/map-styles.json']) cpSync(join(FIXTURE, f), join(root, f), { recursive: true });
  mkdirSync(join(root, 'site', 'scripts'));
  writeFileSync(join(root, 'site', 'scripts', 'own.js'), '');
  change((path, edit) => {
    if (!edit) { rmSync(join(root, path)); return; }
    const v = JSON.parse(readFileSync(join(root, path), 'utf8'));
    writeFileSync(join(root, path), JSON.stringify(edit(v) ?? v));
  }, root);
  return root;
}
const NAME = 'A <b>"bold"</b> town';
const town = { id: 'place/a', kind: 'town', label: NAME, url: '/place/a/', geo: [1, 2], geop: 'exact' } as unknown as R;
function made(root: string, more: Partial<MapOptions> = {}, records: R[] = [town]) {
  const files = new Map<string, string>();
  const counts: Record<string, number> = {};
  const ctx = { config: { map: { frame: [0, 0, 10, 10] } }, museum: {}, out: { write: (p: string, b: string | Buffer) => { files.set(p, String(b)); } }, count: (k: string, x = 1) => { counts[k] = x; }, records: (c: string) => (c === 'place' ? records : []) };
  const parts = mapPartOf(root, ctx as unknown as Parameters<typeof mapPartOf>[1], { still: h`<img src="/still.png" alt="x" width="1" height="1">`, lists: h`<ul>${records.map((r) => h`<li><a href="${r.url}">${r.label}</a></li>`)}</ul>`, groups: [{ id: 'towns', label: 'Towns & <i>more</i>' }], cut: () => ({ file: 'towns', group: 'towns', step: 2, rank: 1 }), ...more });
  return { ...parts, html: parts.part.s, files, counts };
}

test('the page holds everything that a visitor needs, in its order, and no switch, note or credit is made by a script', () => {
  const { html, moving, scripts, styles, files, counts } = made(museum(), { address: 'own.js' });
  assert.equal(moving, true);
  const order = ['class="map-to-list"', 'class="map-still"', 'id="map-moving"', 'class="map-keys"', 'id="map-card"', 'id="map-status"', 'id="map-groups"', 'id="map-lines"', 'class="map-notes"', 'class="map-credit"', 'class="map-lists"', 'id="map-list"'];
  const at = order.map((x) => html.indexOf(x));
  assert.ok(at.every((x, i) => x > (at[i - 1] ?? 0)), at.join());
  assert.deepEqual([...html.matchAll(/data-act="(\w+)"/g)].map((m) => m[1]), ['in', 'out', 'north', 'south', 'west', 'east', 'whole']);
  assert.match(html, /<div class="map-keys" role="group" aria-label="Move the map" hidden>/);
  assert.match(html, /data-lines="\/map\/lines\/test-shires\.json"> Shires of Testland, 2020<\/label> <span>Test Dataset, CC0 1\.0\. The shires of Testland are made up\.<\/span>/);
  assert.match(html, /<a href="https:\/\/www\.openstreetmap\.org\/copyright" rel="external">© OpenStreetMap contributors<\/a>, ODbL 1\.0/);
  assert.match(html, /data-point-light="#1a1a1a" data-point-dark="#ececec" data-ground-light="#ffffff" data-ground-dark="#16181c"/);
  assert.deepEqual([...scripts.s.matchAll(/<script (defer|type="module") src="([^"]+)"/g)].map((m) => `${m[1]} ${m[2]}`), ['defer /assets/vendor/leaflet.js', 'defer /assets/vendor/pmtiles.js', 'type="module" /assets/own.js', 'type="module" /assets/basemap.js', 'type="module" /assets/atlas.js']);
  assert.deepEqual(styles, ['/assets/vendor/leaflet.css', '/assets/atlas.css']);
  assert.deepEqual([...files.keys()].sort(), ['assets/atlas.css', 'assets/atlas.js', 'assets/basemap.js', 'assets/vendor/leaflet.css', 'assets/vendor/leaflet.js', 'assets/vendor/licences.txt', 'assets/vendor/pmtiles.js', 'map/first.json', 'map/index.json', 'map/lines/test-shires.json', 'map/towns.json']);
  assert.ok(![...files.values()].some((b) => b.includes('sourceMappingURL')));
  assert.deepEqual([counts['map: points'], counts['map: files of points'], counts['map: left out, cut']], [1, 2, 0]);
});
test('a name and a label with < and " stand in the page as text, and in the files as they are', () => {
  const { html, files } = made(museum());
  assert.ok(html.includes('A &lt;b&gt;&quot;bold&quot;&lt;/b&gt; town') && html.includes('Towns &amp; &lt;i&gt;more&lt;/i&gt;'));
  assert.ok(!html.includes('<b>') && !html.includes('<i>'));
  assert.equal(JSON.parse(files.get('map/towns.json')!)[0][3], NAME);
});
test('the words of the script stand in the page, all that the script asks for', () => {
  const words = JSON.parse(/data-words="([^"]*)"/.exec(made(museum()).html)![1]!.replaceAll('&quot;', '"'));
  assert.deepEqual(Object.keys(words), [...SCRIPT_WORDS]);
  const asked = /const WORDS = \[([^\]]*)\]/.exec(readFileSync(join(ENGINE, 'site', 'scripts', 'atlas.js'), 'utf8'))![1]!;
  assert.deepEqual(asked.split(',').map((x) => x.trim().slice(1, -1)), [...SCRIPT_WORDS]);
});
test('the lines of the roads, where the museum asks for them: a line that is not certain is drawn broken (contracts/routes.md, section 3.5)', () => {
  assert.ok(!made(museum()).files.has('map/lines/routes.json'), 'nobody asked');
  const { html, files } = made(museum((f) => f('ingest/maps.json', (v) => { v.routes = { asked_in: 'made up for the tests', secondary: true }; })));
  assert.match(html, /data-lines="\/map\/lines\/routes\.json"> Roman roads \(a broken line is a scholar&#39;s reconstruction\)<\/label> <span>source\/itiner-e, CC BY 4\.0\.<\/span>/);
  const { lines, broken } = JSON.parse(files.get('map/lines/routes.json')!);
  assert.deepEqual([lines.coordinates.length, broken.coordinates.length], [2, 2]);
  assert.match(readFileSync(join(ENGINE, 'site', 'scripts', 'atlas.js'), 'utf8'), /pen\(broken, \{ dashArray: '6 6' \}\)/);
});
test('without the list of the land: the still map, the notes, the lists, and nothing else', () => {
  const { html, moving, scripts, styles, files } = made(museum((f) => f('derived/tiles/tiles.json')));
  assert.deepEqual([moving, scripts.s, styles, files.size], [false, '', [], 0]);
  assert.match(html, /map-still.*map-notes.*Testland has no borders.*map-lists/s);
  assert.doesNotMatch(html, /data-fills|map-moving|map-credit|map-switches|map-to-list/);
});
test('a fieldset without a row is not printed', () => {
  const { html } = made(museum((f) => f('ingest/maps.json', (v) => { delete v.overlays; })), {}, []);
  assert.doesNotMatch(html, /<fieldset/);
});

const stops = (what: string, change: Parameters<typeof museum>[0], why: RegExp, more: Partial<MapOptions> = {}) => test(`the build stops: ${what}`, () => assert.throws(() => made(museum(change), more), why));
const SHIRES = 'derived/geo/overlays/test-shires.json';
for (const key of ['date', 'source', 'licence', 'lines']) stops(`an overlay without "${key}"`, (f) => f(SHIRES, (v) => { delete v[key]; }), new RegExp(`test-shires\\.json has no "${key}"`));
stops('an overlay from OpenStreetMap', (f) => f(SHIRES, (v) => { v.source = 'geoBoundaries: OpenStreetMap, Wambacher'; }), /names OpenStreetMap as its source/);
stops('an overlay that is not there', (f) => f(SHIRES), /is named in ingest\/maps\.json and is not there/);
stops('a museum with a land and no note', (f) => f('ingest/maps.json', (v) => { delete v.notes; }), /has no note/);
stops('a museum with a land and no colours', (f) => f('site/map-styles.json'), /no site\/map-styles\.json/);
stops('a row of no_points that names no kind', (f) => f('ingest/maps.json', (v) => { v.no_points = ['kind:cemetary']; }), /the row "kind:cemetary", which names no kind and no flag/);
stops('a file of the option "address" that is not there', () => {}, /names gone\.js, which is not in site\/scripts\//, { address: 'gone.js' });

test('the licence file holds the whole texts of the three packages', () => {
  const text = readFileSync(join(ENGINE, 'site', 'kit', 'map-licences.txt'), 'utf8');
  for (const p of ['leaflet', 'fflate']) assert.ok(text.includes(readFileSync(join(ENGINE, 'node_modules', p, 'LICENSE'), 'utf8').replaceAll('\r', '').trim()), p);
  for (const p of ['Leaflet', 'PMTiles', 'fflate']) assert.ok(text.includes(`${p} ${JSON.parse(readFileSync(join(ENGINE, 'node_modules', p.toLowerCase(), 'package.json'), 'utf8')).version} (`), p);
  assert.match(text, /Copyright 2021 Protomaps LLC\n\nRedistribution and use[\s\S]*POSSIBILITY OF SUCH DAMAGE\./);
});

const tool = (root: string, ...args: string[]) => spawnSync(process.execPath, [join(ENGINE, 'bin', 'museum.ts'), ...args], { env: { ...process.env, MUSEUM_ROOT: root }, encoding: 'utf8' });
const filesOf = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(dir.length + 1)).sort();
test('two builds of Testland give the same bytes of the map', () => {
  const [a, b] = ['a', 'b'].map((x) => { const out = join(top, `dist-${x}`); const r = tool(FIXTURE, 'build', '--out', out); assert.equal(r.status, 0, r.stderr); return out; }) as [string, string];
  const names = filesOf(join(a, 'map'));
  assert.deepEqual(names, ['first.json', 'index.html', 'index.json', 'lines/test-shires.json', 'old.json']);
  for (const f of names) assert.ok(readFileSync(join(a, 'map', f)).equals(readFileSync(join(b, 'map', f))), f);
  assert.equal(JSON.parse(readFileSync(join(a, '_meta', 'build.json'), 'utf8')).page_families['map: points'], 5);
  assert.match(readFileSync(join(a, 'about', 'licences', 'index.html'), 'utf8'), /href="\/assets\/vendor\/licences\.txt"/);
  // Links to views of the map: Testland's own pass, and each wrong one is found by its check.
  const good = tool(FIXTURE, 'check:built', '--dist', a, 'links', 'html', 'map');
  assert.equal(good.status, 0, good.stdout);
  const put = (page: string, ...links: string[]) => { const at = join(a, page); writeFileSync(at, readFileSync(at, 'utf8').replace('</main>', `<p>${links.map((x) => `<a href="${x}">x</a>`).join(' ')}</p></main>`)); };
  put('index.html', '/map/#8/7.1/4.1/old', '/map/#map-list', '/map/#tows', '/map/#8/60/4', '/map/#12/7/4', '/about/#towns', '/about/#8/7.1/4.1');
  put('map/index.html', '#towns', '#9/7/4', '#villages');
  const bad = tool(FIXTURE, 'check:built', '--dist', a, 'links', 'html');
  const said = bad.stdout.split('\n').filter((l) => /a link to/.test(l)).map((l) => /a link to (?:the missing anchor )?"?([^",]+)/.exec(l)![1]);
  assert.deepEqual(said, ['#villages', '/map/#tows', '/map/#8/60/4', '/map/#12/7/4', '/about/#towns', '/about/#8/7.1/4.1'], bad.stdout);
  // A reader that needs a browser cannot be asked: the check says so, and the museum's own form is refused.
  writeFileSync(join(a, 'assets', 'map-address.js'), 'document.title; export const readAddress = () => ({ group: "towns" });');
  const broken = tool(FIXTURE, 'check:built', '--dist', a, 'map');
  assert.match(broken.stdout, /map-address\.js cannot be read outside a browser/);
});
test('Testland without its land is whole and green: no script, no style and no file of the map', () => {
  const root = join(ENGINE, `.testland-${process.pid}`); // beside the engine, because site/museum.ts of Testland imports the reference theme by its path
  try {
    cpSync(FIXTURE, root, { recursive: true, filter: (f) => !f.startsWith(join(FIXTURE, 'dist')) });
    rmSync(join(root, 'derived', 'tiles', 'tiles.json'));
    const promises = JSON.parse(readFileSync(join(root, 'site', 'promises.json'), 'utf8'));
    writeFileSync(join(root, 'site', 'promises.json'), JSON.stringify({ ...promises, atlas: false }));
    const built = tool(root, 'build');
    assert.equal(built.status, 0, built.stderr);
    const checked = tool(root, 'check:built');
    assert.equal(checked.status, 0, checked.stdout);
    assert.match(checked.stdout, /ok {4}map .*the museum has no map yet/);
    assert.deepEqual(filesOf(join(root, 'dist', 'map')), ['index.html']);
    assert.ok(!existsSync(join(root, 'dist', 'assets', 'vendor')) && !existsSync(join(root, 'dist', 'assets', 'atlas.js')) && !existsSync(join(root, 'dist', 'assets', 'atlas.css')));
    assert.doesNotMatch(readFileSync(join(root, 'dist', 'map', 'index.html'), 'utf8'), /leaflet|atlas|licences\.txt/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
