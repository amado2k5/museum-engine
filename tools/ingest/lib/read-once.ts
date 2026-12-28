// What a step read of the files of a slow drive, kept in the work folder of the museum (outside every repository), so that a plan and the import after it, or a run that was
// stopped, read no small file and hash no original twice. Nothing here is trusted by itself: the text of a small file counts only with the hash of its manifest line, which the gate
// compares again (`Gate.reason`), and the size of a picture only for a file that has the length and the time of the file whose hash was compared.
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { WORK } from '../../lib/paths.ts';
import { fileIn, pathKey, type ManifestLine } from './manifest.ts';
import type { Read } from './picture.ts';
import { outsideRepository } from './reports.ts';

/**
 * Where a raw folder may hold the texts of all sidecars of Wikimedia Commons in one file: on a slow drive 24,500 small files are seven hours, and this file is seconds. A row stands for
 * nothing by itself: the text counts only when its hash is that of the manifest line of the sidecar, and a sidecar without a row is read as ever.
 */
export const SIDECAR_TEXTS = 'index/commons-sidecar-texts.jsonl';
/** The files of that name that the raw folders have. A link that leads out of its folder is none. */
export const sidecarTexts = (raws: readonly string[]): string[] => raws.flatMap((raw) => { const f = fileIn(raw, SIDECAR_TEXTS); return f ? [f] : []; });

type Row = { path: string; sha256: string; text?: string; at?: string; read?: Read };
export class ReadOnce {
  readonly #file: string;
  readonly #rows = new Map<string, Row>();
  #open = true;
  /** How many texts the files of the harvest gave (`given`). */
  readonly given: number;
  /**
   * `name`: the file `$MUSEUM_WORK/ingest/<name>.jsonl`. Where there is no work folder nothing is kept, and every file is read.
   * `given`: files in which the ground work wrote the texts of many small files, one row `{ "path", "sha256", "text" }` for each (SIDECAR_TEXTS). They are read and never written.
   */
  constructor(name: string, work: string = WORK, given: readonly string[] = []) {
    for (const f of given) this.#load(f, (r) => (typeof r.text === 'string' ? { path: r.path, sha256: r.sha256, text: r.text } : undefined));
    this.given = this.#rows.size;
    this.#file = join(work, 'ingest', `${name}.jsonl`);
    try { mkdirSync(dirname(this.#file), { recursive: true }); outsideRepository(this.#file); } catch { this.#open = false; return; }
    if (existsSync(this.#file)) this.#load(this.#file, (r) => r);
  }
  /** A run that was stopped, or a copy that is not whole, can leave half a line: it is passed over, and the small file itself is read. */
  #load(file: string, takes: (r: Row) => Row | undefined): void {
    for (const l of readFileSync(file, 'utf8').split('\n')) { if (!l) continue; try { const r = takes(JSON.parse(l) as Row); if (typeof r?.path === 'string' && typeof r.sha256 === 'string') this.#rows.set(this.#key(r.path, r.sha256), r); } catch { /* read again */ } }
  }
  #key(path: string, sha256: string): string { return `${pathKey(path)} ${sha256.toLowerCase()}`; }
  #keep(r: Row): void { if (!this.#open) return; this.#rows.set(this.#key(r.path, r.sha256), r); appendFileSync(this.#file, `${JSON.stringify(r)}\n`); }

  text(line: ManifestLine): Buffer | undefined { const t = this.#rows.get(this.#key(line.local_path, line.sha256))?.text; return t === undefined ? undefined : Buffer.from(t, 'utf8'); }
  keepText(line: ManifestLine, text: string): void { if (this.text(line)?.toString('utf8') !== text) this.#keep({ path: line.local_path, sha256: line.sha256, text }); }

  /** The length and the time of the file of a line as it lies on the drive now. */
  #now(line: ManifestLine, raw: string): string | undefined {
    try { const f = fileIn(raw, pathKey(line.local_path)); if (!f) return undefined; const s = statSync(f); return `${s.size} ${Math.trunc(s.mtimeMs)}`; } catch { return undefined; }
  }
  size(line: ManifestLine, raw: string): Read | undefined {
    const r = this.#rows.get(this.#key(line.local_path, line.sha256));
    return r?.read && r.at !== undefined && r.at === this.#now(line, raw) ? r.read : undefined;
  }
  keepSize(line: ManifestLine, raw: string, read: Read): void { const at = this.#now(line, raw); if (at) this.#keep({ path: line.local_path, sha256: line.sha256, at, read }); }
}
