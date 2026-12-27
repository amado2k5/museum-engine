// The parts of the map tools in TypeScript (contracts/maps.md). Everything here is made up: Testland, its squares and its colours. The
// eight files of tests/fixtures/maps/styles/ are the decided colours of the eight museums, letter by letter (decision E30).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Design } from '../tools/check/contrast.ts';
import { mapStyleFaults, mapStylesCheck } from '../tools/check/map-styles.ts';
import { CHECKS } from '../tools/check/run.ts';
import { ENGINE } from '../tools/lib/paths.ts';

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
