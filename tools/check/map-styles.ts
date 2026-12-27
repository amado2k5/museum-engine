// check map-styles. The colours of the land under the map, site/map-styles.json (contracts/maps.md, section 4.1; decision E30). They are
// decided for each museum. No tool chooses one, so a file with a fault draws nothing: tools/maps/inputs.ts asks the same function.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cie76 } from '../lib/colour.ts';
import { lumHex, ratio, type Design } from './contrast.ts';
import { ROOT, type Check } from './lib.ts';

export const STYLES_FILE = 'site/map-styles.json';
const THEMES = ['light', 'dark'] as const;
const COLOUR = /^#[0-9a-f]{6}$/i;
const RAMP = ['shadow', 'flat', 'light'] as const;
type Form = 'colour' | 'ramp' | 'strength';
/** The keys of a theme, all of them and no other. */
const KEYS: Record<string, Form> = {
  background: 'colour', land: 'ramp', cultivated: 'ramp', scrub: 'colour', scrub_strength: 'strength', built: 'colour', built_strength: 'strength', wetland: 'colour',
  water_shallow: 'colour', water_deep: 'colour', river_line: 'colour', canal_line: 'colour', coast_line: 'colour', coast_strength: 'strength', relief_on_cultivated: 'strength', point: 'colour',
};
/** What a point may lie on. A line is not in the list: the ring of the point parts it from a line under it. */
const UNDER_A_POINT = ['land.shadow', 'land.flat', 'land.light', 'cultivated.shadow', 'cultivated.flat', 'cultivated.light', 'scrub', 'built', 'wetland', 'water_shallow', 'water_deep', 'background'];
export const LEAST_CONTRAST = 3;
/** Two colours that a visitor must tell apart, and their least distance (CIE76). */
const APART: readonly (readonly [string, string, number])[] = [
  ['river_line', 'land.flat', 8], ['river_line', 'cultivated.flat', 8], ['water_deep', 'land.flat', 8], ['water_shallow', 'cultivated.flat', 8], ['water_deep', 'background', 8],
  ['built', 'land.flat', 8], ['cultivated.flat', 'land.flat', 6],
];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const noBorder = (at: string, key: string): string => `${at}: the key "${key}" is there: no border is drawn (E30)`;
const isBorder = (key: string): boolean => /border|boundary/i.test(key);

/** What is wrong with the keys and the values of one theme; the colours by their names ("land.flat") go into `found`. */
function formFaults(at: string, theme: Record<string, unknown>, found: Map<string, string>): string[] {
  const out: string[] = [];
  const colour = (key: string, v: unknown): void => { if (typeof v === 'string' && COLOUR.test(v)) found.set(key, v); else out.push(`${at}: "${key}" is ${JSON.stringify(v)}, and a colour is # and six hexadecimal digits`); };
  for (const key of Object.keys(theme)) if (!Object.hasOwn(KEYS, key)) out.push(isBorder(key) ? noBorder(at, key) : `${at}: "${key}" is no key of the colours of a map`);
  for (const [key, form] of Object.entries(KEYS)) {
    const v = theme[key];
    if (v === undefined) out.push(`${at}: the key "${key}" is missing`);
    else if (form === 'colour') colour(key, v);
    else if (form === 'strength') { if (typeof v !== 'number' || !(v >= 0 && v <= 1)) out.push(`${at}: "${key}" is ${JSON.stringify(v)}, and a strength is a number from 0 to 1`); }
    else if (!isObject(v)) out.push(`${at}: "${key}" is ${JSON.stringify(v)}, and it must hold the three colours "shadow", "flat" and "light"`);
    else {
      for (const k of Object.keys(v)) if (!(RAMP as readonly string[]).includes(k)) out.push(isBorder(k) ? noBorder(at, `${key}.${k}`) : `${at}: "${key}.${k}" is no key of the colours of a map`);
      for (const k of RAMP) if (v[k] === undefined) out.push(`${at}: the key "${key}.${k}" is missing`); else colour(`${key}.${k}`, v[k]);
    }
  }
  return out;
}

/** What is wrong with the colours of a map, beside the design of its museum. Every message names the theme, the key, the values and the number. */
export function mapStyleFaults(styles: unknown, design: Design): string[] {
  if (!isObject(styles)) return ['the file is no object with "about", "light" and "dark"'];
  const out: string[] = [];
  for (const key of Object.keys(styles)) if (!['about', ...THEMES].includes(key)) out.push(isBorder(key) ? noBorder('the file', key) : `the file: "${key}" is no key; there are "about", "light" and "dark"`);
  if (typeof styles.about !== 'string' || !styles.about.trim()) out.push('the file: the key "about" is missing: a sentence that says what the file is');
  for (const name of THEMES) {
    const theme = styles[name];
    if (!isObject(theme)) { out.push(`the file: the theme "${name}" is missing`); continue; }
    const found = new Map<string, string>();
    out.push(...formFaults(name, theme, found));
    const surfaces = design.themes?.[name]?.surfaces ?? [];
    const ground = surfaces.find((s) => s.name === 'ground');
    const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
    const [background, point] = [found.get('background'), found.get('point')];
    if (!ground) out.push(`${name}: site/design.json has no surface with the name "ground", so nobody knows into which colour the map fades`);
    else {
      if (background && !same(background, ground.ground)) out.push(`${name}: "background" is ${background}, and the surface "ground" of site/design.json is ${ground.ground}`);
      const third = surfaces[2]?.ground;
      const own = [...ground.text, ...ground.ui, ...(third ? [third] : [])];
      if (point && !own.some((c) => same(c, point))) out.push(`${name}: "point" is ${point}, which is no colour of the museum: it must be a colour of the surface "ground" or the ground of the third surface (${own.join(', ')})`);
    }
    if (point) for (const key of UNDER_A_POINT) {
      const under = found.get(key);
      const got = under && ratio(lumHex(point), lumHex(under));
      if (got && got < LEAST_CONTRAST) out.push(`${name}: "point" ${point} on "${key}" ${under} has the contrast ${got.toFixed(2)}; it needs ${LEAST_CONTRAST}`);
    }
    for (const [a, b, least] of APART) {
      const [x, y] = [found.get(a), found.get(b)];
      const got = x && y ? cie76(x, y) : undefined;
      if (got !== undefined && got < least) out.push(`${name}: "${a}" ${x} and "${b}" ${y} are ${got.toFixed(1)} apart; they need ${least}`);
    }
  }
  return out;
}

export const mapStylesCheck: Check = {
  name: 'map-styles',
  about: 'the colours of the land under the map are whole, belong to the design of the museum, and can be told apart; no key draws a border',
  run: () => {
    const [file, design] = [STYLES_FILE, 'site/design.json'].map((f) => join(ROOT, f)) as [string, string];
    delete mapStylesCheck.note;
    if (!existsSync(file)) { mapStylesCheck.note = 'the museum has no map yet'; return []; }
    const read = (f: string): unknown => JSON.parse(readFileSync(f, 'utf8'));
    let styles: unknown;
    try { styles = read(file); } catch (e) { return [{ file: STYLES_FILE, message: `is no JSON: ${(e as Error).message}` }]; }
    return mapStyleFaults(styles, existsSync(design) ? read(design) as Design : {}).map((message) => ({ file: STYLES_FILE, message }));
  },
};
