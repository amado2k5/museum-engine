import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openCommit, type ImRec } from '../ingest/lib/im-read.ts';
import { registry, type Subject } from './identify.ts';

export function identifyCopies(subjects: Subject[], records: Iterable<ImRec>): string[] {
  const wanted = new Set(subjects.flatMap((s) => s.wikidata ? [s.wikidata] : []));
  const matches = new Map<string, Set<string>>();
  for (const record of records) {
    if (record.status?.review !== 'published') continue;
    const q = (record.external_ids as { wikidata?: string } | undefined)?.wikidata;
    if (!q || !wanted.has(q)) continue;
    if (!matches.has(q)) matches.set(q, new Set());
    matches.get(q)!.add(record.id);
  }
  const ambiguous: string[] = [];
  for (const subject of subjects) {
    if (!subject.wikidata) continue;
    const ids = [...(matches.get(subject.wikidata) ?? [])].sort();
    subject.im = ids.length === 1 ? ids[0]! : null;
    if (ids.length > 1) ambiguous.push([subject.id, ...ids].join('\t'));
  }
  return ambiguous;
}

if (import.meta.main) {
  const commit = process.argv[2];
  if (!commit || !/^[a-f0-9]{40}$/.test(commit)) throw new Error('Give the full commit of islam.museum');
  const file = join(registry, 'subjects.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const ambiguous = identifyCopies(data.subjects, openCommit(commit).records());
  writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
  for (const row of ambiguous) console.log(row);
}
