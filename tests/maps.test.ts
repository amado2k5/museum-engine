// The parts of the map tools in TypeScript (contracts/maps.md). Everything here is made up: Testland, its squares and its colours. The
// eight files of tests/fixtures/maps/styles/ are the decided colours of the eight museums, letter by letter (decision E30).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { crc32 } from 'node:zlib';
import { cutPoints } from '../site/lib/map-points.ts';
import type { R } from '../site/lib/store.ts';
import type { Design } from '../tools/check/contrast.ts';
import { mapStyleFaults, mapStylesCheck } from '../tools/check/map-styles.ts';
import { CHECKS } from '../tools/check/run.ts';
import { ENGINE } from '../tools/lib/paths.ts';
import { COVER, HEIGHTS_30, HEIGHTS_90, NATURAL_EARTH, OSM, landCredit } from '../tools/maps/credit.ts';
import { fromZip, makePlan, settingsFaults, summary, tilesOf, withEdge, type Frame, type Options } from '../tools/maps/inputs.ts';

const json = <T>(...at: string[]): T => JSON.parse(readFileSync(join(ENGINE, ...at), 'utf8')) as T;
type Theme = Record<string, unknown> & { land: Record<string, unknown> };
type Styles = { about?: string; light: Theme; dark: Theme } & Record<string, unknown>;

// ---- The colours --------------------------------------------------------------------------------------

const DESIGN = json<Design>('fixture', 'site', 'design.json');
/** The faults of the test museum's colours after one change. */
const faultsAfter = (change: (s: Styles) => void, design: Design = DESIGN): string[] => { const s = json<Styles>('fixture', 'site', 'map-styles.json'); change(s); return mapStyleFaults(s, design); };
const oneFault = (change: (s: Styles) => void, ...words: string[]): void => {
  const f = faultsAfter(change);
  assert.equal(f.length, 1, f.join('\n'));
  for (const w of words) assert.ok(f[0]!.includes(w), `"${w}" in: ${f[0]}`);
};

test('the colours of the test museum pass, and the check stands among the checks of the sources, after the contrast', async () => {
  assert.deepEqual(faultsAfter(() => {}), []);
  assert.deepEqual(await mapStylesCheck.run(), []);
  const names = CHECKS.sources.map((c) => c.name);
  assert.equal(names[names.indexOf('contrast') + 1], 'map-styles');
});

// Syria's dark ground was made lighter after its colours of the map were decided (its decision D14), and its file still fades into the former
// one. The files are final, so no order repairs that: the question stands in docs/work-orders/QUESTIONS.md. This row goes with its answer.
const WAITS: Record<string, string[]> = { 'syria.json': ['dark: "background" is #212325, and the surface "ground" of site/design.json is #574A3F'] };
test('the decided colours of the eight museums pass with their designs, but for the one fault that waits for an answer', () => {
  const files = readdirSync(join(ENGINE, 'tests', 'fixtures', 'maps', 'styles')).filter((f) => !f.startsWith('.'));
  assert.equal(files.length, 8);
  for (const f of files) assert.deepEqual(mapStyleFaults(json('tests', 'fixtures', 'maps', 'styles', f), json('registry', 'designs', f)), WAITS[f] ?? [], f);
});

test('rule 1: every key is there and no other, and a border has a sentence of its own', () => {
  oneFault((s) => { delete s.dark.wetland; }, 'dark', '"wetland" is missing');
  oneFault((s) => { delete s.light.land.shadow; }, 'light', '"land.shadow" is missing');
  oneFault((s) => { s.light.road = '#000000'; }, 'light', '"road" is no key');
  oneFault((s) => { s.dark.border_line = '#000000'; }, 'dark', 'border_line', 'no border is drawn (E30)');
  oneFault((s) => { s.light.land.boundary = '#000000'; }, 'land.boundary', 'no border is drawn (E30)');
  oneFault((s) => { s.borders = {}; }, 'no border is drawn (E30)');
  oneFault((s) => { delete s.about; }, '"about"');
  oneFault((s) => { delete (s as Partial<Styles>).dark; }, 'the theme "dark" is missing');
  assert.equal(mapStyleFaults(null, DESIGN).length, 1);
});

test('rule 2: a colour and a strength have their form', () => {
  oneFault((s) => { s.light.canal_line = '#9bd'; }, 'light', '"canal_line"', '"#9bd"');
  oneFault((s) => { s.dark.coast_strength = 1.2; }, 'dark', '"coast_strength"', '1.2');
  oneFault((s) => { s.dark.scrub_strength = '0.4'; }, '"scrub_strength"');
  oneFault((s) => { s.dark.land = '#101010' as never; }, '"land"', 'three colours');
});

test('rule 3: the map fades into the ground of the page, and capitals do not count', () => {
  oneFault((s) => { s.dark.background = '#16181d'; }, 'dark', '#16181d', '#16181c');
  assert.deepEqual(faultsAfter((s) => { s.light.background = '#FFFFFF'; s.dark.background = '#16181C'; }), []);
  assert.match(faultsAfter(() => {}, {}).join('\n'), /no surface with the name "ground"/);
});

test('rule 4: the colour of a point belongs to the museum', () => {
  oneFault((s) => { s.light.point = '#1a1a1b'; }, 'light', '"point"', '#1a1a1b', 'no colour of the museum');
  const third = structuredClone(DESIGN);
  third.themes!.light!.surfaces!.push({ name: 'band', ground: '#1a1a1b', text: [], ui: [] });
  assert.deepEqual(faultsAfter((s) => { s.light.point = '#1a1a1b'; }, third), []);
});

test('rule 5: a point can be seen on each of the twelve colours', () => {
  oneFault((s) => { s.light.wetland = '#404040'; }, 'light', '"point" #1a1a1a', '"wetland" #404040', '1.6');
  oneFault((s) => { (s.dark.cultivated as Record<string, string>).light = '#a0a0a0'; }, 'dark', '"cultivated.light"');
  assert.deepEqual(faultsAfter((s) => { s.light.coast_line = '#1a1a1a'; }), [], 'a line is not among the twelve');
});

test('rule 6: seven pairs of colours are far enough apart', () => {
  oneFault((s) => { s.light.built = '#e0e0e0'; }, 'light', '"built" #e0e0e0', '"land.flat" #e6e6e6', 'they need 8');
  oneFault((s) => { s.light.river_line = '#cfe3cf'; }, '"river_line"', '"cultivated.flat"');
  oneFault((s) => { s.dark.water_deep = '#181a1e'; }, '"water_deep"', '"background"');
  oneFault((s) => { (s.dark.cultivated as Record<string, string>).flat = '#2b2f33'; }, '"cultivated.flat"', '"land.flat"', 'they need 6');
});

// ---- The credit ---------------------------------------------------------------------------------------

test('the credit of a whole map is the line of the contract, letter for letter', () => {
  const line = /^> (Relief: produced using .*)$/m.exec(readFileSync(join(ENGINE, 'contracts', 'maps.md'), 'utf8'))?.[1];
  assert.equal(landCredit({ heights: [30], cover: true, osm: true, naturalEarth: true }), line);
});

test('a layer that is not in the map is not in its credit, and 90 m has sentences of its own', () => {
  assert.equal(landCredit({ osm: true }), `Rivers and coast: ${OSM}, ODbL 1.0.`);
  assert.equal(landCredit({ heights: [90] }), `Relief: ${HEIGHTS_90}`);
  assert.equal(landCredit({ heights: [90, 30], cover: true }), `Relief: ${HEIGHTS_30} Relief at the edge: ${HEIGHTS_90} Land cover: ${COVER}, CC BY 4.0.`);
  assert.equal(HEIGHTS_90.match(/WorldDEM™-90/g)?.length, 2);
  assert.ok(!HEIGHTS_90.includes('WorldDEM-30'));
  assert.throws(() => landCredit({}), /without a layer/);
});

// ---- The plan -----------------------------------------------------------------------------------------

const DEM_NOTICE = json<{ notice: string }>('schema', 'copernicus-notice.json').notice;
const LICENCES = {
  dem: ['copernicus', `Copernicus DEM GLO-30 licence (free of charge, any use; required credit: '${DEM_NOTICE}')`],
  cover: ['cc-by', 'CC BY 4.0 (ESA WorldCover)'], earth: ['pd', 'Public domain: "All versions of Natural Earth raster + vector map data found on this website are in the public domain." (naturalearthdata.com, Terms of Use, read 26 December 2026)'], osm: ['odbl', 'ODbL 1.0, © OpenStreetMap contributors'], shapes: ['cc-by', 'CC BY 4.0'],
} as const;
const demFile = (lat: number, lon: number, metres = 30): string => `land/dem/Copernicus_DSM_COG_${metres === 30 ? 10 : 30}_${lat < 0 ? 'S' : 'N'}${String(Math.abs(lat)).padStart(2, '0')}_00_E${String(lon).padStart(3, '0')}_00_DEM.tif`;
const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');

/** An archive with files that are not packed. */
function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [], rows: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const [n, body] = [Buffer.from(name), Buffer.from(text)];
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt32LE(crc32(body), 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(body.length, 22); head.writeUInt16LE(n.length, 26);
    const row = Buffer.alloc(46); row.writeUInt32LE(0x02014b50, 0); row.writeUInt32LE(crc32(body), 16); row.writeUInt32LE(body.length, 20); row.writeUInt32LE(body.length, 24); row.writeUInt16LE(n.length, 28); row.writeUInt32LE(at, 42);
    parts.push(head, n, body); rows.push(row, n); at += 30 + n.length + body.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(rows.length / 2, 8); end.writeUInt16LE(rows.length / 2, 10); end.writeUInt32LE(Buffer.concat(rows).length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...rows, end]);
}
const shapes = (more: Record<string, string> = {}): Buffer => zip({ 'geoBoundaries-TST-ADM1.geojson': '{}', 'geoBoundaries-TST-ADM1-metaData.json': JSON.stringify({ boundaryISO: 'TST', boundaryType: 'ADM1', boundaryYear: '2017.0', boundarySource: 'Test Survey', boundaryLicense: 'CC BY 4.0', ...more }) });

type World = { root: string; raw: string; settings: Record<string, unknown>; put: (path: string, kind: keyof typeof LICENCES, source: string, body?: Buffer | string, more?: Record<string, unknown>) => void; plan: (o?: Partial<Options>) => ReturnType<typeof makePlan> };
/** A museum and a harvest of Testland, with a file for each layer. The files are texts: the planner reads none but the shapes. */
function testland(t: TestContext): World {
  const dir = mkdtempSync(join(tmpdir(), 'maps-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [root, raw] = [join(dir, 'museum'), join(dir, 'raw')];
  const write = (file: string, body: Buffer | string): void => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, body); };
  const lines: object[] = [];
  const line = (local_path: string, kind: keyof typeof LICENCES, source: string, body: Buffer | string, more: Record<string, unknown> = {}): object => ({
    source, source_id: local_path, local_path, source_url: 'https://example.org/', license_class: LICENCES[kind][0], license: LICENCES[kind][1], sha256: sha(body), file_size_bytes: Buffer.byteLength(body), timestamp_utc: '2026-12-21T00:00:00Z', ...more });
  const put: World['put'] = (path, kind, source, body = path, more) => { write(join(raw, path), body); lines.push(line(path, kind, source, body, more)); };
  write(join(root, 'museum.json'), JSON.stringify({ country: { slug: 'testland' }, map: { frame: [11, -0.5, 12, 0.5] } }));
  for (const f of ['map-styles.json', 'design.json']) write(join(root, 'site', f), readFileSync(join(ENGINE, 'fixture', 'site', f)));
  put(demFile(-1, 11), 'dem', 'copernicus-dem'); put(demFile(0, 11), 'dem', 'copernicus-dem'); put(demFile(40, 11), 'dem', 'copernicus-dem');
  put('land/cover/ESA_WorldCover_10m_2021_v200_N00E009_Map.tif', 'cover', 'esa-worldcover');
  put('places/ne/ne_10m_admin_0_countries.zip', 'earth', 'natural-earth'); put('places/ne/ne_10m_rivers_lake_centerlines.zip', 'earth', 'natural-earth');
  const osm = join(dir, 'country', 'extracts', 'testland.osm.pbf');
  write(osm, 'extract'); write(join(dir, 'country', 'extracts.json'), JSON.stringify({ extracts: [{ output: 'testland.osm.pbf', bbox: [9, -2, 14, 2] }] }));
  write(join(raw, 'manifests', 'harvest_manifest-osm.jsonl'), `${JSON.stringify(line(osm, 'osm', 'openstreetmap', 'extract', { source_id: 'planet-261221/testland' }))}\n`);
  const settings: Record<string, unknown> = { osm: { path: osm, sha256: sha('extract'), planet: '2026-12-21' }, notes: ['A made-up sentence.'] };
  return { root, raw, settings, put, plan: (o = {}) => {
    write(join(root, 'ingest', 'maps.json'), JSON.stringify(settings));
    write(join(raw, 'manifests', 'harvest_manifest-land.jsonl'), lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
    return makePlan({ root, raw, on: '2026-12-27', ...o });
  } };
}
const stopsWith = async (w: World, re: RegExp, o?: Partial<Options>): Promise<void> => { const { stops, plan } = await w.plan(o); assert.equal(plan, undefined); assert.equal(stops.length, 1, stops.join('\n')); assert.match(stops[0]!, re); };

test('a whole harvest gives a plan: the files of the frame alone, the names of the archives, the credit', async (t) => {
  const { stops, plan } = await testland(t).plan();
  assert.deepEqual(stops, []);
  assert.deepEqual(plan!.frame, [9, -2, 14, 2]);
  assert.deepEqual(plan!.heights.map((h) => [h.square, h.metres]), [['N00 E011', 30], ['S01 E011', 30]]);
  assert.deepEqual([plan!.archives, plan!.part, plan!.zooms, plan!.detail_tiles], [{ light: 'light-20261227.pmtiles', dark: 'dark-20261227.pmtiles' }, false, [4, 12], 6000]);
  assert.equal(plan!.credits.land, landCredit({ heights: [30], cover: true, osm: true, naturalEarth: true }));
  assert.equal(plan!.credits.locator, NATURAL_EARTH);
  assert.deepEqual(plan!.osm!.box, [9, -2, 14, 2]);
});

test('a file that is not the one of its line stops the tool, and a copy that is wrong is not kept', async (t) => {
  const w = testland(t);
  writeFileSync(join(w.raw, demFile(0, 11)), demFile(1, 11));
  const copy = join(w.root, 'copy');
  await stopsWith(w, /^wrong: 1 file of .*the hash of the file is not that of its line.*N00_00_E011/, { copy });
  assert.ok(!existsSync(join(copy, demFile(0, 11))));
  assert.ok(existsSync(join(copy, demFile(-1, 11))));
  writeFileSync(join(w.raw, demFile(0, 11)), 'short');
  await stopsWith(w, /another size/);
  rmSync(join(w.raw, demFile(0, 11)));
  await stopsWith(w, /^missing: .*is not there/);
});

test('a licence that does not let the data through is held, once for its group, with its count and one example', async (t) => {
  const w = testland(t);
  for (const lon of [10, 12]) w.put(demFile(0, lon), 'dem', 'copernicus-dem', undefined, { license: 'Copernicus DEM GLO-30 licence (free, with attribution)' });
  await stopsWith(w, /^held: 2 files of the Copernicus heights: the notice of Copernicus is missing or changed; such as land\/dem\/.*E010/);
});

test('the extract: another hash, another planet file, no line and no copy stop the tool', async (t) => {
  const w = testland(t);
  const osm = w.settings.osm as { path: string; sha256: string; planet: string };
  w.settings.osm = { ...osm, planet: '2026-12-14' };
  await stopsWith(w, /"planet" of "osm" is 2026-12-14, and the line of the extract says planet-261221\/testland/);
  w.settings.osm = { ...osm, sha256: 'b'.repeat(64) };
  await stopsWith(w, new RegExp(`the line of the extract says ${osm.sha256}`));
  w.settings.osm = { ...osm, path: `${osm.path}.not` };
  await stopsWith(w, /^missing: .*copy the extract/);
  const other = join(w.root, 'other.osm.pbf');
  writeFileSync(other, 'another');
  w.settings.osm = { ...osm, path: other };
  await stopsWith(w, new RegExp(`the hash of .*other.osm.pbf is ${sha('another')}`));
  w.settings.osm = osm;
  writeFileSync(join(w.raw, 'manifests', 'harvest_manifest-osm.jsonl'), '');
  await stopsWith(w, /^missing: the manifest line of the extract.*source_id "planet-261221\/testland"/);
});

test('90 m is taken only where 30 m is not, and then both sentences stand in the credit', async (t) => {
  const w = testland(t);
  w.put(demFile(0, 11, 90), 'dem', 'copernicus-dem'); w.put(demFile(0, 12, 90), 'dem', 'copernicus-dem');
  const { plan } = await w.plan();
  assert.deepEqual(plan!.heights.map((h) => [h.square, h.metres]), [['N00 E011', 30], ['N00 E012', 90], ['S01 E011', 30]]);
  assert.ok(plan!.credits.land!.includes(HEIGHTS_90));
});

test('some layers alone make a plan of a trial, and need no colours for the heights', async (t) => {
  const w = testland(t);
  rmSync(join(w.root, 'site', 'map-styles.json'));
  const { plan } = await w.plan({ layers: ['heights'] });
  assert.deepEqual([plan!.part, plan!.colours, plan!.osm, plan!.cover, plan!.credits.land], [true, null, null, [], `Relief: ${HEIGHTS_30}`]);
  await stopsWith(w, /^missing: site\/map-styles\.json/);
});

test('a wrong colour stops the plan before a large file is read', async (t) => {
  const w = testland(t);
  const s = json<Styles>('fixture', 'site', 'map-styles.json');
  s.light.background = '#fefefe';
  writeFileSync(join(w.root, 'site', 'map-styles.json'), JSON.stringify(s));
  await stopsWith(w, /^wrong: site\/map-styles\.json: light: "background" is #fefefe/);
});

test('an unknown key of the settings stops, and so does each value that has another form', () => {
  assert.deepEqual(settingsFaults({ frame: [1, 2, 3, 4], zooms: [4, 12], detail_tiles: 10, units: ['a.zip'], pairs: [{ shape: 'a', place: 'b' }], notes: ['a'], no_points: ['kind:a'] }), []);
  for (const [k, v] of Object.entries({ frames: [], frame: [3, 2, 1, 4], zooms: [4, 13], detail_tiles: -1, osm: { path: 'a' }, units: 'a.zip', pairs: ['a'], notes: [''], no_points: 'kind:a', overlays: {} })) {
    const f = settingsFaults({ [k]: v });
    assert.equal(f.length, 1, k);
    assert.ok(f[0]!.includes(`"${k}"`), f[0]);
  }
});

const LINE = { name: 'test-line', label: 'A made-up line', from: 'places/units/TST-ADM1-all.zip', date: 2017, frame: 'section 1', asked_in: 'section 2', note: 'A made-up note.' };
test('an overlay needs its date, its section of the frames, the section that asks for it, and its source', () => {
  assert.deepEqual(settingsFaults({ overlays: [LINE] }), []);
  for (const k of Object.keys(LINE)) {
    const { [k as keyof typeof LINE]: _, ...rest } = LINE;
    const f = settingsFaults({ overlays: [rest] });
    assert.equal(f.length, 1, k);
    assert.ok(f[0]!.includes(`has no "${k}"`), f[0]);
  }
  assert.match(settingsFaults({ overlays: [{ ...LINE, name: 'A sentence' }] })[0]!, /the name is that of its file/);
});

test('an overlay from OpenStreetMap, of another year, or without a year stops the plan', async (t) => {
  for (const [meta, why] of [[{ boundarySource: 'OpenStreetMap, Wambacher' }, /draws a border by who controls the ground/], [{ boundaryYear: '2015' }, /has the date 2017, and .* says 2015/], [{ boundaryYear: '' }, /names no year/], [{ boundaryLicense: 'CC BY-NC 4.0' }, /^held: .*CC BY-NC/]] as const) {
    const w = testland(t);
    w.put(LINE.from, 'shapes', 'geoboundaries', shapes(meta));
    w.settings.overlays = [LINE];
    await stopsWith(w, why);
  }
  const w = testland(t);
  w.put(LINE.from, 'shapes', 'geoboundaries', shapes());
  Object.assign(w.settings, { overlays: [LINE], units: [LINE.from] });
  const { plan } = await w.plan();
  assert.deepEqual([plan!.units[0]!.level, plan!.units[0]!.licence, plan!.overlays[0]!.shapes.year], [1, 'CC BY 4.0', 2017]);
});

test('a file of an archive is found by the end of its name', () => {
  assert.equal(fromZip(shapes(), 'ADM1.geojson')!.toString(), '{}');
  assert.equal(fromZip(shapes(), 'ADM2.geojson'), undefined);
  assert.equal(fromZip(Buffer.from('no archive'), 'x'), undefined);
});

test('the frame gets its edge, stops at the end of the world, and its tiles are counted over the equator', () => {
  assert.deepEqual(withEdge([35.5, 32.2, 42.5, 37.4]), [33.5, 30.7, 44.5, 38.9]);
  assert.deepEqual(withEdge([-179, -84.5, 179, 84.5]), [-180, -85, 180, 85]);
  const syria: Frame = [33.5, 30.7, 44.5, 38.9];
  assert.equal([4, 5, 6, 7, 8, 9, 10].reduce((n, z) => n + tilesOf(syria, z), 0), 1352);
  assert.equal(tilesOf([-1, -1, 1, 1], 4), 4);
});

test('the summary says the operations of an upload, and no tile count that is not known yet', async (t) => {
  const { plan } = await testland(t).plan();
  const s = summary(plan!) as Record<string, unknown>;
  assert.equal(s.class_a_operations, 2);
  assert.equal(s.note, 'A made-up sentence.');
  assert.deepEqual(s.archives, ['dark-20261227.pmtiles', 'light-20261227.pmtiles']);
});

test('a record with a flag or a kind of "no_points" is never a point', () => {
  const r = (id: string, more: object): R => ({ id, kind: 'site', label: id, url: `/${id}/`, geo: [1, 2], geop: 'exact', flags: [], names: [], ...more }) as unknown as R;
  const got = cutPoints([r('a', {}), r('b', { flags: ['human-remains'] }), r('c', { kind: 'cemetery' })], { noPoints: ['kind:cemetery', 'flag:human-remains'], groups: [{ id: 'g', label: 'G' }], cut: () => ({ file: 'f', group: 'g', step: 2, rank: 1 }) });
  assert.deepEqual([got.points, got.left['no-points']], [1, 2]);
  assert.ok(!JSON.stringify(got.files).includes('"b"') && !JSON.stringify(got.files).includes('"c"'));
});
