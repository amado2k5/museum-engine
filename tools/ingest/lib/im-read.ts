// Reads one commit of islam.museum (contracts/im.md, sections 1 and 2): the settings that name it, and its records as plain values. `IM_REPO`
// names a clone. Nothing is checked out, fetched or written there: the commit goes through "git archive" into the work folder of this machine.
//
// The engine has no YAML reader, and a reader of our own could drop a field without a word. Python with PyYAML (its safe loader) reads the
// files, as for the list of who is never shown (tools/safety/never-shown/build.ts).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { country } from '../../lib/config.mjs';
import { ENGINE, ROOT, WORK } from '../../lib/paths.ts';
import { IM_VERSIONS } from './im-version.ts';
import { readJsonl } from './jsonl.ts';
import type { Src } from './types.ts';

export const IM = 'ingest/im.json';
/** The classes of islam.museum that a museum of a country can copy. Its sources are read one by one, when a record cites them. */
export const IM_CLASSES = ['place', 'building', 'polity', 'person', 'event', 'group', 'object', 'work'] as const;
/** Goes up when the same commit gives other lines in the work folder. */
const READ_V = 1;

export type ImRec = { id: string; class?: string; kind?: string; label?: Record<string, string>; status?: { review?: string }; [key: string]: unknown };
export type ImSettings = {
  v: 1; commit: string; review: string[]; lived_in: boolean; expect: { records: number; within: number }; max_records: number;
  /** Rows of an id at islam.museum, its English label, and the reason. */
  keep: string[][]; leave_out: string[][];
  /** Individual statements held for the editorial review of a copied record. */
  hold_descriptions?: string[][];
  hold_relations?: string[][];
  /** The test museum alone: the day of a commit of a made-up repository. Such a commit stands in no list of the engine. */
  made_up?: string;
};

/** The first letters of the commit, as a source line of a record names it. */
export const shortOf = (commit: string): string => commit.slice(0, 11);

/** The record of the museum for islam.museum, which a museum that copies from there has in its schema/sources.json. */
export const HOME = 'source/islam-museum';
/** The line of a source for one record there. */
export const imSource = (id: string, commit: string): Src => ({ id: HOME, loc: id, url: `https://islam.museum/en/${id}/`, at: shortOf(commit) });
/** The published places, buildings and polities by their Wikidata number, a place first. */
export function numbersOfPlaces(records: Iterable<ImRec>): Map<string, string> {
  const out = new Map<string, string>(), classes = ['place', 'building', 'polity'];
  const rank = (id: string): number => classes.indexOf(id.slice(0, id.indexOf('/')));
  for (const r of records) {
    const q = (r.external_ids as { wikidata?: unknown } | undefined)?.wikidata, was = typeof q === 'string' ? out.get(q) : undefined;
    if (rank(r.id) >= 0 && r.status?.review === 'published' && typeof q === 'string' && /^Q\d+$/.test(q) && (!was || rank(r.id) < rank(was) || (rank(r.id) === rank(was) && r.id < was))) out.set(q, r.id);
  }
  return out;
}

/** The faults of ingest/im.json. `frozen` is the commit of the list of who is never shown. Pure. */
export function imFaults(s: Partial<ImSettings> | null, { slug, frozen, versions = IM_VERSIONS }: { slug: string; frozen: string; versions?: Record<string, string> }): string[] {
  if (!s || typeof s !== 'object') return ['the file holds no object'];
  const out: string[] = [];
  if (s.v !== 1) out.push('"v" is 1');
  const madeUp = s.made_up !== undefined;
  if (madeUp && slug !== 'testland') out.push('"made_up" is for the test museum alone');
  if (typeof s.commit !== 'string' || !/^[0-9a-f]{40}$/.test(s.commit)) out.push('"commit" is a whole commit of islam.museum, 40 letters');
  else if (!madeUp) {
    if (!Object.hasOwn(versions, shortOf(s.commit))) out.push(`the commit ${shortOf(s.commit)} has no day in IM_VERSIONS (tools/ingest/lib/im-version.ts)`);
    if (s.commit !== frozen) out.push(`the commit is ${shortOf(s.commit)}, and schema/never-shown-names.json was made of ${shortOf(frozen)}: make that list again first (tools/safety/never-shown/build.ts)`);
  }
  if (JSON.stringify(s.review) !== '["published"]') out.push('"review" is ["published"]: a draft is never copied');
  if (typeof s.lived_in !== 'boolean') out.push('"lived_in" is true or false');
  if (!s.expect || !(s.expect.records >= 0) || !(s.expect.within >= 0 && s.expect.within < 1)) out.push('"expect" is { "records": a number, "within": a part of 1 }');
  if (!Number.isInteger(s.max_records) || s.max_records! < 1) out.push('"max_records" is a whole number');
  for (const k of ['keep', 'leave_out'] as const) {
    if (!Array.isArray(s[k])) { out.push(`"${k}" is a list`); continue; }
    s[k]!.forEach((r, i) => { if (!Array.isArray(r) || r.length !== 3 || r.some((x) => typeof x !== 'string' || !x.trim())) out.push(`"${k}", row ${i + 1}: ["<id at islam.museum>", "<its English label>", "<the reason>"]`); });
  }
  for (const k of ['hold_descriptions', 'hold_relations'] as const) {
    const rows = s[k];
    if (rows === undefined) continue;
    const size = k === 'hold_descriptions' ? 3 : 5;
    if (!Array.isArray(rows) || rows.some((r) => !Array.isArray(r) || r.length !== size || r.some((x) => typeof x !== 'string' || !x.trim()))) out.push(`"${k}" must contain rows of ${size} nonempty strings`);
  }
  return out;
}
/** The settings, or a stop that names every fault. */
export function readImSettings(text: string): ImSettings {
  if (!text) throw new Error(`the museum has no ${IM} (contracts/im.md, section 8)`);
  let s: ImSettings;
  try { s = JSON.parse(text) as ImSettings; } catch (e) { throw new Error(`${IM}: ${(e as Error).message}`); }
  const frozen = (JSON.parse(readFileSync(join(ENGINE, 'schema', 'never-shown-names.json'), 'utf8')) as { from: { commit: string } }).from.commit;
  const faults = imFaults(s, { slug: country().slug as string, frozen });
  if (faults.length) throw new Error(`${IM}:\n  ${faults.join('\n  ')}`);
  return s;
}
/** The settings of a museum that copies from islam.museum, or nothing. */
export const imSettings = (root: string = ROOT): ImSettings | undefined => (existsSync(join(root, IM)) ? readImSettings(readFileSync(join(root, IM), 'utf8')) : undefined);

const PY = `
import json, sys, tarfile, yaml
loader = getattr(yaml, "CSafeLoader", yaml.SafeLoader)
out = open(sys.argv[1], "w", encoding="utf-8") if len(sys.argv) > 1 else sys.stdout
tar = tarfile.open(fileobj=sys.stdin.buffer, mode="r|")
wrong = []
for m in tar:
    parts = m.name.split("/")
    if not m.isfile() or len(parts) != 3 or parts[2].startswith("_") or not parts[2].endswith(".yaml"):
        continue
    rec = yaml.load(tar.extractfile(m).read(), loader)
    if not isinstance(rec, dict) or rec.get("id") != parts[1] + "/" + parts[2][:-5]:
        wrong.append(m.name)
        continue
    out.write(json.dumps(rec, ensure_ascii=False, default=str) + "\\n")
out.flush()
if wrong:
    sys.exit("%d file(s) hold no record of their own name, the first %s" % (len(wrong), wrong[0]))
`;
const MOST = 2 ** 32;
const git = (repo: string, ...args: string[]): Buffer => execFileSync('git', ['-C', repo, ...args], { maxBuffer: MOST, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } });
const python = (tar: Buffer, ...args: string[]): Buffer => {
  try { return execFileSync('python3', ['-I', '-c', PY, ...args], { input: tar, maxBuffer: MOST, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }); } catch (e) {
    throw new Error(`the records of islam.museum could not be read with Python and PyYAML: ${String((e as { stderr?: Buffer }).stderr ?? e).trim().split('\n').at(-1)}`);
  }
};

/** One commit of islam.museum. */
export type ImCommit = { commit: string; /** The records of the eight classes. */ records(): Generator<ImRec>; /** Some records of any class, by id. One that the commit does not have is not in the answer. */ some(ids: Iterable<string>): ImRec[] };
export function openCommit(commit: string, { repo = process.env.IM_REPO, work = WORK }: { repo?: string; work?: string } = {}): ImCommit {
  if (!repo) throw new Error('IM_REPO is not set: it names a clone of islam.museum, which is only read (contracts/im.md, section 1)');
  try { git(repo, 'cat-file', '-e', `${commit}^{commit}`); } catch { throw new Error(`${repo} has no commit ${commit}: bring that clone up to date yourself. This tool fetches nothing`); }
  // Its one file lies outside every repository: that clone and the museum are never written.
  for (let d = resolve(work); ; d = dirname(d)) { if (existsSync(join(d, '.git'))) throw new Error(`MUSEUM_WORK names ${work}, which lies in a repository: what is read of islam.museum is kept outside of every one`); if (d === dirname(d)) break; }
  const dir = join(work, 'im', commit);
  const file = join(dir, `records-${READ_V}.jsonl`);
  let names: Set<string> | undefined;
  return {
    commit,
    *records() {
      if (!existsSync(file)) {
        const there = git(repo, 'ls-tree', '--name-only', commit, 'data/').toString('utf8').split('\n');
        const folders = IM_CLASSES.map((c) => `data/${c}`).filter((d) => there.includes(d));
        if (!folders.length) throw new Error(`the commit ${commit} of ${repo} has no folder data/ with records of islam.museum`);
        mkdirSync(dir, { recursive: true });
        // Under another name until it is whole: a run that stops leaves no half file for the next one.
        const half = `${file}.${process.pid}`;
        try { python(git(repo, 'archive', '--format=tar', commit, '--', ...folders), half); renameSync(half, file); } finally { rmSync(half, { force: true }); }
      }
      yield* readJsonl<ImRec>(file);
    },
    some(ids) {
      names ??= new Set(git(repo, 'ls-tree', '-r', '--name-only', commit, 'data/').toString('utf8').split('\n'));
      const files = [...new Set([...ids].map((id) => `data/${id}.yaml`))].filter((f) => names!.has(f)).sort();
      // Limit each archive to the class it reads. A long path list at the root makes Git
      // compare every path in the repository with every requested source.
      const groups = new Map<string, string[]>();
      for (const file of files) {
        const folder = file.slice(0, file.lastIndexOf('/'));
        if (!groups.has(folder)) groups.set(folder, []);
        groups.get(folder)!.push(file.slice(folder.length + 1));
      }
      const out: ImRec[] = [];
      for (const [folder, names] of groups) {
        for (let i = 0; i < names.length; i += 1000) {
          const tar = git(repo, 'archive', '--format=tar', `--prefix=${folder}/`, `${commit}:${folder}`, '--', ...names.slice(i, i + 1000));
          for (const l of python(tar).toString('utf8').split('\n')) if (l) out.push(JSON.parse(l) as ImRec);
        }
      }
      return out;
    },
  };
}
