// The importer of chosen records: `ingest/selected/<list>.json` of the museum names a small number of manifest lines, and gives for
// each record the fields that a person or a model wrote by hand. Its contract is contracts/selected.md. It is how a museum gets
// its first records; the importers of whole families come later.
//
// The list decides nothing that a rule decides: the licence, the flags, the joins, the names and the ledger are the gate's
// (lib/gate.ts). A statement of the list that rests on a line which the harvest took back goes with the line.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import sharp from 'sharp';
import { baseOfMediaId } from '../check/media-review.ts';
import { sourceFaults } from '../check/records.ts';
import { ROOT } from '../lib/paths.ts';
import { schema } from '../lib/schema.ts';
import { FORMAT } from '../media/lib/format.ts';
import { MIN_SIDE } from '../media/lib/probe.ts';
import { widthsFor } from '../media/lib/widths.ts';
import type { FlagText } from './lib/flags.ts';
import { Gate, type ImportRun } from './lib/gate.ts';
import { withoutRows } from './lib/ledger.ts';
import { isFinished } from './lib/manifest.ts';
import { normName } from './lib/resolve.ts';
import { isSlug } from './lib/slug.ts';
import { CLASSES, type DateV, type Rec, type Rel, type Src } from './lib/types.ts';
import type { Importer } from './run.ts';

/** A row of `src` in a list. `line` is the manifest path (or the paths) that the row stands for; without it the row names a page or a number in a source that the museum has. */
export type ListSrc = Omit<Src, 'at'> & { line?: string | string[] };
/** An edge to a record that is known by a name only: the gate looks for it, and joins it when the years and the description agree too. */
export type NamedRel = { rel: string; name: string; class: string | string[]; start?: DateV; end?: DateV; desc?: string; ext?: Record<string, string>; q?: Record<string, unknown> };
export type ListRecord = Omit<Rec, 'src' | 'rel' | 'ext' | 'prov' | 'file' | 'lic' | 'own' | 'aliases'> & {
  src: ListSrc[]; rel?: (Rel | NamedRel)[];
  /** An identifier of another system, with the file in which a tool reads it and its name. */
  ext?: Record<string, { id: string; line: string }>;
};
export type SelectedList = { v: 1; about: string; by: string; model?: string; records: ListRecord[] };

const KEYS = new Set(['id', 'kind', 'label', 'names', 'desc', 'tie', 'start', 'end', 'geo', 'geop', 'rel', 'facts', 'stops', 'ext', 'img', 'credit', 'page', 'src', 'imp', 'flags', 'x']);
const pathsOf = (s: ListSrc): string[] => (s.line === undefined ? [] : Array.isArray(s.line) ? s.line : [s.line]);
const isNamed = (e: Rel | NamedRel): e is NamedRel => !Array.isArray(e);

/** What is wrong with a list. Pure. A record is named by its place when its id is not usable. */
export function listFaults(list: SelectedList, predicates: Record<string, unknown>, kinds: Record<string, Record<string, unknown>>): string[] {
  const out: string[] = [];
  if (list?.v !== 1 || !Array.isArray(list.records)) return ['the list is { "v": 1, "about", "by", "records": [ … ] }'];
  for (const k of ['about', 'by'] as const) if (typeof list[k] !== 'string' || !list[k].trim()) out.push(`"${k}" must say ${k === 'by' ? 'who chose the records and wrote their fields' : 'what the list is'}`);
  const seen = new Set<string>();
  list.records.forEach((r, i) => {
    const cls = typeof r?.id === 'string' ? r.id.slice(0, r.id.indexOf('/')) : '';
    if (!(CLASSES as readonly string[]).includes(cls) || !isSlug(r.id.slice(cls.length + 1))) return void out.push(`record ${i + 1}: "id" is <class>/<slug>`);
    const bad = (what: string) => { out.push(`${r.id}: ${what}`); };
    if (seen.has(r.id)) bad('is there twice');
    seen.add(r.id);
    for (const k of Object.keys(r)) if (!KEYS.has(k)) bad(`the key "${k}" is not one that a list gives${k === 'lic' || k === 'file' ? ': it comes from the manifest line' : ''}`);
    if (typeof r.label !== 'string' || !r.label.trim()) bad('has no label');
    if (!kinds[cls]?.[r.kind]) bad(`"${r.kind}" is no kind of ${cls}`);
    if (!Array.isArray(r.src) || !r.src.length) return void bad('has no source');
    for (const [n, s] of r.src.entries()) {
      if (!/^source\/[a-z0-9-]+$/.test(s?.id ?? '')) bad(`src ${n}: "id" is the record of a source`);
      if ('at' in s) bad(`src ${n}: "at" comes from the manifest line`);
      if (!pathsOf(s).length && !s.loc && !s.url) bad(`src ${n}: names neither a manifest line nor a place in the source ("loc")`);
    }
    for (const e of r.rel ?? []) {
      const p = isNamed(e) ? e.rel : e[0];
      if (!Object.hasOwn(predicates, p)) bad(`"${p}" is no predicate`);
      if (isNamed(e) && (typeof e.name !== 'string' || !e.name.trim() || !e.class)) bad(`the edge ${p} needs a "name" and a "class"`);
    }
    // The same rule as the check `sources`: with two sources or more, every statement says which one.
    const rel = (r.rel ?? []).map((e): Rel => (isNamed(e) ? [e.rel, `"${e.name}"`, e.q] : e));
    for (const f of sourceFaults({ ...r, rel, src: r.src } as unknown as Rec, new Set(r.src.map((s) => s.id)))) out.push(f);
    for (const [k, e] of Object.entries(r.ext ?? {})) if (typeof e?.id !== 'string' || typeof e.line !== 'string') bad(`ext ${k}: { "id", "line" }: no identifier is typed, it is read in the file of a line`);
    if (cls === 'media') {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(r.id.slice(6))) bad('the id of a picture has two parts or more ("media/met-546454")');
      if (pathsOf(r.src[0]!).length !== 1) bad('the first source of a picture names one line: that of its file');
    }
  });
  return out;
}

/** The JSON values in a file of the harvest: one for .json, one for each line for .jsonl, both also gzipped. */
export function jsonOf(path: string, bytes: Buffer): unknown[] {
  const text = (path.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8');
  const name = path.replace(/\.gz$/, '');
  try {
    if (name.endsWith('.json')) return [JSON.parse(text)];
    if (/\.(?:jsonl|ndjson)$/.test(name)) return text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as unknown);
  } catch { /* A file that is not what its name says holds nothing to read. */ }
  return [];
}

function* objectsOf(v: unknown): Generator<Record<string, unknown>> {
  if (Array.isArray(v)) { for (const x of v) yield* objectsOf(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v as Record<string, unknown>;
  for (const x of Object.values(v)) yield* objectsOf(x);
}
const textsIn = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(textsIn) : v && typeof v === 'object' ? Object.values(v).flatMap(textsIn) : []);

/** Whether a file has an entry with this identifier and one of these names. Undefined: it has no such identifier. */
export function identifierFits(values: unknown[], id: string, names: readonly string[]): boolean | undefined {
  const want = new Set(names.map(normName).filter(Boolean));
  let found: boolean | undefined;
  for (const o of values.flatMap((v) => [...objectsOf(v)])) {
    if (!Object.values(o).some((v) => (typeof v === 'string' || typeof v === 'number') && String(v) === id)) continue;
    if (textsIn(o).some((t) => want.has(normName(t)))) return true;
    found = false;
  }
  return found;
}
/** The descriptions that a file gives, in any language. */
export const descriptionsIn = (values: unknown[]): string[] => values.flatMap((v) => [...objectsOf(v)]).flatMap((o) => Object.entries(o).filter(([k]) => /^(?:desc|descriptions?|den|dar)$/i.test(k)).flatMap(([, v]) => textsIn(v)));

const V = 1;
const listOf = (step: { list?: string }): string => `ingest/selected/${step.list}.json`;
function parse(text: string, file: string): SelectedList {
  if (!text) throw new Error(`the museum has no ${file}`);
  let list: SelectedList;
  try { list = JSON.parse(text) as SelectedList; } catch (e) { throw new Error(`${file}: ${(e as Error).message}`); }
  const faults = listFaults(list, schema('predicates').predicates, schema('kinds').kinds);
  if (faults.length) throw new Error(`${file}:\n  ${faults.join('\n  ')}`);
  return list;
}
const wanted = (list: SelectedList): string[] => [...new Set(list.records.flatMap((r) => [...r.src.flatMap(pathsOf), ...Object.values(r.ext ?? {}).map((e) => e.line)]))].sort();

/** One record of a list as the gate takes it, or undefined when nothing that it rests on can be used today. */
async function make(gate: Gate, run: ImportRun, item: ListRecord, set: string, prov: Rec['prov']): Promise<void> {
  const { src: rows, rel, ext, ...fields } = item;
  const what = `\`${item.id}\``;
  const media = item.id.startsWith('media/');
  const old = run.shards.recs.get(item.id);
  // The rows whose line is gone, blocked or not finished. An identifier file is a line too, but no source of a statement.
  const lines = rows.map((s) => pathsOf(s).filter((p) => gate.usable(p)));
  const lost = new Set(rows.flatMap((s, i) => (pathsOf(s).length && !lines[i]!.length ? [i] : [])));
  if (media && rows.some((s) => pathsOf(s).some((p) => !gate.usable(p)))) return;
  const src = rows.map((s, i): Src => {
    const path = lines[i]![0];
    const { line: _, ...row } = s;
    if (!path) return row;
    const l = gate.line(path);
    return { ...row, loc: s.loc ?? l.source_id, url: s.url ?? l.source_url, at: gate.dayOf(path) };
  });
  const edges: Rel[] = [];
  for (const e of rel ?? []) {
    if (!isNamed(e)) { edges.push(e); continue; }
    if (typeof e.q?.s === 'number' && lost.has(e.q.s)) continue;
    const to = gate.join(`${what}, ${e.rel}`, { name: e.name, start: e.start, end: e.end, desc: e.desc, ext: e.ext }, Array.isArray(e.class) ? e.class : [e.class]);
    if (to) edges.push(e.q ? [e.rel, to, e.q] : [e.rel, to]);
    else gate.hold(what, `the edge ${e.rel} to "${e.name}" is not made: a name alone joins nothing (reports/joins.md)`);
  }
  const ids = Object.fromEntries(Object.entries(ext ?? {}).map(([list, e]) => [list, e.id]));
  const whole: Rec = { ...fields, ...(ext ? { ext: ids } : {}), ...(edges.length ? { rel: edges } : {}), src, prov };
  const rec = withoutRows(whole, lost);
  if (!rec) return;
  const kept = lines.filter((_, i) => !lost.has(i));

  const reads: string[] = [];
  const names = [item.label, ...(item.names ?? []).map((n) => n.t)];
  // An identifier goes with its source, like every statement; one that stays is read in its file.
  const stated = Object.entries(ext ?? {}).filter(([list]) => rec.ext?.[list] !== undefined);
  delete rec.ext;
  for (const [list, e] of stated) {
    const take = () => { rec.ext = { ...rec.ext, [list]: e.id }; reads.push(e.line); };
    if (!gate.usable(e.line)) { gate.hold(what, `the identifier ${list} ${e.id} is left out: its file cannot be read today`); continue; }
    const bytes = gate.look(e.line);
    if (!bytes) { if (old?.ext?.[list] === e.id) take(); continue; }
    const fits = identifierFits(jsonOf(e.line, bytes), e.id, names);
    if (fits) take();
    else gate.hold(what, `the identifier ${list} ${e.id} is left out: ${fits === undefined ? 'its file does not hold it' : 'its file gives it another name'}`);
  }

  const raw: string[] = [];
  for (const [i, s] of rec.src.entries()) if (s.id === 'source/wikidata') for (const p of kept[i]!) { const b = gate.look(p); if (b) raw.push(...descriptionsIn(jsonOf(p, b))); }
  const words = [...new Set(kept.flat())].map((p): FlagText => { const l = gate.line(p); return { ...(typeof l.title === 'string' ? { title: l.title } : {}), ...(typeof l.label === 'string' ? { name: l.label } : {}) }; });

  if (media) {
    const path = kept[0]![0]!;
    const line = gate.line(path);
    rec.page ??= line.source_url;
    rec.x = { ...rec.x, set, original: path };
    const { copy, cls, version } = gate.licence(path, 'picture');
    if (copy) {
      const bytes = gate.look(path);
      if (!bytes) {
        // Its file is away for the moment: the picture stays as it was imported.
        if (!old) return;
        if (old.file) rec.file = old.file; else rec.x = { ...rec.x, ...(old.x?.base ? { base: old.x.base } : {}) };
      } else {
        const m = await sharp(bytes).metadata().catch(() => undefined);
        if (!m?.width || !m.height) { gate.hold(what, `\`${path}\` is no picture that can be read`); return; }
        const [ow, oh] = (m.orientation ?? 1) >= 5 ? [m.height, m.width] : [m.width, m.height];
        if (Math.max(ow, oh) < MIN_SIDE) { gate.hold(what, `the picture has ${ow} × ${oh} pixels; the longer side needs ${MIN_SIDE}`); return; }
        rec.file = { base: baseOfMediaId(item.id), w: widthsFor(ow), ow, oh, fmt: FORMAT };
      }
      if (version && cls.startsWith('cc-by')) rec.facts = [...(rec.facts ?? []).filter((f) => f.k !== 'licence'), { k: 'licence', v: `${(schema('licences').classes[cls] as { label: string }).label} ${version}`, s: 0 }];
    }
  }
  gate.add(rec, { lines: kept, reads, words, raw });
}

export const importer: Importer = {
  v: V,
  inputs({ run, fileText }, step) {
    const text = fileText(listOf(step));
    // What the manifests say of the lines of the list; not when they said it.
    return [text, ...wanted(parse(text, listOf(step))).map((p) => {
      const found = run.harvest.find(p);
      if (!found) return `${p} ${run.harvest.isWithdrawn(p) ? 'withdrawn' : 'none'}`;
      return JSON.stringify({ ...found.line, timestamp_utc: undefined, finished: isFinished(found.line, found.raw) });
    })];
  },
  async run(run, step) {
    const file = listOf(step);
    const list = parse(readFileSync(join(ROOT, file), 'utf8'), file);
    const name = `selected-${step.list}`;
    const prov: Rec['prov'] = { by: `ingest/${name}`, v: V, ...(list.model ? { model: list.model } : {}) };
    const gate = new Gate(run, { by: prov.by, v: V, step: step.name, shard: name, whole: true });
    const { fresh, changed } = gate.want(wanted(list));
    // The bytes of every new or changed line are compared with its hash before anything rests on it.
    for (const p of [...fresh, ...changed]) gate.look(p);
    for (const item of list.records) await make(gate, run, item, name, prov);
    return [gate.finish()];
  },
};
