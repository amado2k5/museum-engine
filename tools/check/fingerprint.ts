// check:fingerprint. Eight museums must not become one site in eight colours (docs/engineering/07-eight-designs.md, section 7).
//
// The engine keeps a copy of each museum's site/design.json in registry/designs/<slug>.json. In a museum, this check compares the
// museum's own file with the copies of the others, one value at a time. A value that two museums share, or two colours that nearly
// are one, fail unless registry/designs/rulings.json allows them: that file holds the rulings of 09-eight-designs-compared.md.
//
// The measure is the one of the comparison that was run by hand (docs/engineering/notes/fingerprint-draft.mjs):
// - words, addresses and typefaces are the same when they are written the same, whatever their capitals and spaces;
// - the numbers of the type, the corners and a movement are compared as a set: one line height that two museums have in common says
//   nothing, and the same size, scale, measure and line height together is the same page;
// - two colours are near by their distance in CIELAB (CIE76): below 4 for the grounds, below 12 for the links. Light is
//   compared with light and dark with dark, the first ground with the first and the second (`tokens.ground2`) with the second.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { config, country, MUSEUMS } from '../lib/config.mjs';
import { ENGINE } from '../lib/paths.ts';
import { hex } from './contrast.ts';
import { ROOT, type Check, type Problem } from './lib.ts';

const TEST_MUSEUM = 'testland';
const RELEASE = /^v\d+\.\d+\.\d+$/;
const DESIGN = 'site/design.json';
export const DESIGNS = join(ENGINE, 'registry', 'designs');
/** Two colours that are closer than this are near: units of CIE76. */
export const NEAR = { ground: 4, 'second ground': 4, link: 12 } as const;

type ThemeOf = { ground: string; link: string; tokens?: Record<string, string> };
/** The part of site/design.json that this check reads. */
export type DesignFile = {
  museum: string;
  header: string[];
  moves: string[];
  own: string[];
  lists: string;
  graph: string;
  field: string;
  words: { kept: string | Record<string, string> };
  faces: { reading: string; interface: string; arabic: string[] };
  type: { base: number; scale: number; measure: number; leading: number; steps: Record<string, number> };
  radius: Record<'control' | 'panel' | 'figure', number | string>;
  layout: { kind: string };
  motion: Record<string, { ms: number; easing: string }>;
  themes: { light: ThemeOf; dark: ThemeOf };
};
export type Ruling = { kind: string; value?: string; museums?: string[]; values?: Record<string, string>; why: string };
/** A value that two museums share. For two near colours, `value` is the first museum's, `other` the second's, `distance` what lies between them. */
export type Shared = { kind: string; value: string; other?: string; distance?: number };

const CURVES: Record<string, string> = { linear: '0,0,1,1', ease: '.25,.1,.25,1', 'ease-in': '.42,0,1,1', 'ease-out': '0,0,.58,1', 'ease-in-out': '.42,0,.58,1' };
/** One form for one curve: "ease-out" and "cubic-bezier(0, 0, 0.58, 1)" are the same movement. */
function curve(easing: string): string {
  const plain = easing.toLowerCase().replace(/\s+/g, '');
  const points = CURVES[plain] ?? /^cubic-bezier\(([^)]*)\)$/.exec(plain)?.[1];
  return points === undefined ? plain : `cubic-bezier(${points.split(',').map(Number).join(',')})`;
}
const fold = (s: string) => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
const firstPart = (address: string) => address.split('/')[1] ?? '';

/** The values of a design by kind. What stands here is all that is compared, besides the colours. */
function valuesOf(d: DesignFile): Record<string, string[]> {
  const { type: t, radius: r } = d;
  return {
    'header word': d.header,
    'move word': d.moves,
    'own address': d.own.map(firstPart),
    'list address': [d.lists],
    'graph address': [d.graph],
    'words of the search field': [d.field],
    'reading face': [d.faces.reading],
    'interface face': [d.faces.interface],
    'Arabic-script face': d.faces.arabic,
    'type (size, scale, measure, line height)': [[t.base, t.scale, t.measure, t.leading].join(' / ')],
    'type sizes on large screens': [Object.entries(t.steps).sort(([a], [b]) => Number(a) - Number(b)).map(([, size]) => size).join(' / ')],
    'corners (control, panel, figure)': [[r.control, r.panel, r.figure].join(' / ')],
    'movement': Object.values(d.motion).map((m) => `${m.ms} ms ${curve(m.easing)}`),
    'layout': [d.layout.kind],
    'caption of the holder': typeof d.words.kept === 'string' ? [d.words.kept] : Object.values(d.words.kept),
    'focus ring on the accent': [d.themes.light, d.themes.dark].flatMap((x) => x.tokens?.focus_on_accent ?? []),
  };
}

/** What a design does not state. A file with a hole would be compared on less than the others, and pass. */
export function designFaults(d: unknown, slug: string): string[] {
  const at = (path: string): unknown => path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown> | null | undefined)?.[k], d);
  const words = (v: unknown) => typeof v === 'string' && v.trim() !== '';
  const list = (v: unknown) => Array.isArray(v) && v.length > 0 && v.every(words);
  const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  const colour = (v: unknown) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const filled = (v: unknown, each: (x: unknown) => boolean) => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length > 0 && Object.values(v).every(each);
  const address = (v: unknown) => typeof v === 'string' && /^\/[^/\s]+\//.test(v);
  const out: string[] = [];
  const ask = (path: string, right: (v: unknown) => boolean, what: string) => { if (!right(at(path))) out.push(`"${path}" must be ${what}`); };
  ask('museum', (v) => v === slug, `"${slug}"`);
  for (const k of ['header', 'moves', 'faces.arabic']) ask(k, list, 'a list of words');
  ask('own', (v) => list(v) && (v as unknown[]).every(address), 'a list of addresses');
  for (const k of ['lists', 'graph']) ask(k, address, 'an address');
  for (const k of ['field', 'faces.reading', 'faces.interface', 'layout.kind']) ask(k, words, 'a text');
  ask('words.kept', (v) => words(v) || filled(v, words), 'a caption, or one for each case');
  for (const k of ['base', 'scale', 'measure', 'leading']) ask(`type.${k}`, number, 'a number');
  ask('type.steps', (v) => filled(v, number), 'the size at each width');
  for (const k of ['control', 'panel', 'figure']) ask(`radius.${k}`, (v) => number(v) || words(v), 'a radius');
  ask('motion', (v) => filled(v, (m) => number((m as { ms?: unknown } | null)?.ms) && words((m as { easing?: unknown }).easing)), 'the movements, each { "ms", "easing" }');
  for (const theme of ['light', 'dark']) for (const k of ['ground', 'link', 'tokens.ground2', 'tokens.focus_on_accent']) ask(`themes.${theme}.${k}`, colour, 'a six-digit colour');
  return out;
}

function lab(colour: string): [number, number, number] {
  const [r, g, b] = hex(colour).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const [x, y, z] = [f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), f(r * 0.2126 + g * 0.7152 + b * 0.0722), f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883)];
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** The distance of two colours, CIE76. */
export function distance(a: string, b: string): number {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** Everything that two designs share, or nearly share, before any ruling. */
export function sharedValues(a: DesignFile, b: DesignFile): Shared[] {
  const out: Shared[] = [];
  const [mine, theirs] = [valuesOf(a), valuesOf(b)];
  for (const kind of Object.keys(mine)) {
    const taken = new Set(theirs[kind]!.map(fold));
    const seen = new Set<string>();
    for (const value of mine[kind]!) if (taken.has(fold(value)) && !seen.has(fold(value))) { seen.add(fold(value)); out.push({ kind, value }); }
  }
  for (const part of ['ground', 'second ground', 'link'] as const) for (const theme of ['light', 'dark'] as const) {
    const of = (d: DesignFile) => (part === 'second ground' ? d.themes[theme].tokens!.ground2! : d.themes[theme][part]);
    const [value, other] = [of(a), of(b)];
    const d = distance(value, other);
    if (d < NEAR[part]) out.push({ kind: `${theme} ${part}`, value, other, distance: d });
  }
  return out;
}

/** The ruling that allows a shared value between two museums. */
export function rulingFor(s: Shared, a: string, b: string, rulings: readonly Ruling[]): Ruling | undefined {
  return rulings.find((r) => r.kind === s.kind && (!r.museums || (r.museums.includes(a) && r.museums.includes(b)))
    && (s.other === undefined ? r.value !== undefined && fold(r.value) === fold(s.value)
      : r.values !== undefined && fold(r.values[a] ?? '') === fold(s.value) && fold(r.values[b] ?? '') === fold(s.other)));
}

const COLOURS = new Set(['light', 'dark'].flatMap((theme) => Object.keys(NEAR).map((part) => `${theme} ${part}`)));
/** What is wrong with the list of rulings: a row that would allow more than was ruled, or that gives no reason. */
export function rulingFaults(file: unknown, slugs: ReadonlySet<string>): string[] {
  const rows = (file as { rulings?: unknown } | null)?.rulings;
  if (!Array.isArray(rows)) return ['the file must hold { "rulings": [ { "kind", "value", "why" } ] }'];
  return rows.flatMap((r: Partial<Ruling> | null, i) => {
    const out: string[] = [];
    const say = (m: string) => out.push(`ruling ${i + 1}: ${m}`);
    if (!r || typeof r.kind !== 'string') { say('it names no kind of value'); return out; }
    if (typeof r.why !== 'string' || !r.why.trim()) say('it gives no reason ("why")');
    if (r.museums && (!Array.isArray(r.museums) || r.museums.length < 2 || r.museums.some((m) => !slugs.has(m)))) say('"museums" must name two museums or more');
    if (COLOURS.has(r.kind)) {
      if (!r.museums || !r.values || r.museums.some((m) => !/^#[0-9a-f]{6}$/i.test(r.values![m] ?? ''))) say('a near colour is allowed between named museums, each with its colour in "values"');
    } else if (typeof r.value !== 'string' || !r.value.trim()) say('it names no value');
    return out;
  });
}

/** The words, addresses and typefaces that Egypt and Morocco had first (07-eight-designs.md, sections 1 and 6). No ruling allows one. */
const SISTERS = {
  words: ['Search', 'Today', 'Surprise me'],
  addresses: ['at', 'century', 'year', 'day', 'surprise'],
  faces: ['Gentium Book Plus', 'Noto Sans', 'Amiri', 'Source Serif 4', 'Source Sans 3', 'Noto Naskh Arabic'],
};
export function takenFromSisters(d: DesignFile): string[] {
  const among = (values: readonly string[], taken: readonly string[]) => values.filter((v) => taken.some((x) => fold(x) === fold(v)));
  return [
    ...among([...d.header, ...d.moves], SISTERS.words).map((v) => `the word "${v}"`),
    ...among([...d.own, d.lists, d.graph].map(firstPart), SISTERS.addresses).map((v) => `the address /${v}/`),
    ...among([d.faces.reading, d.faces.interface, ...d.faces.arabic], SISTERS.faces).map((v) => `the typeface ${v}`),
  ].map((what) => `${what} belongs to Egypt or Morocco (docs/engineering/07-eight-designs.md, sections 1 and 6)`);
}

/** The values of one museum that another museum has too and that no ruling allows, each with the other museum. */
export function fingerprintFaults(slug: string, own: DesignFile, others: Readonly<Record<string, DesignFile>>, rulings: readonly Ruling[]): { faults: string[]; ruled: number } {
  const faults = takenFromSisters(own);
  let ruled = 0;
  for (const [other, design] of Object.entries(others)) {
    if (other === slug) continue;
    for (const s of sharedValues(own, design)) {
      if (rulingFor(s, slug, other, rulings)) { ruled++; continue; }
      faults.push(s.other === undefined ? `${s.kind}: "${s.value}" is also in the design of ${other}, and no ruling allows it`
        : `${s.kind}: ${s.value} is too near to ${s.other} of ${other}: the distance is ${s.distance!.toFixed(1)}, and it must be ${NEAR[s.kind.replace(/^(?:light|dark) /, '') as keyof typeof NEAR]} or more`);
    }
  }
  return { faults, ruled };
}

export const COPY_COMMAND = 'MUSEUM_ENGINE_DEV=1 node .engine/bin/museum.ts design:copy';
/** What is wrong with the copy of the museum's own design in the engine. A museum that runs a working copy of the engine is still at work on both. */
export function copyFault(own: unknown, copy: unknown, ref: string): string | undefined {
  if (!RELEASE.test(ref) || isDeepStrictEqual(own, copy)) return undefined;
  return `the engine ${ref} ${copy === undefined ? 'has no copy of this design' : 'holds another version of this design'}, so the other museums are compared with something else. A design changes through a pull request in the engine too: `
    + `with .engine as a link to a working copy of the engine, run \`${COPY_COMMAND}\`, merge registry/designs/ there, and raise engine.ref in museum.json to the release that holds it`;
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
/** The copies of the engine and the rulings. A copy that is missing or has a hole is a fault: nothing would be compared with it. */
export function readRegistry(dir = DESIGNS): { designs: Record<string, DesignFile>; rulings: Ruling[]; faults: Problem[] } {
  const designs: Record<string, DesignFile> = {};
  const faults: Problem[] = [];
  const read = (name: string, faultsOf: (v: unknown) => string[]): unknown => {
    const at = `registry/designs/${name} (engine)`;
    if (!existsSync(join(dir, name))) { faults.push({ file: at, message: 'the engine has no such file' }); return undefined; }
    let value: unknown;
    try { value = readJson(join(dir, name)); } catch (e) { faults.push({ file: at, message: `the file is no JSON: ${(e as Error).message}` }); return undefined; }
    const wrong = faultsOf(value);
    faults.push(...wrong.map((message) => ({ file: at, message })));
    return wrong.length ? undefined : value;
  };
  const slugs = Object.keys(MUSEUMS).filter((s) => s !== TEST_MUSEUM);
  for (const slug of slugs) { const d = read(`${slug}.json`, (v) => designFaults(v, slug)); if (d) designs[slug] = d as DesignFile; }
  const list = read('rulings.json', (v) => rulingFaults(v, new Set(slugs))) as { rulings: Ruling[] } | undefined;
  return { designs, rulings: list?.rulings ?? [], faults };
}

export const fingerprintCheck: Check = {
  name: 'fingerprint',
  about: 'the design of the museum shares no word, address, typeface, number or colour with another museum, except by a ruling',
  run() {
    fingerprintCheck.note = undefined;
    const { slug } = country();
    if (slug === TEST_MUSEUM) { fingerprintCheck.note = 'skipped: the test museum has no design of its own'; return []; }
    const file = join(ROOT, DESIGN);
    if (!existsSync(file)) return [{ file: DESIGN, message: 'the museum does not state its design' }];
    const own = readJson(file);
    const holes = designFaults(own, slug);
    if (holes.length) return holes.map((message) => ({ file: DESIGN, message }));
    const { designs, rulings, faults: broken } = readRegistry();
    const { faults, ruled } = fingerprintFaults(slug, own as DesignFile, designs, rulings);
    const copy = join(DESIGNS, `${slug}.json`);
    const stale = copyFault(own, existsSync(copy) ? readJson(copy) : undefined, config().engine.ref);
    fingerprintCheck.note = `${ruled} shared values stand by a ruling`;
    // The copy of this museum is judged by `stale`, not by its form.
    return [...broken.filter((p) => !p.file.startsWith(`registry/designs/${slug}.json`)), ...[...faults, ...(stale ? [stale] : [])].map((message) => ({ file: DESIGN, message }))];
  },
};

/** `museum design:copy`: puts the museum's design into the engine's registry. Returns the exit code. */
export function copyDesign(say: (line: string) => void = console.log): number {
  const { slug } = country();
  if (slug === TEST_MUSEUM) { say('The test museum has no design of its own: nothing was copied.'); return 1; }
  if (process.env.MUSEUM_ENGINE_DEV !== '1') {
    say(`The copy belongs into a working copy of the engine, from which it goes into a pull request. Link it (ln -s ../museum-engine .engine) and run: ${COPY_COMMAND}`);
    return 1;
  }
  const text = readFileSync(join(ROOT, DESIGN), 'utf8');
  const holes = designFaults(JSON.parse(text), slug);
  if (holes.length) { for (const m of holes) say(`${DESIGN}: ${m}`); return 1; }
  writeFileSync(join(DESIGNS, `${slug}.json`), text);
  say(`registry/designs/${slug}.json of the engine is now the design of this museum. Open a pull request there.`);
  return 0;
}
