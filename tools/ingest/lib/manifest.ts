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
  /** `cc0`, `pd`, `cc-by`, …; `withdrawn` when the harvest took the file back. Every withdrawn line has it. */
  license_class?: string;
  /** On most withdrawn lines too: the reason as a sentence, or `true` with the sentence in `reason`. */
  withdrawn?: string | boolean; reason?: string;
  /** Where the harvest keeps a file that it took out of use and did not delete. Nothing is read from there. */
  local_path_withdrawn?: string;
};

/** The manifests of the museum's harvest, `manifests/harvest_manifest*.jsonl`, sorted by name. */
export function manifestFiles(raw: string = RAW): string[] {
  const dir = join(raw, 'manifests');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^harvest_manifest.*\.jsonl$/.test(f)).sort().map((f) => join(dir, f));
}

/**
 * The harvest took the file of this line back: nothing is imported from it. Read from the manifests of Turkey and Iraq on
 * 26 December 2026 (docs/engineering/notes/port.md): `license_class` says so on every such line, `withdrawn` on most.
 */
export const isWithdrawn = (line: Pick<ManifestLine, 'license_class' | 'withdrawn'>): boolean => line.license_class === 'withdrawn' || Boolean(line.withdrawn);

/** Every line of every manifest, one at a time, the withdrawn ones too: a caller must see them to take a record back. */
export function* manifestLines(raw: string = RAW): Generator<ManifestLine> {
  for (const file of manifestFiles(raw)) for (const line of readJsonl<ManifestLine>(file)) if (line?.local_path) yield line;
}

/**
 * The lines by local path, for the paths that start with one of the given prefixes: the newest line of each path. A path
 * that a line withdraws is left out, unless the harvest took the file again later.
 *
 * One path can have several lines. A withdrawal is written over the first line, with its old time, or added as a new line;
 * and the joined file `harvest_manifest.classified.jsonl` can still hold the line from before it. So the order of the lines
 * says nothing, and a line counts against a withdrawal only when its own time is later.
 */
export function manifestFor(prefixes: string[], raw: string = RAW): Map<string, ManifestLine> {
  const out = new Map<string, ManifestLine>();
  const gone = new Map<string, string>();
  for (const line of manifestLines(raw)) {
    const path = line.local_path;
    if (!prefixes.some((p) => path.startsWith(p))) continue;
    const time = line.timestamp_utc ?? '';
    if (isWithdrawn(line)) { if (time >= (gone.get(path) ?? '')) gone.set(path, time); }
    else if (time >= (out.get(path)?.timestamp_utc ?? '')) out.set(path, line);
  }
  for (const [path, time] of gone) if (!time || (out.get(path)?.timestamp_utc ?? '') <= time) out.delete(path);
  return out;
}

/** The month of the harvest ("2026-12") from the earliest line, for the `at` of a source reference. */
export function harvestMonth(lines: Iterable<ManifestLine>): string | undefined {
  let min: string | undefined;
  for (const l of lines) if (l.timestamp_utc && (!min || l.timestamp_utc < min)) min = l.timestamp_utc;
  return min?.slice(0, 7);
}
