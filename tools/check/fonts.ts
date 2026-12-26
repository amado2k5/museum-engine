// check:fonts. No character of a built page falls to a typeface of the device (docs/decisions.md, E18).
//
// Every character of the body of a page, and of its `alt`, `title`, `aria-label` and `placeholder`, belongs to a script (tools/fonts/text.ts says
// how). The manifest site/fonts/fonts.json names the families that set the script; one of them must hold the character. The manifest is not
// believed: the character map of each served file is read (tools/fonts/cmap.ts) and compared with it.
//
// Then the styles are read. A rule that names a family of a script must name, before the typefaces of the device, families that hold together
// every character which the pages show in that script. So an interface face without the sign for ayin stands before the reading face that
// has it. A rule that names no family of the museum at all is a fault.
//
// Limits: the check does not lay out a page, so it does not know which rule sets which word, and it judges a family by its upright files.
// The placing of marks and the joining of letters are seen in a browser only.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { FontFile } from '../../site/lib/assets.ts';
import { scriptById } from '../../site/lib/scripts.ts';
import { readCmap } from '../fonts/cmap.ts';
import { codesOf, heldBy, readSources, scriptsOf, sourceMark, statedCodes, type Roles } from '../fonts/faces.ts';
import { builtPages, builtStyles, langsOf, needOfPage } from '../fonts/subset.ts';
import { nameOf } from '../fonts/text.ts';
import { config, type MuseumConfig } from '../lib/config.mjs';
import { DIST, ROOT, type Check, type Problem } from './lib.ts';

const TEST_MUSEUM = 'testland';
const MANIFEST = 'site/fonts/fonts.json';
const AGAIN = 'run `museum fonts:subset`';
const titled = (script: string) => (script === 'latn' ? 'Latin' : scriptById(script)?.name ?? script);
const same = (a: ReadonlySet<number>, b: ReadonlySet<number>) => a.size === b.size && [...a].every((x) => b.has(x));
const some = (codes: readonly number[], most = 12) => `${codes.slice(0, most).map(nameOf).join(', ')}${codes.length > most ? ` and ${codes.length - most} more` : ''}`;

/** What the check looks at. `root` is the museum, `dist` its built site. */
export type FontInput = { root: string; dist: string; config: Pick<MuseumConfig, 'country' | 'scripts'> & { budgets?: unknown } };
export type FontFindings = { fonts: Problem[]; weight: Problem[]; note?: string };

/** What is wrong with the manifest: a file that is gone, that holds other characters than stated, or that was cut from other sources or for other roles. */
function manifestFaults(rows: readonly FontFile[], { root, dist, config: c }: FontInput, faceRules: ReturnType<typeof builtStyles>['faces']): string[] {
  const out: string[] = [];
  const fonts = join(root, 'site', 'fonts');
  for (const r of rows) {
    const file = join(dist, 'assets', 'fonts', r.file);
    if (!existsSync(file)) { out.push(`the manifest names ${r.file}, which is not in the build: ${AGAIN} and build again`); continue; }
    let map: Set<number>;
    try { map = readCmap(readFileSync(file)); } catch (e) { out.push(`${r.file} cannot be read: ${(e as Error).message}`); continue; }
    if (!same(map, statedCodes(r))) out.push(`the manifest is stale: ${r.file} holds other characters than the manifest states (${some([...map, ...statedCodes(r)].filter((x) => !map.has(x) || !statedCodes(r).has(x)))}); ${AGAIN}`);
    const rule = faceRules.find((x) => x.family === r.family && x.urls.includes(`/assets/fonts/${r.file}`));
    if (!rule) out.push(`no @font-face rule of the built styles loads ${r.file} as ${r.family}: site/museum.ts must name fonts.css in styles.sheet`);
    else if (!same(codesOf(rule.range), statedCodes(r))) out.push(`the unicode-range of ${r.file} in the built styles differs from the manifest: ${AGAIN} and build again`);
  }
  const served = join(dist, 'assets', 'fonts');
  const listed = new Set(rows.map((r) => r.file));
  for (const f of existsSync(served) ? (readdirSync(served, { recursive: true }) as string[]).filter((x) => x.endsWith('.woff2')).sort() : []) if (!listed.has(f)) out.push(`the build serves ${f}, which the manifest does not name`);

  const faces = readSources(fonts);
  const design = join(root, 'site', 'design.json');
  const roles = existsSync(design) ? (JSON.parse(readFileSync(design, 'utf8')) as { faces?: Roles }).faces : undefined;
  if (!roles) return [...out, 'site/design.json names no typefaces ("faces")'];
  if (!faces) return [...out, 'site/fonts/sources.json is missing, so nobody can say what the files were cut from'];
  const marks = new Set<string>();
  for (const face of faces) {
    const source = join(fonts, 'src', face.file);
    if (!existsSync(source)) { out.push(`site/fonts/sources.json names ${face.file}, which is not in site/fonts/src/`); continue; }
    const mark = sourceMark(face, readFileSync(source), scriptsOf(face.family, roles, faces, c.scripts));
    marks.add(mark);
    if (!rows.some((r) => r.source === mark)) out.push(`the manifest is stale: ${face.family} (${face.file}) has no file that was cut from this source with these settings; ${AGAIN}`);
  }
  for (const r of rows) if (!r.source || !marks.has(r.source)) out.push(`the manifest is stale: ${r.file} was cut from a source that site/fonts/sources.json no longer names in this form; ${AGAIN}`);
  for (const family of new Set([roles.reading, roles.interface, ...roles.arabic])) if (!rows.some((r) => r.family === family)) out.push(`site/design.json names ${family}, and the manifest has no file of it; ${AGAIN}`);
  return out;
}

/** The budget of the typefaces of one page in bytes, or what is wrong with it. */
export function fontBudget(budgets: unknown): number | string {
  const n = (budgets as { fonts?: unknown } | undefined)?.fonts;
  return Number.isSafeInteger(n) && (n as number) > 0 ? n as number : 'the museum serves typefaces and states no budget for those of one page: "budgets": { "fonts": <bytes> }';
}

export function findFontFaults(input: FontInput): FontFindings {
  const { root, dist, config: c } = input;
  const found: FontFindings = { fonts: [], weight: [] };
  if (!existsSync(join(dist, 'index.html'))) { found.fonts.push({ file: 'dist/', message: 'the site is not built; run `npm run build` first' }); return found; }
  const at = join(root, MANIFEST);
  const rows = existsSync(at) ? JSON.parse(readFileSync(at, 'utf8')) as FontFile[] : [];
  // The test museum shows the reference theme in the typefaces of the device. Its text is read all the same.
  const bare = !rows.length && c.country.slug === TEST_MUSEUM;
  if (!rows.length && !bare) found.fonts.push({ file: MANIFEST, message: `the museum has no typefaces of its own, so the device draws every word: ${AGAIN}` });
  const styles = builtStyles(dist);
  if (rows.length) found.fonts.push(...manifestFaults(rows, input, styles.faces).map((message) => ({ file: MANIFEST, message })));
  const held = heldBy(rows);
  const familiesOf = (script: string) => [...held.keys()].filter((f) => rows.some((r) => r.family === f && r.scripts?.includes(script)));
  if (rows.length) for (const { id } of c.scripts) if (!familiesOf(id).length) found.fonts.push({ file: MANIFEST, message: `museum.json declares the script "${id}" (${titled(id)}), and no face sets it: name one in "subsets" of site/fonts/sources.json` });

  const budget = rows.length ? fontBudget(c.budgets) : 0;
  if (typeof budget === 'string') found.weight.push({ file: 'museum.json', message: budget });
  const langs = langsOf(c.scripts);
  /** Each character of each script, with the first page that shows it and the number of pages. */
  const shown = new Map<string, Map<number, { file: string; pages: number }>>();
  let heavy: { file: string; bytes: number; files: string[]; pages: number } | undefined;
  let most = 0;
  for (const { file, html } of builtPages(dist)) {
    const { need, faults } = needOfPage(html, langs, styles);
    for (const message of faults) found.fonts.push({ file: `dist/${file}`, message });
    if (!rows.length) continue;
    const loads = new Set<FontFile>();
    for (const m of html.matchAll(/<link\b[^>]*\shref="\/assets\/fonts\/([^"]+)"/g)) for (const r of rows) if (r.file === m[1]) loads.add(r);
    for (const [script, codes] of need) {
      let all = shown.get(script);
      if (!all) shown.set(script, all = new Map());
      for (const code of codes) { const seen = all.get(code); if (seen) seen.pages++; else all.set(code, { file, pages: 1 }); }
      for (const r of rows) if (r.scripts?.includes(script) && !loads.has(r) && [...codes].some((x) => statedCodes(r).has(x))) loads.add(r);
    }
    const bytes = [...loads].reduce((n, r) => { const f = join(dist, 'assets', 'fonts', r.file); return n + (existsSync(f) ? statSync(f).size : 0); }, 0);
    most = Math.max(most, bytes);
    if (typeof budget === 'number' && bytes > budget) heavy = { ...(heavy && heavy.bytes >= bytes ? heavy : { file, bytes, files: [...loads].map((r) => r.file) }), pages: (heavy?.pages ?? 0) + 1 };
  }
  if (heavy) found.weight.push({ file: `dist/${heavy.file}`, message: `the page can load ${heavy.bytes} bytes of typefaces (${heavy.files.join(', ')}); the budget of the museum is ${budget}${heavy.pages > 1 ? `; ${heavy.pages} pages are above it, and this is the heaviest` : ''}` });
  if (bare) { found.note = 'the test museum has no typefaces: only private-use and unassigned characters were looked for'; return found; }
  if (!rows.length) return found;

  for (const [script, codes] of shown) {
    const families = familiesOf(script);
    for (const [code, { file, pages }] of codes) if (!families.some((f) => held.get(f)!.has(code))) {
      found.fonts.push({ file: `dist/${file}`, message: `${nameOf(code)} would fall to a typeface of the device: ${families.length ? `${families.join(' and ')} ${families.length > 1 ? 'set' : 'sets'} the ${titled(script)} script here and ${families.length > 1 ? 'do' : 'does'} not hold it; ${AGAIN}, and if the source lacks it too, choose another face or another character`
        : `no face of the manifest sets the ${titled(script)} script`}${pages > 1 ? ` (on ${pages} pages)` : ''}` });
    }
  }
  const told = new Set<string>();
  const named = new Set(styles.stacks.flatMap((s) => s.families));
  for (const family of held.keys()) if (!named.has(family)) found.fonts.push({ file: 'dist/assets/', message: `no rule of the styles names ${family}, so nothing is set in it` });
  for (const { selector, families } of styles.stacks) {
    const id = families.join(', ');
    if (told.has(id)) continue;
    told.add(id);
    const own = families.filter((f) => held.has(f));
    if (!own.length) { found.fonts.push({ file: 'dist/assets/', message: `the rule "${selector}" sets its text in ${id}, and none of these is a face of the museum` }); continue; }
    for (const [script, codes] of shown) {
      const set = familiesOf(script);
      if (!own.some((f) => set.includes(f))) continue;
      // What no face of the script holds is reported above, with its page.
      const missing = [...codes.keys()].filter((x) => set.some((f) => held.get(f)!.has(x)) && !own.some((f) => held.get(f)!.has(x))).sort((a, b) => a - b);
      if (missing.length) found.fonts.push({ file: 'dist/assets/', message: `the rule "${selector}" (${id}) names no face that holds ${some(missing)} of the ${titled(script)} script, first shown on dist/${codes.get(missing[0]!)!.file}: name ${set.filter((f) => held.get(f)!.has(missing[0]!)).join(' or ')} after ${own.at(-1)}` });
    }
  }
  found.note = `${rows.length} files, ${[...shown.values()].reduce((n, x) => n + x.size, 0)} characters; the heaviest page can load ${most} bytes of them`;
  return found;
}

let cache: FontFindings | undefined;
const findings = (): FontFindings => (cache ??= findFontFaults({ root: ROOT, dist: DIST, config: config() }));
/** The part of the check `weight` (built.ts) that counts the typefaces of a page. */
export const fontWeight = (): Problem[] => findings().weight;

export const fontsCheck: Check = {
  name: 'fonts',
  about: 'every character of every page is in a face that the museum serves for its script, and the manifest of the typefaces is true',
  run() { fontsCheck.note = findings().note; return findings().fonts; },
};
