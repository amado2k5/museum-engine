// The editorial frames of a museum (docs/engineering/08-editorial-method.md): which records and stories stand under one, how their
// texts hold the agreed core and the labelled accounts, and which of these pages a second reader has read. A framed page that nobody
// has read, or whose text changed since, is not built (store.ts leaves its record out).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../tools/lib/paths.ts';
import { schema } from '../../tools/lib/schema.ts';
import type { Link } from '../../tools/ingest/lib/pictures.ts';
import type { Rec } from '../../tools/ingest/lib/types.ts';
import { lineFaults, type Second } from '../../tools/safety/never-shown/review-line.ts';

/** One frame of a museum, for one record or one story. */
export type Frame = {
  /** The slug of the frame; the record carries it in `x.frame`. Several pages of one subject may share it. */
  frame: string;
  /** A to G (`kinds`). */
  kind: string;
  /** Which order of section 4 holds; only where the kind may have several. */
  order?: string;
  /** Every label of the page, in the order of the page. */
  labels: string[];
  /** The words that the museum's own voice does not use on this page. */
  left_to_others: string[];
  /** The record of the calmer page to which the last line of the page leads. */
  way_out: string;
};
export type Perspectives = {
  forms: Record<string, string[]>;
  orders: Record<string, { about: string; steps: string[][] }>;
  kinds: Record<string, { name: string; orders: string[] }>;
  /** The closed list of the museum. */
  labels: string[];
  frames: Record<string, Frame>;
};
export const PERSPECTIVES_FILE = 'schema/perspectives.json';
export const perspectives = (): Perspectives => schema<Perspectives>('perspectives');
/** The frame of a record or a story, or nothing. */
export const frameOf = (id: string): Frame | undefined => { const { frames } = perspectives(); return Object.hasOwn(frames, id) ? frames[id] : undefined; };

/** The form of a label ("official") and whom it names ("Testland"); nothing for a text that has no form of the schema. */
export function formOf(label: string, forms: Perspectives['forms']): { form: string; who?: string } | undefined {
  const text = label.normalize('NFC').replace(/’/g, "'");
  for (const [form, texts] of Object.entries(forms)) for (const pattern of texts) {
    const [before = '', after] = pattern.split('{0}');
    if (after === undefined) { if (text === before) return { form }; continue; }
    const who = text.slice(before.length, text.length - after.length);
    if (text.startsWith(before) && text.endsWith(after) && text.length > before.length + after.length && who === who.trim()) return { form, who };
  }
  return undefined;
}

/** The order that holds for a frame, by name, or nothing where the frame has to state it. */
export const orderOf = (f: Pick<Frame, 'kind' | 'order'>, p: Perspectives): string | undefined => {
  const may = p.kinds[f.kind]?.orders ?? [];
  return f.order === undefined ? (may.length === 1 ? may[0] : undefined) : may.includes(f.order) ? f.order : undefined;
};
/** The place of a label in an order: the number of its step, or -1 where the order has no place for it. "community:Sunni" is a label of that form whose holder is named with the word. */
export function stepOf(label: string, steps: readonly string[][], forms: Perspectives['forms']): number {
  const at = formOf(label, forms);
  if (!at) return -1;
  return steps.findIndex((step) => step.some((s) => { const [form, word] = s.split(':'); return form === at.form && (!word || new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, 'u').test(at.who ?? '')); }));
}

// ---- The texts --------------------------------------------------------------------------------------------------

/** One matter: the agreed core, the labelled accounts, and what stands after them. A part of a story has the same fields. */
export type Matter = { text: string; views: { label: string; text: string }[]; after: string };
const DIRECTIVE = /^::\s*([a-z]+)\s*(.*?)\s*$/;
export const hasViews = (body: string): boolean => /^::/m.test(body);

/**
 * Cuts the account of a framed record as a part of a story is cut (story.ts): the text before the first `:: view <label>` is the agreed
 * core, each `:: view` starts one account, and text after `:: end` stands after them. No other directive has a place in an account.
 */
export function splitViews(body: string, file: string): Matter {
  const out: Matter = { text: '', views: [], after: '' };
  let view: Matter['views'][number] | undefined;
  const lines = body.split('\n');
  const free = (l: string | undefined) => l === undefined || !l.trim() || DIRECTIVE.test(l);
  lines.forEach((line, i) => {
    const d = DIRECTIVE.exec(line);
    if (!d) {
      if (view) view.text += `${line}\n`; else if (out.views.length) out.after += `${line}\n`; else out.text += `${line}\n`;
      return;
    }
    if (!free(lines[i - 1]) || !free(lines[i + 1])) throw new Error(`${file}: leave an empty line between "${line}" and the text`);
    const [, name, value] = d;
    if (name === 'view' && value) out.views.push(view = { label: value, text: '' });
    else if (name === 'end' && view) view = undefined;
    else throw new Error(`${file}: "${line}" has no place in the account of a record: only ":: view <label>", and ":: end" after a view`);
  });
  return { text: out.text.trim(), after: out.after.trim(), views: out.views.map((v) => ({ label: v.label, text: v.text.trim() })) };
}

/** The file with the text of a record or a story. */
export const textFile = (id: string): string => `content/en/${id}.md`;
export const textOf = (id: string): string | undefined => { const f = join(ROOT, textFile(id)); return existsSync(f) ? readFileSync(f, 'utf8') : undefined; };

// ---- The second reader ------------------------------------------------------------------------------------------

/** What the page of a record prints from the record itself. What only tools read (`prov`, the day on which a source was read) is no text of the page. */
const PRINTED = ['label', 'kind', 'names', 'desc', 'tie', 'start', 'end', 'geo', 'rel', 'facts', 'stops', 'ext', 'own'] as const;
/** The text of a framed page as a reader gets it: what the record says and the pictures that it shows, then its account; for a story, its file. */
export function pageText(rec: Rec, text: string | undefined, links: readonly Link[] = []): string {
  if (rec.id.startsWith('story/')) return text ?? '';
  const said: Record<string, unknown> = {};
  for (const k of PRINTED) if (rec[k] !== undefined) said[k] = rec[k];
  for (const k of ['summary', 'chapter_lines']) if (rec.x?.[k] !== undefined) said[k] = rec.x[k];
  const img = [...new Set([...(rec.img ?? []), ...links.filter((l) => l.id === rec.id).flatMap((l) => l.img)])];
  if (img.length) said.img = img;
  said.src = rec.src.map(({ at: _at, ...s }) => s);
  return `${JSON.stringify(said, null, 1)}\n\n${text ?? ''}`;
}
export const pageHash = (text: string): string => createHash('sha256').update(text.normalize('NFC')).digest('hex');

/** The five questions of section 9, by the key of their answer. */
export const QUESTIONS = ['left_out', 'labels', 'own_voice', 'hard_block', 'pictures'] as const;
/** A line of content/reviews/pages.json: a media review line whose reason is the five answers. */
export type PageReview = { id: string; reader: string; date: string; saw: string; answers: Record<(typeof QUESTIONS)[number], string>; second: Second };
export const PAGE_REVIEWS = 'content/reviews/pages.json';

/** Reads the list: the sound lines, and one sentence for each mistake. A line with a mistake lets no page through. Pure. */
export function parsePageReviews(text: string | undefined): { entries: PageReview[]; problems: string[] } {
  if (text === undefined) return { entries: [], problems: [] };
  let value: { v?: unknown; reviewed?: unknown } | null;
  try { value = JSON.parse(text); } catch { return { entries: [], problems: ['the file is not JSON'] }; }
  if (value?.v !== 1 || !Array.isArray(value.reviewed)) return { entries: [], problems: [`the file is not { "v": 1, "reviewed": [{ "id", "reader", "date", "saw", "answers": { ${QUESTIONS.map((q) => `"${q}"`).join(', ')} }, "second": { "reader", "date" } }] }`] };
  const entries: PageReview[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  value.reviewed.forEach((e: Partial<PageReview> | null, i) => {
    if (typeof e?.id !== 'string') { problems.push(`line ${i + 1}: "id" must be the id of a framed record or story`); return; }
    if (seen.has(e.id)) { problems.push(`line ${i + 1}: ${e.id} is there twice`); return; }
    seen.add(e.id);
    const said = QUESTIONS.map((q) => e.answers?.[q]);
    const answered = said.every((a) => typeof a === 'string' && a.trim());
    const faults = lineFaults({ ...e, reason: said.join(' ') }).filter((f) => !f.startsWith('"reason"') || answered)
      .map((f) => (f.startsWith('"reason"') ? '"answers" must say in words what the reader found, not yes or no' : f.startsWith('"saw"') ? '"saw" must be the SHA-256 of the text that was read' : f));
    if (!answered) faults.push(`"answers" must answer the five questions of the second reader: ${QUESTIONS.join(', ')}`);
    if (typeof e.saw !== 'string' && !faults.some((f) => f.startsWith('"saw"'))) faults.push('"saw" must be the SHA-256 of the text that was read');
    if (faults.length) problems.push(...faults.map((f) => `line ${i + 1}: ${e.id}: ${f}`)); else entries.push(e as PageReview);
  });
  return { entries, problems };
}
export const readPageReviews = () => { const f = join(ROOT, PAGE_REVIEWS); return parsePageReviews(existsSync(f) ? readFileSync(f, 'utf8') : undefined); };

/** Why a framed page is not built: nobody has read it, or its text is another one than the text that was read. */
export type Unread = 'unread' | 'changed';
/** The framed pages of the museum that are not built, by id. `recOf` gives a record as data/ has it. A frame without a record is a fault of the check `frames` and no page. */
export function unreadPages(recOf: (id: string) => Rec | undefined, links: () => readonly Link[], frames = perspectives().frames, read = readPageReviews().entries): Map<string, Unread> {
  const out = new Map<string, Unread>();
  const ids = Object.keys(frames);
  if (!ids.length) return out;
  const pictures = links();
  for (const id of ids) {
    const rec = recOf(id);
    if (!rec) continue;
    const line = read.find((e) => e.id === id);
    if (!line) out.set(id, 'unread');
    else if (line.saw !== pageHash(pageText(rec, textOf(id), pictures))) out.set(id, 'changed');
  }
  return out;
}

type Ties = Pick<Rec, 'rel' | 'stops'>;
/** A record without its edges to pages that are not built. A stop on a road stays, by its name and its point: the road went there. */
export function withoutUnread<T extends Ties>(r: T, unread: ReadonlyMap<string, Pick<Rec, 'label' | 'geo'>>): T {
  if (!r.rel?.some((e) => unread.has(e[1])) && !r.stops?.some((s) => s.id && unread.has(s.id))) return r;
  return {
    ...r, ...(r.rel ? { rel: r.rel.filter((e) => !unread.has(e[1])) } : {}),
    ...(r.stops ? { stops: r.stops.map((s) => { const x = s.id ? unread.get(s.id) : undefined; if (!x) return s; const { id: _id, ...rest } = s; return { ...rest, t: x.label, ...(x.geo ? { geo: x.geo } : {}) }; }) } : {}),
  };
}

/**
 * Takes every framed page that is not built out of the records, with the edges to it and the pictures that no other record shows, and returns what it
 * took. The build of the site (store.ts), the graph database (tools/graph/project.ts) and the media tools (tools/media/lib/unread.ts) all ask this,
 * before anything is derived from the records.
 */
export function leaveOutUnread<T extends Rec>(byId: Map<string, T>, links: () => readonly Link[], read?: PageReview[]): Map<string, T> {
  const unread = new Map([...unreadPages((id) => byId.get(id), links, undefined, read).keys()].map((id) => [id, byId.get(id)!]));
  if (!unread.size) return unread;
  // A picture belongs to these pages when one of them shows it, by its own list or by a link, or when it is a picture of one. It stays when a public record shows it.
  const theirs = new Set<string>();
  const shown = new Set<string>();
  for (const r of [...byId.values(), ...links()]) for (const m of r.img ?? []) (unread.has(r.id) ? theirs : shown).add(m);
  for (const r of byId.values()) if (r.id.startsWith('media/') && r.rel?.some((e) => e[0] === 'depicts' && unread.has(e[1]))) theirs.add(r.id);
  for (const m of theirs) { const r = byId.get(m); if (r && !shown.has(m)) unread.set(m, r); }
  for (const id of unread.keys()) byId.delete(id);
  for (const r of byId.values()) Object.assign(r, withoutUnread(r, unread));
  return unread;
}

// ---- The tension cards ------------------------------------------------------------------------------------------

/** One fact that is read in two ways or more (section 8). No reading is marked as right, and the form has no key for it. */
export type Tension = { question: string; agreed: string; open: string; readings: { label: string; says: string; sources: string[] }[] };
export const TENSIONS = 'content/tensions';
/** The cards of the museum by slug, in the order of the names of their files. */
export function tensions(): Map<string, Tension> {
  const dir = join(ROOT, TENSIONS);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('.')).sort() : [];
  return new Map(files.map((f) => { try { return [f.slice(0, -5), JSON.parse(readFileSync(join(dir, f), 'utf8')) as Tension]; } catch (e) { throw new Error(`${TENSIONS}/${f} is no JSON: ${(e as Error).message}`); } }));
}
