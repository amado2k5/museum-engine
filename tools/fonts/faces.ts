// The typefaces of a museum: which face sets which script, and the source files that they are cut from. The command
// `museum fonts:subset` writes this into the manifest site/fonts/fonts.json, and the check `fonts` reads it there.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FontFile } from '../../site/lib/assets.ts';
import type { ScriptUse } from '../lib/config.mjs';
import { cutNamed } from './ranges.ts';

/** `faces` of site/design.json: the family of each role. */
export type Roles = { reading: string; interface: string; arabic: string[] };
/** One face of site/fonts/sources.json (the keys are explained in tools/fonts/subset-text.py). */
export type SourceFace = { family: string; file: string; weight: string; style?: string; subsets?: string[]; covers?: string; licence?: string; [key: string]: unknown };

/** The scripts that a family sets: the Latin script for the reading and the interface face, the Arabic script for the Arabic faces, and each script that its `subsets` or the `font` of museum.json names. */
export function scriptsOf(family: string, roles: Roles, faces: readonly SourceFace[], declared: readonly ScriptUse[]): string[] {
  const out = new Set<string>();
  if (family === roles.reading || family === roles.interface) out.add('latn');
  if (roles.arabic.includes(family)) out.add('arab');
  for (const f of faces) if (f.family === family) for (const s of f.subsets ?? []) { const script = cutNamed(s)?.script; if (script) out.add(script); }
  for (const s of declared) if (s.font === family) out.add(s.id);
  return [...out].sort();
}

/** The mark of what a file was cut from: the bytes of the source, its settings and the scripts it sets. */
export const sourceMark = (face: SourceFace, bytes: Buffer, scripts: readonly string[]): string =>
  createHash('sha256').update(JSON.stringify([Object.entries(face).sort(([a], [b]) => (a < b ? -1 : 1)), scripts])).update(bytes).digest('hex').slice(0, 16);

/** site/fonts/sources.json, or nothing. */
export function readSources(fonts: string): SourceFace[] | undefined {
  const file = join(fonts, 'sources.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { faces: SourceFace[] }).faces : undefined;
}

/** What is wrong with the roles and the sources before anything is cut. */
export function sourceFaults(roles: Roles | undefined, faces: readonly SourceFace[] | undefined, fonts: string, declared: readonly ScriptUse[]): string[] {
  if (!roles || typeof roles.reading !== 'string' || typeof roles.interface !== 'string' || !Array.isArray(roles.arabic)) return ['site/design.json must name the typefaces: "faces": { "reading", "interface", "arabic": […] }'];
  if (!Array.isArray(faces) || !faces.length) return ['site/fonts/sources.json must list the faces: { "faces": [{ "family", "file", "weight", "style", "licence" }] }'];
  const out: string[] = [];
  for (const family of new Set([roles.reading, roles.interface, ...roles.arabic])) if (!faces.some((f) => f.family === family)) out.push(`site/design.json names ${family}, and site/fonts/sources.json has no file of it`);
  for (const f of faces) {
    const at = `site/fonts/sources.json, ${f.family} (${f.file})`;
    if (!f.file || !existsSync(join(fonts, 'src', f.file))) out.push(`${at}: the file is not in site/fonts/src/`);
    if (!f.licence || !existsSync(join(fonts, 'src', f.licence))) out.push(`${at}: its licence is not in site/fonts/src/ ("licence")`);
    for (const s of f.subsets ?? []) if (!cutNamed(s)) out.push(`${at}: "${s}" is no cut of tools/fonts/ranges.ts`);
    if (!scriptsOf(f.family, roles, faces, declared).length) out.push(`${at}: nothing says which script it sets: a role in site/design.json, or a script in "subsets"`);
  }
  return out;
}

const RANGES = new WeakMap<FontFile, Set<number>>();
/** The code points that the manifest states for a file. */
export function statedCodes(f: FontFile): Set<number> {
  let set = RANGES.get(f);
  if (set) return set;
  RANGES.set(f, set = codesOf(f.range ?? ''));
  return set;
}
export function codesOf(range: string): Set<number> {
  const set = new Set<number>();
  for (const part of range.split(',')) {
    const m = /^\s*(?:U\+)?([0-9a-f]+)(?:-([0-9a-f]+))?\s*$/i.exec(part);
    if (m) for (let c = parseInt(m[1]!, 16); c <= parseInt(m[2] ?? m[1]!, 16); c++) set.add(c);
  }
  return set;
}

/** The files that set the upright letters of a family, or its italics. A family without an italic file is slanted by the browser from the upright one. */
export function filesOf(rows: readonly FontFile[], family: string, italic: boolean): FontFile[] {
  const all = rows.filter((r) => r.family === family);
  const style = all.filter((r) => (r.style !== 'normal') === italic);
  return style.length ? style : all;
}
const byWeight = (rows: readonly FontFile[]) => [...Map.groupBy(rows, (r) => r.weight).values()];
/** The characters of each family, upright or in italics. A family with several weights holds what each of its weights holds: a letter that the bold lacks would fall out of a heading. */
export function heldBy(rows: readonly FontFile[], italic = false): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const family of new Set(rows.map((r) => r.family))) {
    const weights = byWeight(filesOf(rows, family, italic)).map((files) => new Set(files.flatMap((r) => [...statedCodes(r)])));
    out.set(family, weights.reduce((a, b) => new Set([...a].filter((x) => b.has(x)))));
  }
  return out;
}
/** True when one file of the family, in every weight, holds a letter and the mark on it. A browser takes a letter and its mark from one file, or from another typeface. */
export const joins = (rows: readonly FontFile[], family: string, italic: boolean, base: number, mark: number): boolean =>
  byWeight(filesOf(rows, family, italic)).every((files) => files.some((r) => statedCodes(r).has(base) && statedCodes(r).has(mark)));
