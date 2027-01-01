// Reading an identifier in a file of the harvest. No identifier is typed: it counts when the file has it, and when the name that
// stands beside it there is the name that is meant (docs/engineering/03-data-and-ingest.md, section 7). Pure.
import { gunzipSync } from 'node:zlib';
import { readCsv } from './holders-read.ts';
import { normName } from './resolve.ts';

/** The JSON values in a file of the harvest: one for .json, one for each line for .jsonl, one for each row of a table (.csv, by its heads), all also gzipped. */
export function jsonOf(path: string, bytes: Buffer): unknown[] {
  try {
    const text = (path.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8');
    const name = path.replace(/\.gz$/, '');
    if (name.endsWith('.json')) return [JSON.parse(text)];
    if (name.endsWith('.csv')) return readCsv(text);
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

/** The objects of a file by each number and word that they hold directly, built once: a harvest file is asked for hundreds of identifiers. */
const indexes = new WeakMap<unknown[], Map<string, Set<Record<string, unknown>>>>();
function holding(values: unknown[], id: string): Iterable<Record<string, unknown>> {
  let index = indexes.get(values);
  if (!index) {
    indexes.set(values, index = new Map());
    for (const value of values) for (const o of objectsOf(value)) for (const v of Object.values(o)) {
      if (typeof v !== 'string' && typeof v !== 'number') continue;
      const of = index.get(String(v));
      if (of) of.add(o); else index.set(String(v), new Set([o]));
    }
  }
  return index.get(id) ?? [];
}

/** Whether a file has an entry with this identifier and one of these names. Undefined: it has no such identifier. */
export function identifierFits(values: unknown[], id: string, names: readonly string[], list?: string): boolean | undefined {
  // In a Wikidata entity, the GeoNames identifier is in a P1566 statement.
  // Its name belongs to the enclosing item, not the statement itself.
  if (list === 'geonames') {
    for (const value of values) {
      const item = value as { id?: string; claims?: { P1566?: { rank?: string; mainsnak?: { property?: string; datavalue?: { value?: string } } }[] } };
      if (typeof item?.id !== 'string' || !/^Q[1-9]\d*$/.test(item.id) || !Array.isArray(item.claims?.P1566)) continue;
      if (item.claims.P1566.some(c => c.rank !== 'deprecated' && c.mainsnak?.property === 'P1566' && c.mainsnak.datavalue?.value === id)) {
        return identifierFits(values, item.id, names);
      }
    }
  }
  const want = new Set(names.map(normName).filter(Boolean));
  let found: boolean | undefined;
  for (const o of holding(values, id)) {
    if (textsIn(o).some((t) => want.has(normName(t)))) return true;
    found = false;
  }
  return found;
}
/** The descriptions that a file gives, in any language. */
export const descriptionsIn = (values: unknown[]): string[] => values.flatMap((v) => [...objectsOf(v)]).flatMap((o) => Object.entries(o).filter(([k]) => /^(?:desc|descriptions?|den|dar)$/i.test(k)).flatMap(([, v]) => textsIn(v)));
