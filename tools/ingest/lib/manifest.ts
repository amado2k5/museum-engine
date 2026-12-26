// The harvest manifests: one line for every harvested file, with its licence string and its source address. Another
// session harvests; this engine only reads. While a country's state is GROWING (HARVEST-STATUS.md of the harvest), new
// lines arrive, and a file without a line may still be downloading: a tool takes a file only through its line.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJsonl } from './jsonl.ts';
import { RAW } from '../../lib/paths.ts';

export type ManifestLine = {
  source: string; source_id?: string; local_path: string; source_url?: string; license?: string;
  timestamp_utc?: string; kind?: string; credit?: string; title?: string;
  /** Set when the harvest took the file back: the line stays, and nothing is imported from it. */
  _withdrawn?: unknown;
};

/** The manifests of the museum's harvest, `manifests/harvest_manifest*.jsonl`, sorted by name. */
export function manifestFiles(raw: string = RAW): string[] {
  const dir = join(raw, 'manifests');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^harvest_manifest.*\.jsonl$/.test(f)).sort().map((f) => join(dir, f));
}

export const isWithdrawn = (line: Pick<ManifestLine, '_withdrawn'>): boolean => Boolean(line._withdrawn);

/** Every line of every manifest, one at a time, the withdrawn ones too: a caller must see them to take a record back. */
export function* manifestLines(raw: string = RAW): Generator<ManifestLine> {
  for (const file of manifestFiles(raw)) for (const line of readJsonl<ManifestLine>(file)) if (line?.local_path) yield line;
}

/** The lines by local path, for the paths that start with one of the given prefixes. A path that any line withdraws is left out. */
export function manifestFor(prefixes: string[], raw: string = RAW): Map<string, ManifestLine> {
  const out = new Map<string, ManifestLine>();
  const gone = new Set<string>();
  for (const line of manifestLines(raw)) {
    if (!prefixes.some((p) => line.local_path.startsWith(p))) continue;
    if (isWithdrawn(line)) gone.add(line.local_path);
    else out.set(line.local_path, line);
  }
  for (const path of gone) out.delete(path);
  return out;
}

/** The month of the harvest ("2026-12") from the earliest line, for the `at` of a source reference. */
export function harvestMonth(lines: Iterable<ManifestLine>): string | undefined {
  let min: string | undefined;
  for (const l of lines) if (l.timestamp_utc && (!min || l.timestamp_utc < min)) min = l.timestamp_utc;
  return min?.slice(0, 7);
}
