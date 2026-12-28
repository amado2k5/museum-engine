import { findMarkers } from '../cite/markers.ts';
import { read, records, trackedFiles, type Check, type Problem } from './lib.ts';

type Scan = { title_page?: { leaf?: number; text?: string }; indexed?: boolean; vols?: { ia?: string; aco?: string; v: string }[] };

export function waitingForPages(text: string, scans: Map<string, Scan>): string[] {
  const waiting: string[] = [];
  for (const marker of findMarkers(text)) {
    if (!marker.page || marker.error) continue;
    const id = 'source/' + marker.slug;
    const scan = scans.get(id);
    if (!scan?.vols?.some((v) => v.ia || v.aco)) continue;
    const missing = [];
    if (!scan.title_page?.leaf || !scan.title_page.text?.trim()) missing.push('a title page');
    if (!scan.indexed) missing.push('a page index');
    if (missing.length) waiting.push(`${id}, ${marker.loc}: waits for ${missing.join(' and ')}`);
  }
  return waiting;
}

function waiting(): Problem[] {
  const scans = new Map<string, Scan>();
  for (const { rec } of records(['source'])) if (rec.x) scans.set(rec.id, rec.x as Scan);
  const problems: Problem[] = [];
  for (const file of trackedFiles()) {
    if (!file.startsWith('content/') || !file.endsWith('.md')) continue;
    for (const message of waitingForPages(read(file).toString('utf8'), scans)) problems.push({ file, message });
  }
  return problems;
}

export const pageNotice: Check = {
  name: 'title-pages',
  about: 'citations of scans that still need a title page or an index',
  run() {
    this.note = `${waiting().length} citation(s) waiting`;
    return [];
  },
};

export const titlePages: Check = {
  name: 'title-pages',
  about: 'every cited scan has a confirmed title page and a page index',
  run: waiting,
};
