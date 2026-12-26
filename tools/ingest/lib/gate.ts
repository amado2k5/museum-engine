// The gate: the only way for an import to write a record. When this module is loaded it takes the key of the shard writer
// (jsonl.ts), so an importer cannot go round it. It keeps the rules of docs/engineering/03-data-and-ingest.md, section 7:
//
//   the hard block at the door      a line or a record that names a listed organisation is not imported; it is counted by the number of the entry
//   the licence                     a picture is copied only when the class of the line and the engine's own reading agree (licence-class.ts)
//   a name is not a person          a join needs an identifier, or the name, the years and the description (joins.ts); reports/joins.md
//   the name guard                  insults and names that are no names are dropped and counted (names-guard.ts, living.ts)
//   the years of the life           offices, occupations and other odd facts (odd-facts.ts)
//   the museum's own sentence       a raw description of Wikidata is no `desc`
//   the flags                       human remains, depictions, people who are never shown, what islam.museum withholds
//   pictures of a holy subject      only with a review line in content/reviews/media.json
//   the ledger                      what a line gave is known, and is taken back with the line (ledger.ts)
//
// What the gate leaves out it says, in reports/held.md, for a person. No report and no message says a blocked name.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { idsOf, loadFormer } from '../../check/addresses.ts';
import { readReviews, unreviewed } from '../../check/depiction.ts';
import { rawLede } from '../../check/floor.ts';
import { entriesOf } from '../../check/hard-block.ts';
import { ENGINE, RAW, ROOT, WORK } from '../../lib/paths.ts';
import { schema } from '../../lib/schema.ts';
import { lineFaults } from '../../safety/never-shown/review-line.ts';
import { flagsFor, isHumanRemainsCaption, type FlagText } from './flags.ts';
import { sameSubject, type Known } from './joins.ts';
import { recordLine, takeShardKey } from './jsonl.ts';
import { compare, numbers, readLedger, redirects, rowKey, takeOut, withoutRecords, writeLedger, type Compared, type Entry, type LedgerLine, type State } from './ledger.ts';
import { classOfLine, mayCopy, type Use, type Verdict } from './licence-class.ts';
import { forbiddenTies } from './living.ts';
import { isFinished, manifestFiles, readFileOf, readManifest, type Manifest, type ManifestLine } from './manifest.ts';
import { MediaReview } from './media-review.ts';
import { guardNames, holdsInsult } from './names-guard.ts';
import { imMarks, imFlags, loadMarks, NO_DEPICTION, personMark } from './no-depiction.ts';
import { oddFact, outsideLife } from './odd-facts.ts';
import { Registry } from './registry.ts';
import { INDEXED, NameIndex } from './resolve.ts';
import { Shards } from './shards.ts';
import type { Rec } from './types.ts';

const KEY = takeShardKey();
/** Goes up when a rule of the gate changes what it lets through: then every step runs again. */
export const GATE_V = 1;

export const INGEST = join(ROOT, 'ingest');
export const LEDGER = join(INGEST, 'ledger');
export const REPORTS = join(INGEST, 'reports');
/** The manifest of the pages that the builder read by itself for the first records (section 9 of the contract), and the folder of their files. */
export const OWN_MANIFEST = join(INGEST, 'own-manifest.jsonl');
export const OWN_RAW = process.env.MUSEUM_OWN_RAW ?? join(WORK, 'own');

const clsOf = (id: string): string => id.slice(0, id.indexOf('/'));
const one = (s: string): string => s.replace(/\s+/g, ' ').trim();
const flagClasses = (): Record<string, { classes: string[] }> => schema('flags').flags as Record<string, { classes: string[] }>;

/** The harvest of the country and the museum's own manifest, as one. */
export class Harvest {
  private readonly parts: { raw: string; read: Manifest }[];
  constructor(raw: string = RAW, own: string = OWN_MANIFEST, ownRaw: string = OWN_RAW) {
    // The files are looked at one by one when they are asked for: a harvest has a hundred thousand of them, a step uses some.
    this.parts = [{ raw, read: readManifest(raw, { disk: false }) }, ...(existsSync(own) ? [{ raw: ownRaw, read: readManifest(ownRaw, { files: [own], disk: false }) }] : [])];
    const both = this.parts[1] && [...this.parts[1].read.lines.keys()].find((p) => this.parts[0]!.read.lines.has(p));
    if (both) throw new Error(`${basename(own)} names ${both}, which the harvest has too: a file has one line`);
  }
  /** True when a manifest of the harvest itself is there. */
  readonly started: boolean = manifestFiles().length > 0;
  counts() { return this.parts.map((p) => p.read.counts); }
  find(path: string): { line: ManifestLine; raw: string } | undefined {
    for (const p of this.parts) { const line = p.read.lines.get(path); if (line) return { line, raw: p.raw }; }
    return undefined;
  }
  isOwn(path: string): boolean { const own = this.parts[1]?.read; return Boolean(own && (own.lines.has(path) || own.withdrawn.has(path))); }
  isWithdrawn(path: string): boolean { return this.parts.some((p) => p.read.withdrawn.has(path)); }
}

/** One line of a report, under the step that wrote it: a step that is skipped keeps its lines. */
function writeSections(file: string, title: string, steps: readonly string[], fresh: ReadonlyMap<string, readonly string[]>): void {
  const sections = new Map<string, string[]>();
  if (existsSync(file)) {
    let at: string[] | undefined;
    for (const l of readFileSync(file, 'utf8').split('\n')) {
      const name = /^## (.+)$/.exec(l)?.[1];
      if (name) { at = []; sections.set(name, at); } else if (at && l.startsWith('- ')) at.push(l.slice(2));
    }
  }
  for (const [name, rows] of fresh) sections.set(name, [...new Set(rows.map(one))].sort());
  if (!existsSync(file) && ![...sections.values()].some((s) => s.length)) return;
  // A tool that runs alone knows no other step: it leaves their lines where they are.
  const body = (steps.length ? steps : [...sections.keys()]).filter((s) => sections.get(s)?.length).map((s) => `\n## ${s}\n\n${sections.get(s)!.map((r) => `- ${r}\n`).join('')}`).join('');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `# ${title}\n${body || '\nNothing.\n'}`);
}

export type RunOptions = {
  /** The day of the run ("2026-12-27"). It is given and never read from a clock, so that a run can be repeated. */
  on?: string;
  /** Say what would happen, and write nothing. */
  plan?: boolean;
  /** Where the count of blocked lines is written: outside the repository. */
  blockedReport?: string;
  /** The names of all steps in their order, for the reports. */
  steps?: string[];
};

/** One run of the importer over a museum. Its steps share the records, the ledger and the reports. */
export class ImportRun {
  readonly shards: Shards = Shards.load();
  readonly plan: boolean;
  readonly steps: string[];
  readonly review: MediaReview = MediaReview.load();
  private held?: Harvest;
  private entries: Entry[] = readLedger(LEDGER);
  private former = loadFormer();
  private published?: ((id: string) => boolean);
  readonly joins = new Map<string, string[]>();
  readonly said = new Map<string, string[]>();
  readonly blocked = new Map<string, Map<number, Set<string>>>();
  private readonly opts: RunOptions;

  constructor(opts: RunOptions = {}) {
    this.opts = opts;
    this.plan = opts.plan ?? false;
    this.steps = opts.steps ?? [];
    if (opts.on !== undefined && (!/^\d{4}-\d\d-\d\d$/.test(opts.on) || Number.isNaN(Date.parse(opts.on)) || new Date(opts.on).toISOString().slice(0, 10) !== opts.on)) throw new Error(`"${opts.on}" is no day: write it as 2026-12-27`);
    if (opts.blockedReport) outsideRepository(opts.blockedReport);
  }

  get on(): string {
    if (!this.opts.on && this.plan) return '';
    if (!this.opts.on) throw new Error('an import writes its day into the ledger: say which (--on 2026-12-27)');
    return this.opts.on;
  }

  get harvest(): Harvest {
    if (!this.held) {
      this.held = new Harvest();
      // A disk that is not there must not look like a harvest that was withdrawn as a whole.
      const lost = !this.held.started && this.entries.find((e) => !this.held!.isOwn(e.line.path) && !this.held!.find(e.line.path));
      if (lost) throw new Error(`the ledger names files of a harvest, and ${join(RAW, 'manifests')} has no manifest: is the disk there? Nothing was changed.`);
    }
    return this.held;
  }

  ledgerOf(by: string): LedgerLine[] { return this.entries.filter((e) => e.line.by === by).map((e) => e.line); }
  setLedger(by: string, entries: Entry[]): void { this.entries = [...this.entries.filter((e) => e.line.by !== by), ...entries]; }
  get ledger(): readonly LedgerLine[] { return this.entries.map((e) => e.line); }
  sourceOfLedger(path: string, by: string): string | undefined { return this.entries.find((e) => e.line.path === path && e.line.by === by)?.source; }

  /** The ids that no new record may take: former addresses, and those that left without an heir. */
  formerIds(): string[] { return [...Object.keys(this.former.former), ...Object.keys(this.former.gone)]; }

  /** Whether an address was in the last published version. Where git does not know that version, every address counts as published. */
  private wasPublished(id: string): boolean {
    this.published ??= (() => {
      const base = process.env.MUSEUM_BASE_REF || 'origin/main';
      const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, maxBuffer: 1 << 30, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      try {
        const ids = new Set<string>();
        for (const f of git('ls-tree', '-r', '--name-only', '-z', base, '--', 'data').split('\0')) {
          if (!f.endsWith('.jsonl')) continue;
          const { ids: a, aliases } = idsOf(git('show', `${base}:./${f}`));
          for (const x of [...a, ...aliases]) ids.add(x);
        }
        return (x: string) => ids.has(x);
      } catch { return () => true; }
    })();
    const classes = schema('classes').classes as Record<string, { page?: boolean }>;
    return classes[clsOf(id)]?.page !== false && this.published(id);
  }

  /** Records that are gone: their addresses get a row, and what names them loses the name. Returns what a person reads of it. */
  retire(removed: readonly Rec[], back: readonly string[]): string[] {
    const ids = new Set(removed.map((r) => r.id));
    for (const id of ids) this.shards.drop(id);
    const rows: string[] = [];
    for (const r of withoutRecords(this.shards.recs.values(), ids)) { this.shards.put(r); rows.push(`\`${r.id}\` named a removed record and does not any more`); }
    const before = this.former.former;
    this.former = redirects(this.former, removed, (id) => this.shards.recs.has(id), (id) => this.wasPublished(id), back) as typeof this.former;
    for (const r of removed) rows.push(`\`${r.id}\` is removed${this.former.former[r.id] ? `; its address leads to \`${this.former.former[r.id]}\`` : ''}`);
    for (const id of back) if (Object.hasOwn(before, id)) rows.push(`\`${id}\` stands again; its row in the redirect table is removed`);
    return rows;
  }

  block(step: string, what: string, hits: readonly number[]): void {
    const of = this.blocked.get(step) ?? new Map<number, Set<string>>();
    this.blocked.set(step, of);
    for (const n of hits) of.set(n, (of.get(n) ?? new Set()).add(what));
  }

  /** Writes what the steps so far changed. The redirect table comes before the records: a run that stops between the two loses no address. */
  write(withdrawnRows: readonly string[]): void {
    if (this.plan) return;
    mkdirSync(REPORTS, { recursive: true });
    const former = JSON.stringify(this.former, null, 1) + '\n';
    const file = join(ROOT, 'schema', 'former.json');
    if (existsSync(file) ? JSON.stringify(JSON.parse(readFileSync(file, 'utf8')), null, 1) + '\n' !== former : Object.keys(this.former.former).length > 0) writeFileSync(file, former);
    if (withdrawnRows.length) {
      const report = join(REPORTS, `withdrawn-${this.on}.md`);
      const had = existsSync(report) ? readFileSync(report, 'utf8').split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2)) : [];
      const rows = [...new Set([...had, ...withdrawnRows.map(one)])];
      writeFileSync(report, `# Taken back on ${this.on}\n\nWhat the import took out, for the second reader. An account, a story or a list that names a removed record needs a person; \`museum check\` names it.\n\n${rows.map((r) => `- ${r}\n`).join('')}`);
    }
    this.shards.write(KEY);
    if (this.entries.length || existsSync(LEDGER)) writeLedger(LEDGER, this.entries);
    if (this.joins.size) writeSections(join(REPORTS, 'joins.md'), 'Joins that a name proposed, and what was compared', this.steps, this.joins);
    if (this.said.size) writeSections(join(REPORTS, 'held.md'), 'What the gate left out, for a person', this.steps, this.said);
  }

  /** Writes the count of what the hard block held at the door, by step and by the number of the entry; it never says a name. */
  writeBlocked(): void {
    if (!this.opts.blockedReport || this.plan) return;
    const file = resolve(this.opts.blockedReport);
    const steps = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { steps: Record<string, Record<string, number>> }).steps : {};
    for (const [step, of] of this.blocked) steps[step] = Object.fromEntries([...of].sort((a, b) => a[0] - b[0]).map(([n, what]) => [String(n), what.size]));
    writeFileSync(file, JSON.stringify({ v: 1, on: this.on, about: 'How many lines and records the content-safety rule held back, by step and by the number of the entry in the list.', steps }, null, 1) + '\n');
  }
  get blockedCount(): number { return new Set([...this.blocked.values()].flatMap((of) => [...of.values()].flatMap((s) => [...s]))).size; }
}

/** Stops when a file lies in the museum or in the engine: the count of blocked lines stays out of every repository. */
export function outsideRepository(file: string): void {
  let dir = dirname(resolve(file));
  if (!existsSync(dir)) throw new Error(`${dir} is no folder`);
  dir = realpathSync(dir);
  for (const root of [ROOT, ENGINE].map((r) => realpathSync(r))) if (dir === root || dir.startsWith(root + sep)) throw new Error(`the report of blocked lines stays out of the repository: ${file} lies in ${root}`);
  for (let d = dir; ; d = dirname(d)) {
    if (existsSync(join(d, '.git'))) throw new Error(`the report of blocked lines stays out of every repository: ${file} lies in ${d}`);
    if (d === dirname(d)) return;
  }
}

/** How many records of each class lack what a visitor asks for. */
export function missing(recs: ReadonlyMap<string, Rec>): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  const placed = /^(?:place|monument|area)\//;
  for (const id of [...recs.keys()].sort()) {
    const r = recs.get(id)!;
    const c = (out[clsOf(id)] ??= { records: 0, no_date: 0, no_place: 0, no_picture: 0, no_licence: 0, no_second_source: 0 });
    c.records!++;
    if (!r.start && !r.end) c.no_date!++;
    if (!r.geo && !(r.rel ?? []).some((e) => placed.test(e[1])) && !(r.stops ?? []).length) c.no_place!++;
    if (id.startsWith('media/') ? !r.file : !r.img?.length) c.no_picture!++;
    // The licence of a record is its own, or that of a source that it rests on.
    if (!r.lic && !r.src.some((s) => recs.get(s.id)?.lic)) c.no_licence!++;
    if (new Set(r.src.map((s) => s.id)).size < 2) c.no_second_source!++;
  }
  return out;
}

export type AddOptions = {
  /** For each row of `src`, the manifest paths that it stands for. A picture names its own file first, under row 0. */
  lines?: (readonly string[] | undefined)[];
  /** More paths that the record was made with and that no row of `src` stands for: the file in which an identifier was read. */
  reads?: readonly string[];
  /** More words of the holder about the thing: its title, its kind, its material. The flags are read from them. */
  words?: readonly FlagText[];
  /** The record of islam.museum that this one is copied from: its flags come with it. */
  im?: Record<string, unknown>;
  /** The descriptions that the sources of the record give: none of them may stand as the museum's own sentence. */
  raw?: readonly string[];
};
export type StepResult = { fresh: number; changed: number; same: number; gone: number; waiting: number; records: number; written: string[]; removed: string[] };
type Pending = { rec: Rec; opts: AddOptions };

/** The gate of one step. */
export class Gate {
  readonly by: string;
  readonly v: number;
  readonly run: ImportRun;
  readonly step: string;
  /** What the manifests and the ledger say of the paths that the step asked for. */
  compared: Compared = { fresh: [], changed: [], same: [], gone: [], waiting: [], nowhere: [] };
  private readonly shard: string;
  private readonly whole: boolean;
  private pending = new Map<string, Pending>();
  private heirs = new Map<string, string>();
  private index?: NameIndex;
  private ids?: Registry;
  private readonly states = new Map<string, State>();

  /** `whole`: the step gives all its records in each run, so a record that it does not give is gone. Otherwise it gives the new and the changed ones. */
  constructor(run: ImportRun, o: { by: string; v: number; step: string; shard: string; whole: boolean }) {
    this.run = run; this.by = o.by; this.v = o.v; this.step = o.step; this.shard = o.shard; this.whole = o.whole;
    run.joins.set(this.step, []); run.said.set(this.step, []); run.blocked.set(this.step, new Map());
  }

  /** Lists something for a person. */
  hold(what: string, why: string): void { this.run.said.get(this.step)!.push(`${what}: ${why}`); }

  /** What a path is today. The hard block is asked first. */
  stateOf(path: string): State {
    const known = this.states.get(path);
    if (known) return known;
    const found = this.run.harvest.find(path);
    const state = ((): State => {
      if (!found) return { state: this.run.harvest.isWithdrawn(path) ? 'withdrawn' : 'none' };
      const hits = entriesOf({ ...found.line, url: found.line.source_url });
      if (hits.length) { this.run.block(this.step, path, hits); return { state: 'blocked' }; }
      return { state: isFinished(found.line, found.raw) ? 'live' : 'waiting', sha256: found.line.sha256.toLowerCase(), class: found.line.license_class };
    })();
    this.states.set(path, state);
    return state;
  }

  /** Compares the paths that the step uses with the ledger. A step that reads the harvest calls it first. */
  want(paths: Iterable<string>): Compared {
    this.compared = compare(this.run.ledgerOf(this.by), paths, (p) => this.stateOf(p), this.v);
    for (const p of this.compared.waiting) this.hold(`\`${p}\``, 'its file is not finished; the next run looks again');
    for (const p of this.compared.nowhere) this.hold(`\`${p}\``, 'no manifest has a line for it');
    return this.compared;
  }

  /** True when a line can be used today: it is live, or it was imported and its file is away for the moment. */
  usable(path: string): boolean {
    const s = this.stateOf(path).state;
    return s === 'live' || (s === 'waiting' && this.old(path) !== undefined);
  }
  private old(path: string): LedgerLine | undefined { return this.run.ledgerOf(this.by).find((l) => l.path === path); }
  line(path: string): ManifestLine {
    const found = this.usable(path) ? this.run.harvest.find(path) : undefined;
    if (!found) throw new Error(`${path} cannot be used in this run`);
    return found.line;
  }
  /** The day on which the line that was imported was written: a line that was written again with the same bytes changes no record. */
  dayOf(path: string): string {
    const old = this.old(path);
    const line = this.line(path);
    return (old && (old.sha256 === line.sha256.toLowerCase() || this.stateOf(path).state === 'waiting') ? old.at : line.timestamp_utc).slice(0, 10);
  }

  /** The bytes of a file to read a fact or an identifier in it, checked against the line. Nothing of them is copied. */
  look(path: string): Buffer | undefined {
    this.line(path);
    if (this.stateOf(path).state !== 'live') return undefined;
    const { line, raw } = this.run.harvest.find(path)!;
    try { return readFileOf(line, raw); } catch (e) { this.hold(`\`${path}\``, (e as Error).message); this.states.set(path, { state: 'waiting', sha256: line.sha256.toLowerCase(), class: line.license_class }); return undefined; }
  }

  /** Whether a file may be copied for a use. A refusal that a person must see is listed. */
  licence(path: string, use: Use): (Verdict & { copy: boolean }) {
    const line = this.line(path);
    const v = classOfLine(line);
    if (v.look) this.hold(`\`${path}\``, `not copied: ${v.look}. The statement is: "${one(line.license)}"`);
    return { ...v, copy: mayCopy(v, use) };
  }

  /** The ids of the museum. A new entity gets its id from here (`mint`). */
  get registry(): Registry {
    if (!this.ids) {
      this.ids = Registry.fromRecords(this.run.shards.recs.values(), (r) => this.run.shards.shardOf(r.id) === this.shard, { remember: true });
      for (const id of this.run.formerIds()) this.ids.claim(id);
    }
    return this.ids;
  }

  private get names(): NameIndex {
    return this.index ??= NameIndex.fromRecords([...this.run.shards.recs.values()].filter((r) => this.run.shards.shardOf(r.id) !== this.shard));
  }

  /**
   * The record that is meant, or nothing. An identifier joins. A name only proposes: the years and the description of the two
   * must agree. What was compared stands in reports/joins.md, also when no join was made.
   */
  join(from: string, asked: Known & { name: string; ext?: Record<string, string> }, classes: string[], except?: string): string | undefined {
    const row = (s: string) => { this.run.joins.get(this.step)!.push(`${from}: ${s}`); };
    for (const [list, n] of Object.entries(asked.ext ?? {})) {
      const id = this.registry.lookup([`${list}:${n}`]);
      if (id && id !== except && classes.includes(clsOf(id)) && this.run.shards.recs.has(id)) { row(`joined to \`${id}\`: both have the identifier ${list} ${n}`); return id; }
    }
    const read = classes.filter((c) => INDEXED.includes(c));
    const answer = read.length ? this.names.one(asked.name, read) : { why: 'none' as const };
    if (!answer.id || answer.id === except) {
      if (!except) row(`"${asked.name}" is not joined: ${answer.why === 'ambiguous' ? `${('ids' in answer && answer.ids ? answer.ids : []).map((x) => `\`${x}\``).join(', ')} answer to the name` : 'no record answers to the name'}`);
      return undefined;
    }
    const found = this.run.shards.recs.get(answer.id)!;
    const same = sameSubject(asked, found, asked.name);
    row(`"${asked.name}" is ${same.agree ? 'joined' : 'not joined'} to \`${answer.id}\`: ${same.says}`);
    return same.agree ? answer.id : undefined;
  }

  /** Hands a record over. The rules are applied when the step ends, because some of them need all its records. */
  add(rec: Rec, opts: AddOptions = {}): void {
    if (this.pending.has(rec.id)) throw new Error(`${rec.id} is given twice in the step "${this.step}"`);
    this.pending.set(rec.id, { rec: structuredClone(rec), opts });
  }

  /** The rules for one record. False: it is not written. */
  private rules(p: Pending): boolean {
    const { rec, opts } = p;
    const cls = clsOf(rec.id);
    const hits = entriesOf(rec);
    if (hits.length) { this.run.block(this.step, rec.id, hits); return false; }
    const what = `\`${rec.id}\``;
    if (holdsInsult(rec.label)) { this.hold(what, 'not written: its label holds a word of schema/names-guard.json'); return false; }
    const why = this.run.review.dropped(rec.id);
    if (why) { this.hold(what, `not written: the picture review list drops it (${why})`); return false; }
    const shard = this.run.shards.shardOf(rec.id);
    if (shard !== undefined && shard !== this.shard) throw new Error(`${rec.id} is a record of data/${cls}/${shard}-…: an id is never given twice`);
    if (this.registry.isAlias(rec.id)) throw new Error(`${rec.id} is the former id of another record: an id is never given twice`);
    // The statements about a life, before the description can change.
    if (cls === 'person') {
      const last = rec.end?.y;
      rec.rel = rec.rel?.flatMap((e) => {
        // A date without a precision is a year.
        const odd = outsideLife(e, rec.start && { p: 'year', ...rec.start }, rec.end && { p: 'year', ...rec.end });
        if (!odd) return [e];
        this.hold(what, `${e[0]} ${e[1]} lies outside the years of the life (${odd === 'statement' ? 'left out' : 'its years are left out'})`);
        if (odd === 'statement') return [];
        const { to, from, ...q } = e[2] ?? {};
        return [[e[0], e[1], odd === 'end' ? { ...q, ...(from === undefined ? {} : { from }) } : q] as typeof e];
      });
      rec.facts = rec.facts?.filter((f) => { const odd = oddFact(cls, f, last, rec.desc); if (odd) this.hold(what, `left out: ${odd}`); return !odd; });
      // The guard of the living asks who wrote the record. Here every source counts like the one that anybody can edit.
      const ties = forbiddenTies({ ...rec, prov: { by: 'ingest/wikidata' } });
      if (ties.length) {
        this.hold(what, `${ties.length} tie(s) of a person who may be living are left out (schema/living.json)`);
        rec.rel = rec.rel?.filter((e) => !ties.includes(`${e[0]} ${e[1]}`));
        rec.facts = rec.facts?.filter((f) => !ties.includes(`${f.k}: ${String(f.v)}`));
      }
    } else {
      rec.facts = rec.facts?.filter((f) => { const odd = oddFact(cls, f, undefined, rec.desc); if (odd) this.hold(what, `left out: ${odd}`); return !odd; });
    }
    // Names of Wikidata pass the whole guard, also in a record that another tool writes.
    if (rec.names?.length) {
      const n = rec.names.length;
      const rests = rec.src.some((s) => s.id === 'source/wikidata');
      const copy = { ...rec, names: rec.names, prov: rests ? { by: 'ingest/wikidata' } : rec.prov } as unknown as Record<string, unknown>;
      guardNames(copy);
      rec.names = copy.names as Rec['names'];
      const lost = n - (rec.names?.length ?? 0);
      if (lost) this.hold(what, `${lost} name(s) dropped by the name guard`);
    }
    if (rec.desc && !/^(?:media|source)$/.test(cls)) {
      const plain = (s: string) => one(s).replace(/[.\s]+$/, '').toLowerCase();
      const raw = rawLede(rec.desc) ?? (opts.raw?.some((r) => plain(r) === plain(rec.desc!)) ? 'is the description of a source, word for word' : undefined);
      if (raw) { this.hold(what, `its description is refused: it ${raw}. The museum writes its own sentence`); delete rec.desc; }
    }
    return true;
  }

  /** The flags of the words, of islam.museum and of the review list; then what the flags ask for. */
  private flags(): void {
    const known = flagClasses();
    const marks = loadMarks();
    const cleared = new Set((marks.cleared ?? []).filter((c) => !lineFaults(c, true).length).map((c) => c.id));
    const add = (rec: Rec, flags: Iterable<string>) => { const all = [...new Set([...(rec.flags ?? []), ...flags])].filter((f) => !known[f] || known[f]!.classes.includes(clsOf(rec.id))).sort(); if (all.length) rec.flags = all; else delete rec.flags; };
    const wordsOf = ({ rec, opts }: Pending): string[] => {
      const medium = rec.facts?.find((f) => /^(?:medium|material)$/.test(f.k));
      const texts: FlagText[] = [{ title: rec.label, desc: rec.desc, ...(rec.kind === 'human-remains' ? { name: 'human remains' } : {}), ...(medium ? { medium: String(medium.v) } : {}) }, ...(rec.names ?? []).map((n) => ({ title: n.t })), ...(opts.words ?? [])];
      const out = new Set(texts.flatMap(flagsFor));
      if (rec.id.startsWith('media/') && texts.some((t) => t.title && isHumanRemainsCaption(t.title))) out.add('human-remains');
      return [...out];
    };
    for (const { rec, opts } of this.pending.values()) {
      if (opts.im) add(rec, imFlags(opts.im));
      if (rec.id.startsWith('person/') && !cleared.has(rec.id) && ((opts.im && imMarks(opts.im, marks).length) || personMark(rec, marks))) add(rec, [NO_DEPICTION]);
    }
    const shown = new Set<string>();
    for (const p of this.pending.values()) {
      if (!p.rec.id.startsWith('object/')) continue;
      const pictures = (p.rec.img ?? []).filter((id) => this.pending.has(id));
      const got = this.run.review.flagsOf(p.rec.id, [...new Set([...(p.rec.flags ?? []), ...wordsOf(p)])], pictures);
      const object = new Set(got.object);
      // What the words of one picture say holds for that picture; a decision on the object or on the picture stands over them.
      for (const [id, flags] of got.media) {
        const m = this.pending.get(id)!;
        const own = this.run.review.apply(id, this.run.review.apply(p.rec.id, wordsOf(m)));
        const all = new Set([...(m.rec.flags ?? []), ...flags, ...own]);
        m.rec.flags = []; add(m.rec, all); shown.add(id);
        if (all.has('human-remains')) object.add('human-remains');
      }
      if (pictures.length && pictures.every((id) => this.pending.get(id)!.rec.flags?.includes('prophet-depiction'))) object.add('prophet-depiction');
      p.rec.flags = []; add(p.rec, object);
    }
    for (const p of this.pending.values()) if (p.rec.id.startsWith('media/') && !shown.has(p.rec.id)) { const all = this.run.review.apply(p.rec.id, [...new Set([...(p.rec.flags ?? []), ...wordsOf(p)])].sort()); p.rec.flags = []; add(p.rec, all); }
  }

  /** The rules of the pictures. A picture that breaks one is not written. */
  private pictures(): void {
    // A line with a fault lets nothing through. The hash of the file is compared by the check `depiction`: a new picture is derived after the import.
    const reviewed = new Set(readReviews().entries.map((e) => e.id));
    const cleared = new Set((loadMarks().cleared ?? []).filter((c) => !lineFaults(c, true).length).map((c) => c.id));
    const get = (id: string): Rec | undefined => this.pending.get(id)?.rec ?? this.run.shards.recs.get(id);
    const never = (id: string): boolean => Boolean(get(id)?.flags?.includes(NO_DEPICTION));
    for (const [id, { rec, opts }] of [...this.pending]) {
      if (!id.startsWith('media/')) continue;
      const refuse = (why: string) => { this.hold(`\`${id}\``, `not written: ${why}`); this.pending.delete(id); };
      const path = opts.lines?.[0]?.[0];
      if (!path) { refuse('a picture needs the manifest line of its file'); continue; }
      const lic = this.licence(path, 'picture');
      if (!lic.copy) { if (!lic.look) this.hold(`\`${id}\``, `not written: the class "${this.line(path).license_class}" is not copied`); this.pending.delete(id); continue; }
      rec.lic = lic.cls;
      const kept = this.line(path).credit;
      if (kept && rec.credit !== undefined && one(kept) !== one(rec.credit)) { refuse('its credit is not the credit line of the manifest, word for word'); continue; }
      rec.credit ??= kept;
      if (!rec.credit) { refuse('it has no credit line'); continue; }
      const person = (rec.rel ?? []).find((e) => e[0] === 'depicts' && never(e[1]));
      if (person) { refuse(`it would stand as a picture of ${person[1]}, who is never shown`); continue; }
      if (rec.flags?.includes('prophet-depiction')) { if (rec.file) rec.x = { ...rec.x, base: rec.file.base }; delete rec.file; delete rec.play; continue; }
      const holy = unreviewed([rec], cleared, reviewed)[0];
      if (holy) refuse(`${holy.message.replace(`${id}: `, '')}`);
    }
    for (const { rec } of this.pending.values()) {
      if (!rec.img) continue;
      if (rec.flags?.includes(NO_DEPICTION) || rec.flags?.includes('prophet-depiction')) { this.hold(`\`${rec.id}\``, 'it has no picture: it is never shown'); delete rec.img; continue; }
      const img = rec.img.filter((m) => { const r = get(m); return r && !r.flags?.includes('prophet-depiction') && (this.pending.has(m) || this.run.shards.shardOf(m) !== this.shard || !this.whole); });
      if (img.length) rec.img = img; else delete rec.img;
    }
    // A person with a picture and a holy word in the texts needs the flag or a reason (check `depiction`).
    for (const { id, message } of unreviewed([...this.pending.values()].map((p) => p.rec).filter((r) => r.id.startsWith('person/')), cleared, reviewed)) { this.hold(`\`${id}\``, message); delete this.pending.get(id)!.rec.img; }
  }

  /** A record that the museum has already under another id is not written a second time; what names it names the other one. */
  private twins(): void {
    for (const [id, { rec }] of [...this.pending]) {
      const cls = clsOf(id);
      if (rec.own || /^(?:media|source|period|area)$/.test(cls) || this.run.shards.shardOf(id) === this.shard) continue;
      const other = this.join(`\`${id}\``, { name: rec.label, start: rec.start, end: rec.end, desc: rec.desc, ext: rec.ext }, [cls], id);
      if (!other) continue;
      this.hold(`\`${id}\``, `not written: the museum has it as \`${other}\``);
      this.heirs.set(id, other);
      this.pending.delete(id);
    }
  }

  /** Edges lead to records that are there. */
  private edges(): void {
    const there = (id: string): boolean => this.pending.has(id) || (this.run.shards.recs.has(id) && !(this.whole && this.run.shards.shardOf(id) === this.shard));
    for (const { rec } of this.pending.values()) {
      if (rec.rel) rec.rel = rec.rel.flatMap((e): typeof rec.rel & object => {
        const to = this.heirs.get(e[1]) ?? e[1];
        if (there(to) && to !== rec.id) return [e[2] ? [e[0], to, e[2]] : [e[0], to]];
        this.hold(`\`${rec.id}\``, `the edge ${e[0]} to \`${to}\` is left out: there is no such record`);
        return [];
      });
    }
  }

  /** Ends the step: applies the rules, takes back what is gone, and writes the records, the ledger and the reports. */
  finish(): StepResult {
    const { shards } = this.run;
    const taken: string[] = [];
    const goneLines = this.compared.gone;
    const stay = this.run.ledger.filter((l) => !goneLines.some((g) => g.line === l));
    const out = takeOut(shards.recs, goneLines.map((g) => g.line), stay);
    for (const { line, why } of goneLines) taken.push(`\`${line.path}\`: ${why}; it had given ${line.made.map((id) => `\`${id}\``).join(', ')}`);
    for (const [id, next] of out.changed) if (goneLines.some((g) => g.line.made.includes(id))) taken.push(`\`${id}\` lost what only that file said (${lostWords(shards.recs.get(id)!, next)})`);

    for (const [id, p] of [...this.pending]) if (!this.rules(p)) this.pending.delete(id);
    this.twins();
    this.flags();
    this.pictures();
    this.edges();

    const before = this.whole ? shards.ofShard(this.shard) : [];
    const removed = this.whole ? before.filter((r) => !this.pending.has(r.id)) : [...out.removed].filter((id) => !this.pending.has(id)).map((id) => shards.recs.get(id)!);
    if (!this.whole) for (const [id, r] of out.changed) if (!this.pending.has(id) && !out.removed.has(id)) shards.put(r);
    const written: string[] = [];
    const formerly = new Set(this.run.formerIds());
    for (const { rec } of this.pending.values()) if (shards.put(numbers(rec), this.shard)) written.push(rec.id);
    const back = [...this.pending.keys()].filter((id) => formerly.has(id));
    if (removed.length || back.length) taken.push(...this.run.retire(removed, back));

    const result: StepResult = {
      fresh: this.compared.fresh.length, changed: this.compared.changed.length, same: this.compared.same.length, gone: goneLines.length,
      waiting: this.compared.waiting.length, records: this.pending.size, written: written.sort(), removed: removed.map((r) => r.id).sort() };
    this.keepLedger();
    this.run.write(taken);
    return result;
  }

  private keepLedger(): void {
    const old = this.run.ledgerOf(this.by);
    const made = new Map<string, Map<string, string[]>>();
    for (const { rec, opts } of this.pending.values()) opts.lines?.forEach((paths, i) => {
      const row = rec.src[i];
      // The row as the record holds it: the writer tidies it.
      const key = row && rowKey((JSON.parse(recordLine({ ...rec, src: [row], names: [], facts: [], rel: [], stops: [], start: undefined, end: undefined })) as Rec).src[0]!);
      for (const p of paths ?? []) { const of = made.get(p) ?? new Map<string, string[]>(); made.set(p, of); if (key) of.set(rec.id, [...(of.get(rec.id) ?? []), key]); }
    });
    for (const { rec, opts } of this.pending.values()) for (const p of opts.reads ?? []) { const of = made.get(p) ?? new Map<string, string[]>(); made.set(p, of); if (!of.has(rec.id)) of.set(rec.id, []); }
    const gone = new Set(this.compared.gone.map((g) => g.line.path));
    if (!this.whole) for (const l of old) if (!gone.has(l.path) && !made.has(l.path)) made.set(l.path, new Map(l.made.map((id) => [id, l.cites[id] ?? []])));
    if (!made.size) { if (old.length) this.run.setLedger(this.by, []); return; }
    const entries = [...made].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([path, of]): Entry => {
      const line = this.run.harvest.find(path)!.line;
      const was = old.find((l) => l.path === path);
      const sha256 = line.sha256.toLowerCase();
      const gave = { made: [...of.keys()].sort(), cites: Object.fromEntries([...of].map(([id, rows]) => [id, [...new Set(rows)].sort()])) };
      // Nothing new of the line itself: it keeps its day.
      const keep = was && (this.stateOf(path).state === 'waiting' || (was.sha256 === sha256 && was.class === line.license_class && was.v === this.v));
      return { source: this.run.sourceOfLedger(path, this.by) ?? line.source, line: keep ? { ...was, ...gave } : { path, sha256, at: line.timestamp_utc, class: line.license_class, by: this.by, v: this.v, ...gave, on: this.run.on } };
    });
    this.run.setLedger(this.by, entries);
  }
}

/** "2 names, 1 fact": how much a record lost. */
function lostWords(a: Rec, b: Rec): string {
  const n = (k: 'names' | 'facts' | 'rel' | 'img' | 'src', word: string) => { const d = (a[k]?.length ?? 0) - (b[k]?.length ?? 0); return d ? [`${d} ${word}${d > 1 ? 's' : ''}`] : []; };
  return [...n('src', 'source'), ...n('names', 'name'), ...n('facts', 'fact'), ...n('rel', 'edge'), ...n('img', 'picture')].join(', ') || 'a date';
}
