// What the compact file of Wikidata was made of, for the tool that writes it (../wikidata-compact.ts) and for the importers that read it. Nothing is written here.
import type { Harvest } from './harvest.ts';
import type { ManifestLine } from './manifest.ts';
import type { NameLanguages } from './names-in.ts';

/** Goes up when the tool makes other lines of the same parts: then the importers ask for a new run. */
export const COMPACT_V = 2;
export type CompactMeta = { v: number; about: string; quals: string[]; name_languages: NameLanguages; turkish_sitelinks?: true; items: number; parts: { path: string; sha256: string }[] };
const PART = /^wikidata\/entities(?:-extra)?\/part-\d+\.jsonl\.gz$/;
const REQUESTS = /^wikidata\/entities-extra\/part-requests-\d{4}-\d{2}-\d{2}\.jsonl\.gz$/;
/** The lines of the part files of a harvest, in the order of their paths. */
export const partLines = (harvest: Harvest): Map<string, ManifestLine> =>
  new Map(harvest.parts.flatMap((p) => [...p.read.lines].filter(([path, l]) => l.source === 'wikidata' && (PART.test(path) || REQUESTS.test(path)))).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
