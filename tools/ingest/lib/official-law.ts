import { museumSchema } from '../../lib/schema.ts';
import { allRecords } from './jsonl.ts';

export type OfficialLaw = { v: 1; law: string; article: string; says: string; source: string; page: string; url: string };

/** The museum must name the article, quote its text and cite a source record. */
export function officialLawFaults(value: unknown, sources: ReadonlySet<string>): string[] {
  const law = value as Partial<OfficialLaw> | undefined;
  if (!law) return ['schema/official-law.json is missing'];
  const faults: string[] = [];
  if (law.v !== 1) faults.push('the law needs version 1');
  for (const key of ['law', 'article', 'says', 'source', 'page', 'url'] as const) {
    const text = law[key];
    if (typeof text !== 'string' || !text.trim()) faults.push('missing ' + key);
  }
  if (law.source && (!/^source\/[a-z0-9-]+$/.test(law.source) || !sources.has(law.source))) faults.push('the law needs a source record');
  if (law.url && !/^https:\/\/[^\s/]+\.[^\s]+$/.test(law.url)) faults.push('the law needs an HTTPS address');
  return faults;
}

export function hasOfficialLaw(): boolean {
  const law = museumSchema<OfficialLaw | null>('official-law', null);
  if (!law) return false;
  const sources = new Set(museumSchema<{ sources: { id: string }[] }>('sources', { sources: [] }).sources.map((s) => s.id));
  if (!sources.has(law.source)) for (const record of allRecords(['source'])) sources.add(record.id);
  return !officialLawFaults(law, sources).length;
}
