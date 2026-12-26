// Four checks of the museum as a member of the family.
//
// check:engine-pin   the museum runs the engine that museum.json names, and its workflows call the same version.
// check:own-design   the museum imports nothing from the reference theme and ships no file of it.
// check:class-paths  the address of a record begins with the same class word in every museum.
// check:registry     a subject that several museums tell is written by its home museum alone (registry/subjects.json).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, country, OWNER } from '../lib/config.mjs';
import { ENGINE } from '../lib/paths.ts';
import { schema } from '../lib/schema.ts';
import type { Rec } from '../ingest/lib/types.ts';
import { records, ROOT, trackedFiles, read, isText, type Check, type Problem } from './lib.ts';

const TEST_REF = 'v0.0.0-test';
const TEST_MUSEUM = 'testland';

/** The callers that hold no build logic and write nothing: they follow the engine's main branch, so that a repair reaches every museum at once (docs/decisions.md, E13; tools/workflows/callers.mjs writes them). */
const ON_MAIN = new Set(['cloudflare-check.yml', 'neo4j-check.yml', 'keep-awake.yml']);

/** The lines of a workflow that call the engine at another version than the pin, or a check of E13 at another version than `main`. */
export function workflowFaults(text: string, pin: { ref: string; sha?: string }): { line: number; message: string }[] {
  const out: { line: number; message: string }[] = [];
  const call = new RegExp(`uses:\\s*['"]?${OWNER}/museum-engine/([^@\\s'"]+)@([^\\s'"#]+)`);
  text.split('\n').forEach((line, i) => {
    const [, path = '', ref] = call.exec(line) ?? [];
    if (!ref) return;
    if (ON_MAIN.has(path.slice(path.lastIndexOf('/') + 1))) {
      if (ref !== 'main') out.push({ line: i + 1, message: `the workflow calls ${path} at ${ref}: this one follows the main branch of the engine` });
    } else if (ref !== pin.ref && ref !== pin.sha) out.push({ line: i + 1, message: `the workflow calls the engine at ${ref}, and museum.json names ${pin.ref}` });
  });
  return out;
}

/** What is wrong with the checkout of the engine. `at` is the commit of the checkout, or nothing when it has none. */
export function pinFaults(pin: { ref: string; sha?: string }, at: string | undefined): string[] {
  if (!/^[0-9a-f]{40}$/.test(pin.sha ?? '')) return ['"engine.sha" must be the full commit of the version that "engine.ref" names'];
  if (!at) return ['the engine is no git checkout, so nobody can say which version it is'];
  return at === pin.sha ? [] : [`the engine is at ${at}, and museum.json names ${pin.ref} at ${pin.sha}; run tools/engine.mjs`];
}

export const enginePinCheck: Check = {
  name: 'engine-pin',
  about: 'the museum runs the version of the engine that museum.json names, and its workflows call the same one',
  run() {
    const pin = config().engine;
    enginePinCheck.note = undefined;
    if (pin.ref === TEST_REF) {
      if (country().slug !== TEST_MUSEUM) return [{ file: 'museum.json', message: `the version ${TEST_REF} belongs to the test museum alone` }];
      enginePinCheck.note = `skipped: ${TEST_REF} is the test museum`;
      return [];
    }
    if (process.env.MUSEUM_ENGINE_DEV === '1') { enginePinCheck.note = 'skipped: MUSEUM_ENGINE_DEV=1, the engine is a working clone'; return []; }
    const problems: Problem[] = [];
    let at: string | undefined;
    try { at = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ENGINE, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* No checkout. */ }
    for (const message of pinFaults(pin, at)) problems.push({ file: 'museum.json', message });
    const dir = join(ROOT, '.github', 'workflows');
    for (const f of existsSync(dir) ? readdirSync(dir).filter((x) => /\.ya?ml$/.test(x)).sort() : []) {
      for (const { line, message } of workflowFaults(readFileSync(join(dir, f), 'utf8'), pin)) problems.push({ file: `.github/workflows/${f}`, line, message });
    }
    return problems;
  },
};

const REFERENCE = join(ENGINE, 'site', 'reference');
const hash = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
/** The files of the reference theme by their hash. */
function referenceFiles(): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of readdirSync(REFERENCE, { recursive: true, withFileTypes: true })) if (f.isFile() && !f.name.startsWith('.')) {
    const file = join(f.parentPath, f.name);
    out.set(hash(readFileSync(file)), file.slice(ENGINE.length + 1));
  }
  return out;
}
/** What a file of a museum takes from the reference theme, or nothing. */
export function takenFromReference(content: Buffer, text: boolean, reference: Map<string, string>): string | undefined {
  const twin = reference.get(hash(content));
  if (twin) return `is a copy of ${twin}: a museum has a design of its own`;
  return text && /site\/reference(?:\/|['"`])/.test(content.toString('utf8')) ? 'names site/reference/: a museum takes nothing from the reference theme' : undefined;
}

export const ownDesignCheck: Check = {
  name: 'own-design',
  about: 'the museum takes no template and no style from the reference theme of the engine',
  run() {
    ownDesignCheck.note = undefined;
    if (country().slug === TEST_MUSEUM) { ownDesignCheck.note = 'skipped: the test museum shows the reference theme'; return []; }
    const reference = referenceFiles();
    return trackedFiles().filter((f) => f.startsWith('site/')).flatMap((file) => {
      const message = takenFromReference(read(file), isText(file), reference);
      return message ? [{ file, message }] : [];
    });
  },
};

type ClassPaths = Record<string, { path?: string }>;
/** The base classes whose address does not begin with the engine's word. `all` is the list with what the museum adds. */
export function classPathFaults(base: ClassPaths, all: ClassPaths): string[] {
  return Object.keys(base).flatMap((cls) => {
    const [want, got] = [base[cls]!.path ?? cls, all[cls]?.path ?? cls];
    return got === want ? [] : [`the class "${cls}" has the path "${got}", and in every museum its addresses begin with /${want}/: the other museums link to a shared subject at https://<home>.islam.museum/${want}/<slug>/. A page of the museum's own structure may have a word of its own`];
  });
}

export const classPathsCheck: Check = {
  name: 'class-paths',
  about: 'the address of a record begins with the same class word in every museum, so that a link to a shared subject holds',
  run() {
    const base = JSON.parse(readFileSync(join(ENGINE, 'schema', 'classes.json'), 'utf8')) as { classes: ClassPaths };
    return classPathFaults(base.classes, schema<{ classes: ClassPaths }>('classes').classes).map((message) => ({ file: 'schema/classes.json', message }));
  },
};

export type Subjects = { subjects: { id: string; home: string }[] };
/** The records of shared subjects that do not say whose they are. */
export function registryFaults(recs: Iterable<Pick<Rec, 'id' | 'own'>>, homes: Map<string, string>, slug: string): { id: string; message: string }[] {
  const out: { id: string; message: string }[] = [];
  for (const r of recs) {
    const home = homes.get(r.id);
    if (home && home !== slug && r.own !== home) out.push({ id: r.id, message: `${r.id} is a shared subject whose home is "${home}": the record must carry own "${home}"${r.own ? `, and it says "${r.own}"` : ''}` });
    if (home === slug && r.own !== undefined) out.push({ id: r.id, message: `${r.id} is a shared subject whose home is this museum, and the record says own "${r.own}"` });
  }
  return out;
}

export const registryCheck: Check = {
  name: 'registry',
  about: 'a shared subject is written by its home museum alone',
  run() {
    const file = join(ENGINE, 'registry', 'subjects.json');
    registryCheck.note = undefined;
    if (!existsSync(file)) { registryCheck.note = 'the engine has no registry/subjects.json yet'; return []; }
    const homes = new Map((JSON.parse(readFileSync(file, 'utf8')) as Subjects).subjects.map((s) => [s.id, s.home]));
    const where = new Map<string, { file: string; line: number }>();
    const recs: Rec[] = [];
    for (const { file: f, line, rec } of records()) if (homes.has(rec.id)) { recs.push(rec); where.set(rec.id, { file: f, line }); }
    return registryFaults(recs, homes, country().slug).map(({ id, message }) => ({ ...where.get(id)!, message }));
  },
};
