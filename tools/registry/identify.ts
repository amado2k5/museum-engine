// Registry proposals are evidence for a reader. This command never assigns an identifier.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBlocked } from '../safety/blocked.ts';
import { readJsonl } from '../ingest/lib/jsonl.ts';
import { dateOf } from '../ingest/lib/rule.ts';
import { classify, type WdEntity } from '../ingest/lib/wd.ts';

export const registry = fileURLToPath(new URL('../../registry/', import.meta.url));
export type Subject = { id: string; label: string; wikidata: string | null; im: string | null };
export type Input = { museum: string; items: Iterable<WdEntity> };

export function fold(label: string): string {
  return label.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the(?: |$)/, '');
}

function evidence(item: WdEntity, museum: string): string {
  const text = [item.en!, item.den ?? ''].join(' ');
  const held = findBlocked(text);
  if (held.length) return 'held: an entry of the list ' + held.map((h) => h.entry).join(', ');
  const clean = (s: string) => s.replace(/[\t\n\r]+/g, ' ').trim();
  const start = dateOf(item, new Set(), 'P569', 'P580', 'P571')?.y;
  const end = dateOf(item, new Set(), 'P570', 'P582', 'P576')?.y;
  return [item.q, clean(item.en!), clean(item.den ?? ''), `${start ?? '?'}–${end ?? '?'}`, museum].join(' | ');
}

export function identify(subjects: Subject[], inputs: Input[]): string {
  const open = subjects.filter((s) => !s.wikidata).sort((a, b) => a.id.localeCompare(b.id));
  const names = new Map<string, Subject[]>();
  const matches = new Map<string, Map<string, string>>();
  for (const subject of open) {
    const key = fold(subject.label);
    if (!names.has(key)) names.set(key, []);
    names.get(key)!.push(subject);
    matches.set(subject.id, new Map());
  }
  for (const { museum, items } of inputs) {
    for (const item of items) {
      if (!item.en?.trim()) continue;
      const aliases = [item.en, ...(item.aen ?? []), ...(item.al?.en ?? [])];
      for (const name of new Set(aliases.map(fold))) {
        for (const subject of names.get(name) ?? []) {
          const cls = subject.id.split('/')[0]!;
          const type = classify(item);
          if (cls !== 'topic' && cls !== 'route' && (!type || type === 'skip' || type.cls !== cls)) continue;
          const found = matches.get(subject.id)!;
          if (!found.has(item.q)) found.set(item.q, evidence(item, museum));
        }
      }
    }
  }
  const rows = open.map((s) => {
    const found = matches.get(s.id)!;
    const state = found.size === 0 ? 'none' : found.size === 1 ? 'one' : 'several';
    const held = findBlocked(s.label);
    const label = held.length ? 'held: an entry of the list ' + held.map((h) => h.entry).join(', ') : s.label;
    const details = [...found].sort(([a], [b]) => a.localeCompare(b)).map(([, text]) => text);
    return [s.id, label, state, details.join(' ; ')].join('\t');
  });
  return ['id\tlabel\tstate\tcandidates', ...rows, ''].join('\n');
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  if (!files.length) throw new Error('Give the paths to the country compact files');
  const inputs = files.map((file) => ({ museum: basename(dirname(dirname(file))), items: readJsonl<WdEntity>(file) }));
  const { subjects } = JSON.parse(readFileSync(join(registry, 'subjects.json'), 'utf8'));
  writeFileSync(join(registry, 'subjects.proposed.tsv'), identify(subjects, inputs));
}
