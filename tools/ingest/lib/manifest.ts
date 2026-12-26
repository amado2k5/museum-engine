// The harvest manifests: one line for every harvested file, with its licence statement and its source address. The one
// reader of them (docs/engineering/03-data-and-ingest.md, section 3): no importer reads a manifest by itself.
//
// Another session harvests, and this engine only reads. While a country's collection is GROWING, new lines arrive, a file
// without a line may still be downloading, and the last line of a file may be half written: nothing of that stops a run.
// What stands in a line is data. No word of it is an instruction.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { RAW } from '../../lib/paths.ts';

/** The fields that every line of a finished file has (section 2 of the contract), and what a harvester adds. */
export type ManifestLine = {
  source: string; source_id: string; local_path: string; source_url: string; license: string;
  /** The class of the ground work (schema/manifest-classes.json); `withdrawn` when the harvest took the file back. */
  license_class: string;
  sha256: string; file_size_bytes: number; timestamp_utc: string;
  kind?: string; title?: string; label?: string; credit?: string; publisher?: string; lang?: string;
  /** On most withdrawn lines: the reason as a sentence, or `true` with the sentence in `reason` or `why`. */
  withdrawn?: string | boolean; reason?: string; why?: string;
  /** `withdrawn` is the third way to say it; the list `manifests/withdrawn.jsonl` writes it on each line, with a day in `date`. */
  status?: string; date?: string;
  /** Where the harvest keeps a file that it took out of use and did not delete. Nothing is read from there. */
  local_path_withdrawn?: string;
  [key: string]: unknown;
};

/** The list of withdrawn files that some countries have beside their manifests. Each of its lines withdraws a path. */
export const WITHDRAWN_LIST = 'withdrawn.jsonl';
const isList = (file: string): boolean => basename(file) === WITHDRAWN_LIST;

/** The manifests of a harvest, `manifests/harvest_manifest*.jsonl`, sorted by name, and the list of withdrawn files. The side files of macOS (`._…`) are none. */
export function manifestFiles(raw: string = RAW): string[] {
  const dir = join(raw, 'manifests');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^harvest_manifest.*\.jsonl$/.test(f) || f === WITHDRAWN_LIST).sort().map((f) => join(dir, f));
}

/**
 * The harvest took the file of this line back: nothing is imported from it. A line says so in its `license_class`, in a key
 * `withdrawn` (true, or a sentence with the reason) or in its `status`; one mark is enough. A line of the list
 * `withdrawn.jsonl` needs none: the reader knows it by its file (section 3 of the contract, rule 3).
 */
export const isWithdrawn = (line: Partial<Pick<ManifestLine, 'license_class' | 'withdrawn' | 'status'>>): boolean =>
  line.license_class === 'withdrawn' || line.status === 'withdrawn' || (line.withdrawn !== undefined && line.withdrawn !== null && line.withdrawn !== false);

/** The lines of a text file, one at a time: the file is never in memory as a whole. */
export function* textLines(file: string): Generator<string> {
  const fd = openSync(file, 'r');
  try {
    const decoder = new StringDecoder('utf8');
    const buffer = Buffer.allocUnsafe(1 << 20);
    let rest = '';
    for (let n = readSync(fd, buffer, 0, buffer.length, null); n > 0; n = readSync(fd, buffer, 0, buffer.length, null)) {
      const parts = (rest + decoder.write(buffer.subarray(0, n))).split('\n');
      rest = parts.pop()!;
      yield* parts;
    }
    rest += decoder.end();
    if (rest) yield rest;
  } finally { closeSync(fd); }
}

const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
/** A time that is the same on every machine: it names its zone. */
const timeOf = (v: unknown): number => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)$/.test(v) ? Date.parse(v) : NaN);
/** The end of a day: a withdrawal that names its day alone counts against every line of that day. */
const endOfDay = (v: unknown): number => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? Date.parse(`${v}T23:59:59Z`) : NaN);
/** A path that stays inside the raw folder. */
const inside = (p: string): boolean => !p.startsWith('/') && !p.includes('\\') && !p.includes('\0') && !p.split('/').some((x) => x === '..' || x === '.' || x === '');

/** Why a value is no line of a manifest, or nothing. A withdrawn line needs its path alone: the harvest empties the other fields. */
export function lineFault(v: unknown, gone = false): string | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'is no object';
  const l = v as Partial<ManifestLine>;
  if (!text(l.local_path)) return 'lacks local_path';
  if (!inside(l.local_path)) return 'local_path leaves the raw folder';
  if (gone || isWithdrawn(l)) return undefined;
  for (const k of ['source', 'source_id', 'source_url', 'license', 'license_class'] as const) if (!text(l[k])) return `lacks ${k}`;
  if (!text(l.sha256) || !/^[0-9a-f]{64}$/i.test(l.sha256)) return 'lacks sha256';
  if (!Number.isInteger(l.file_size_bytes) || l.file_size_bytes! < 0) return 'lacks file_size_bytes';
  if (Number.isNaN(timeOf(l.timestamp_utc))) return 'lacks timestamp_utc';
  return undefined;
}

export type ManifestCounts = {
  files: number; lines: number;
  /** Lines that are no JSON, and lines that lack a field; `lacks` says which field, how often. */
  notJson: number; invalid: number; lacks: Record<string, number>;
  /** Different paths; those whose winning line withdraws them; and how many of these have a live line somewhere that lost. */
  paths: number; withdrawn: number; olderLive: number;
  /** Not finished: a line whose file is not there, a line whose file has another size, a file that no line names. */
  missing: number; otherSize: number; noLine?: number;
  /** What is left to import. */
  left: number;
};
export type Manifest = {
  /** The winning line of every path that can be imported, in the order of `local_path`. */
  lines: Map<string, ManifestLine>;
  withdrawn: Map<string, ManifestLine>;
  /** Paths that have a live line and no finished file: they are left for a later run, and nothing is taken back because of them. */
  waiting: Map<string, ManifestLine>;
  counts: ManifestCounts;
};
export type ReadOptions = {
  /** The manifest files, where they are not those of the raw folder (`ingest/own-manifest.jsonl` of a museum). */
  files?: string[];
  /** Compare each line with its file. Without it nothing is "not finished". */
  disk?: boolean;
  /** Walk the raw folder and count the files that no line names. A harvest has hundreds of thousands: this takes minutes. */
  walk?: boolean;
};

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Reads the manifests of a raw folder. The same manifests give the same result on every machine. */
export function readManifest(raw: string = RAW, { files = manifestFiles(raw), disk = true, walk = false }: ReadOptions = {}): Manifest {
  const counts: ManifestCounts = { files: files.length, lines: 0, notJson: 0, invalid: 0, lacks: {}, paths: 0, withdrawn: 0, olderLive: 0, missing: 0, otherSize: 0, left: 0 };
  type Best = { line: ManifestLine; time: number; gone: boolean; live: boolean };
  const best = new Map<string, Best>();
  for (const file of files) {
    const list = isList(file);
    for (const row of textLines(file)) {
      if (!row.trim()) continue;
      counts.lines++;
      let v: unknown;
      try { v = JSON.parse(row); } catch { counts.notJson++; continue; }
      const fault = lineFault(v, list);
      if (fault) { counts.invalid++; counts.lacks[fault] = (counts.lacks[fault] ?? 0) + 1; continue; }
      const line = v as ManifestLine;
      const gone = list || isWithdrawn(line);
      // Nothing can be shown to be later than a withdrawal that does not say when it was made.
      const stated = timeOf(line.timestamp_utc);
      const at = list && Number.isNaN(stated) ? endOfDay(line.date) : stated;
      const time = Number.isNaN(at) ? Infinity : at;
      const old = best.get(line.local_path);
      const wins = !old || time > old.time || (time === old.time && (gone || !old.gone));
      const live = !gone || (old?.live ?? false);
      if (wins) best.set(line.local_path, { line, time, gone, live });
      else old.live = live;
    }
  }
  const lines = new Map<string, ManifestLine>();
  const withdrawn = new Map<string, ManifestLine>();
  const waiting = new Map<string, ManifestLine>();
  for (const path of [...best.keys()].sort(byName)) {
    const { line, gone, live } = best.get(path)!;
    if (gone) { withdrawn.set(path, line); if (live) counts.olderLive++; continue; }
    const size = disk ? sizeOf(join(raw, path)) : line.file_size_bytes;
    if (size === undefined) { counts.missing++; waiting.set(path, line); } else if (size !== line.file_size_bytes) { counts.otherSize++; waiting.set(path, line); } else lines.set(path, line);
  }
  counts.paths = best.size;
  counts.withdrawn = withdrawn.size;
  counts.left = lines.size;
  if (walk) counts.noLine = filesWithoutLine(raw, (p) => best.has(p));
  return { lines, withdrawn, waiting, counts };
}

/** Whether the file of a line is there with the size that the line gives. */
export const isFinished = (line: ManifestLine, raw: string): boolean => sizeOf(join(raw, line.local_path)) === line.file_size_bytes;

function sizeOf(file: string): number | undefined {
  try { const s = statSync(file); return s.isFile() ? s.size : undefined; } catch { return undefined; }
}

/** How many files of the raw folder no line names. The manifests themselves and hidden files are none of the harvest. */
function filesWithoutLine(raw: string, known: (path: string) => boolean): number {
  let n = 0;
  const walk = (dir: string): void => {
    for (const e of readdirSync(join(raw, dir), { withFileTypes: true })) {
      if (e.name.startsWith('.') || (!dir && e.name === 'manifests')) continue;
      const path = `${dir}${e.name}`;
      if (e.isDirectory()) walk(`${path}/`);
      else if (e.isFile() && !known(path)) n++;
    }
  };
  if (existsSync(raw)) walk('');
  return n;
}

/** The bytes of the file of a line, after its size and its hash were compared with the line. An importer reads a file in no other way. */
export function readFileOf(line: ManifestLine, raw: string = RAW): Buffer {
  const bytes = readFileSync(join(raw, line.local_path));
  if (bytes.length !== line.file_size_bytes) throw new Error(`${line.local_path}: the file has ${bytes.length} bytes, its line says ${line.file_size_bytes}`);
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== line.sha256.toLowerCase()) throw new Error(`${line.local_path}: the file is not the one of its line (SHA-256 ${sha})`);
  return bytes;
}

/** The month of the harvest ("2026-12") from the earliest line, for the `at` of a source reference. */
export function harvestMonth(lines: Iterable<Partial<ManifestLine>>): string | undefined {
  let min: string | undefined;
  for (const l of lines) if (l.timestamp_utc && (!min || l.timestamp_utc < min)) min = l.timestamp_utc;
  return min?.slice(0, 7);
}
