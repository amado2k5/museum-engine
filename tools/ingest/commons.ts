// The importer of Wikimedia Commons and of the other holders of free pictures: pictures that have no object record behind them, as records of the class `media`.
// Its contract is contracts/commons.md. It decides no doubt: a file without an accepted reason, and a picture that a person must see first, get no record and a line in a list. It
// links nothing (tools/ingest/pictures.ts does), and it decides nothing that the gate decides: licences, flags, the hard block, the private lists and the ledger are lib/gate.ts's.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { baseOfMediaId } from '../check/media-review.ts';
import { readReviews } from '../check/depiction.ts';
import { country } from '../lib/config.mjs';
import { ROOT } from '../lib/paths.ts';
import { mustRead } from '../safety/pictures/read.ts';
import { engineLists, pictureRule } from '../safety/pictures/rule.ts';
import { isListed, readPrivateLists } from '../safety/private/lists.ts';
import { aiMade, asksForMaker, authorOf, authorUnknown, clip, commonsLicence, commonsMediaRecord, makerToName, plain, rawCategories, type Sidecar } from './lib/commons-media.ts';
import { wordPattern } from './lib/commons-places.ts';
import { englishTitle } from './lib/english-titles.ts';
import { Gate, type ImportRun, type StepResult } from './lib/gate.ts';
import { LEDGER, REPORTS } from './lib/harvest.ts';
import { readJsonl } from './lib/jsonl.ts';
import { classOfLine, mayCopy } from './lib/licence-class.ts';
import { readLedger } from './lib/ledger.ts';
import type { ManifestLine } from './lib/manifest.ts';
import { harvestStarted, PD_GROUPS, templateNames, unknownReasons, type PdGroup } from './lib/pd-reason.ts';
import { heldMark, panoramaOf, PHOTOGRAPH_GROUP_NAMES, PHOTOGRAPH_GROUPS, photographSidecar, type PhotographGroup } from './lib/photograph.ts';
import { licenceFact, pictureBarred, pictureFile, type Read } from './lib/picture.ts';
import { GROUP_NAMES, GROUPS, groupsOf, linesAbout, SHOWN, textChanged, textOf, waitingGroups, wordsOfSidecar, type Marks, type Queued, type Readers, type Released, type Words } from './lib/picture-queue.ts';
import { records } from './lib/picture-targets.ts';
import { LINK_CLASSES, readLinks } from './lib/pictures.ts';
import { ReadOnce, sidecarTexts } from './lib/read-once.ts';
import { slugify } from './lib/slug.ts';
import type { Fact, Rec } from './lib/types.ts';
import type { Importer } from './run.ts';

const V = 2;
export const SETTINGS_FILE = 'ingest/commons.json';
export const QUEUE = 'commons-queue.jsonl';
export const HELD = 'commons-licence.jsonl';
/** What the readers let out of the queue, with the hash of the words that stood beside each picture: a changed text asks again. */
export const RELEASED = 'commons-released.jsonl';
const COMMONS = 'wikimedia-commons';
export const SOURCES = [COMMONS, 'nasa', 'esa', 'dvids', 'gertrude-bell', 'awm'] as const;
export type Source = (typeof SOURCES)[number];
/** Where the ground work says how far each country is. */
const STATUS = process.env.MUSEUM_HARVEST_STATUS ?? '/Volumes/LaCie/country-museums/HARVEST-STATUS.md';

export type Settings = {
  sources: Source[]; leave_out_sets: string[]; group_a_sets: string[]; group_d_sets: string[]; not_the_country: string[];
  depicts: { id: string; to: string; why: string }[]; labels: { path: string; label: string; credit?: string }[];
};
/** Section 11 of the contract. */
export function readSettings(text: string): Settings {
  const stop = (why: string): never => { throw new Error(`${SETTINGS_FILE}: ${why}`); };
  if (!text) stop('the museum has no such file (contracts/commons.md, section 11)');
  let s: Partial<Settings> & { v?: number };
  try { s = JSON.parse(text) as Settings; } catch (e) { return stop((e as Error).message); }
  if (s.v !== 1) stop('"v" is 1');
  const known = ['v', 'sources', 'leave_out_sets', 'group_a_sets', 'group_d_sets', 'not_the_country', 'depicts', 'labels'];
  const other = Object.keys(s).filter((k) => !known.includes(k));
  if (other.length) stop(`no such key: ${other.join(', ')}`);
  const words = (k: 'leave_out_sets' | 'group_a_sets' | 'group_d_sets' | 'not_the_country'): string[] => { const v = s[k] ?? []; return Array.isArray(v) && v.every((x) => typeof x === 'string' && x.trim()) ? v : stop(`"${k}" is a list of words`); };
  const sources = s.sources ?? SOURCES.filter((x) => x !== 'dvids');
  if (!Array.isArray(sources)) stop('"sources" is a list');
  const unknown = sources.filter((x) => !SOURCES.includes(x));
  if (unknown.length) stop(`no such source: ${unknown.join(', ')}. The sources are ${SOURCES.join(', ')}`);
  const depicts = s.depicts ?? [], labels = s.labels ?? [];
  const text_ = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';
  if (!Array.isArray(depicts) || !depicts.every((d) => /^media\/(?:nasa|esa|dvids|bell|awm)-/.test(d?.id ?? '') && /^[a-z]+\/[a-z0-9-]+$/.test(d.to ?? '') && text_(d.why))) stop('a row of "depicts" is { "id", "to", "why" }, for a picture that is not of Commons');
  if (!Array.isArray(labels) || !labels.every((l) => text_(l?.path) && text_(l.label) && (l.credit === undefined || text_(l.credit)))) stop('a row of "labels" is { "path", "label", "credit" }');
  return { sources, leave_out_sets: words('leave_out_sets'), group_a_sets: words('group_a_sets'), group_d_sets: words('group_d_sets'), not_the_country: words('not_the_country'), depicts, labels };
}

// ── The lines of the harvest. ─────────────────────────────────────────────────────────────────────────────

const PICTURE = /\.(?:jpe?g|png|tiff?|webp|gif)$/i;
const setOf = (path: string): string => path.split('/').at(-2) ?? '';
const besideOf = (path: string): string => path.replace(/\.[^./]+$/, '.json');
/** A picture of the harvest: its path, the small file beside it, and for Commons the lines of all sets in which the file stands. */
type Item = { path: string; beside?: string; lines: ManifestLine[] };
type Lines = { items: Item[]; counts: Map<string, number>; /** Lines that do not agree about one file. */ apart: string[] };
const bump = (m: Map<string, number>, k: string, n = 1): void => { m.set(k, (m.get(k) ?? 0) + n); };

/** How a line would be judged when its reason were there: two lines of one file that differ in this do not agree (section 5 of the contract). */
function outcome(line: ManifestLine): string {
  const statement = line.license.replace(/\s+/g, ' ').trim();
  if (statement === 'No restrictions') return 'no restrictions';
  const v = classOfLine(line, undefined, undefined, statement === 'Public domain' ? { reason: 'died_100', words: [] } : undefined);
  return mayCopy(v, 'picture') ? `${v.cls} ${v.version ?? ''}` : 'refused';
}

/** The lines of the sources that the settings name. One file of Commons is one item: that of its first path in the alphabet. */
export function linesOf(all: Iterable<readonly [string, ManifestLine]>, settings: Settings): Map<Source, Lines> {
  const out = new Map<Source, Lines>(settings.sources.map((s) => [s, { items: [], counts: new Map(), apart: [] }]));
  const files = new Map<string, { path: string; line: ManifestLine }[]>();
  for (const [path, line] of all) {
    const of = out.get(line.source as Source);
    if (!of) continue;
    if (line.source !== COMMONS) {
      // Bell in Turkey and the War Memorial have the kind `file`, the album's list and a page of the web among them: only what ends like a picture is one.
      if (line.kind !== 'image' && line.kind !== 'file') continue;
      bump(of.counts, 'lines of pictures and files');
      if (PICTURE.test(path)) of.items.push({ path, lines: [line] }); else bump(of.counts, 'no picture');
      continue;
    }
    if (line.kind !== 'image') continue;
    bump(of.counts, 'lines');
    if (settings.leave_out_sets.includes(setOf(path))) { bump(of.counts, 'lines of a set that the settings leave out'); continue; }
    const rows = files.get(line.source_id);
    if (rows) rows.push({ path, line }); else files.set(line.source_id, [{ path, line }]);
  }
  const commons = out.get(COMMONS);
  if (commons) for (const [id, rows] of files) {
    rows.sort((a, b) => (a.path < b.path ? -1 : 1));
    const { path } = rows[0]!;
    bump(commons.counts, 'files');
    if (rows.length > 1) { bump(commons.counts, 'files in two sets or more'); bump(commons.counts, 'further lines of a file', rows.length - 1); }
    if (!PICTURE.test(path)) { bump(commons.counts, 'no picture'); bump(commons.counts, `no picture: ${/\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? 'without an ending'}`); continue; }
    if (new Set(rows.map((r) => outcome(r.line))).size > 1) { commons.apart.push(`the page ${id}: ${rows.map((r) => `\`${r.path}\` (${r.line.license})`).join(', ')}`); continue; }
    commons.items.push({ path, beside: besideOf(path), lines: rows.map((r) => r.line) });
  }
  for (const l of out.values()) l.items.sort((a, b) => (a.path < b.path ? -1 : 1));
  return out;
}

// ── The report. ───────────────────────────────────────────────────────────────────────────────────────────

const MOST = 50;
class Report {
  readonly counts: Map<string, number>;
  readonly lists = new Map<string, string[]>();
  constructor(counts: ReadonlyMap<string, number>) { this.counts = new Map(counts); }
  count(what: string, n = 1): void { bump(this.counts, what, n); }
  list(name: string, row: string): void { const of = this.lists.get(name); if (of) of.push(row); else this.lists.set(name, [row]); }
  rows(): string[] { return [...this.counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, n]) => `${k}: ${n}`); }
  sections(source: string): Map<string, string[]> {
    const out = new Map([[`${source}: counts`, this.rows()]]);
    for (const [name, rows] of [...this.lists].sort(([a], [b]) => (a < b ? -1 : 1))) out.set(`${source}: ${name} (${rows.length})`, rows.slice(0, MOST));
    return out;
  }
}

/** One line of the queue (section 8). `saw` is added by tools/media/look.ts. */
export type QueueRow = { id: string; group: string[]; word: string; title: string; date: string; description: string; categories: string[]; page: string; original: string; sha256: string; class: string; set: string; licence: string; /** The picture was let out before, and the words beside it have changed since. */ again?: string; saw?: string };
/** One line of the list of the files that a doubt about the licence holds (section 4): a public domain without an accepted reason, or a doubt about the photograph. */
export type HeldLine = { id: string; group: PdGroup | PhotographGroup; /** The name or the word that holds it. */ word?: string; categories: string[]; title: string; page: string; original: string; set: string };

type Ctx = { run: ImportRun; gate: Gate; settings: Settings; source: Source; report: Report; same: ReadonlySet<string>; once: ReadOnce; readers: Readers; queue: QueueRow[]; held: HeldLine[]; saw: ReadonlyMap<string, { saw: string; text: string }>; released: Map<string, Released>; waits: Map<string, number>; linked: ReadonlySet<string>; started: boolean; /** Names of templates that may be a reason, and are on no list. */ unknown: Map<string, number>; /** The numbers that no file of the repository may hold. */ secret: (q: string) => boolean; /** The Wikidata items of the records that are never shown, with the flag that says so. */ never: ReadonlyMap<string, string> };

/** The size and the file of a picture. An original is read once: the record of a line that did not change, or the note of an earlier run, spares it. */
async function fileOf(c: Ctx, id: string, path: string): Promise<{ file: NonNullable<Rec['file']> } | { why: string } | undefined> {
  const old = c.run.record(id);
  const kept = old?.x?.original === path ? old : undefined;
  if (kept?.file && c.same.has(path)) return { file: kept.file };
  const line = c.gate.line(path), raw = c.run.harvest.find(path)!.raw;
  let read: Read | undefined = c.gate.stateOf(path).state === 'live' ? c.once.size(line, raw) : undefined;
  if (!read) {
    const bytes = c.gate.look(path);
    // Its file is away for the moment: a picture that was imported stays as it was.
    if (!bytes) return kept?.file ? { file: kept.file } : undefined;
    read = await pictureFile(id, bytes);
    c.once.keepSize(line, raw, read);
  }
  return read;
}

/**
 * What the rule of the pictures would refuse at the door (gate.ts), as marks for the queue: a name or a kind of picture that it holds back stands before the readers too, with a copy to
 * look at, and not only as a row of held.md. Their line in content/reviews/media.json answers both.
 */
function ruled(c: Ctx, rec: Rec): Pick<Marks, 'dead' | 'remains' | 'figure'> {
  const look = c.readers.looks.get(rec.id);
  const v = pictureRule([rec], { lists: engineLists(), looks: look ? [look] : [] }).of(rec.id);
  if (v.state !== 'never' || v.why === 'flag') return {};
  return { [v.owes === 'modern-dead' ? 'dead' : v.owes === 'human-remains' ? 'remains' : 'figure']: v.says };
}

/** Whether the picture may have a record today: with a line in the queue when a person must see it first. */
function passes(c: Ctx, id: string, path: string, w: Words, marks: Marks, more: { page: string; set: string; licence: string }): boolean {
  const { report, gate } = c;
  if (c.settings.not_the_country.length && wordPattern(c.settings.not_the_country).test([w.title, w.description, ...(w.categories ?? [])].join(' | '))) { report.count('left out: a phrase of not_the_country'); return false; }
  const why = c.run.review.dropped(id);
  if (why) { report.count('dropped by the picture review'); return false; }
  if (c.readers.looks.get(id)?.answer.includes('refuse')) { report.count('refused by a reader'); return false; }
  const all = groupsOf(w, marks);
  for (const g of all) report.count(`group ${g.group} (${GROUP_NAMES[g.group]})`);
  if (all.length) report.count('in a group of the queue');
  if (!all.length) return true;
  const line = gate.line(path), sha256 = line.sha256.toLowerCase();
  const text = textOf(w), lines = linesAbout(id, c.readers), queued = c.saw.get(`${id} ${sha256}`);
  // What the readers answered for: the words of the queue row that they had before them, or those of the day on which the picture was let out.
  const before = c.released.get(id);
  const was = before?.sha256 === sha256 ? before : queued && lines ? { id, sha256, ...queued, lines } : undefined;
  const saw = queued?.saw ?? was?.saw;
  let waits: Queued[] = waitingGroups(all, id, c.readers, saw);
  const again = textChanged(was, text, lines);
  if (again) { waits = all; c.released.set(id, was!); report.count('asked again: the words beside a picture have changed since the look'); }
  if (!waits.length) { report.count('let out of the queue by the readers'); if (saw && lines) c.released.set(id, { id, sha256, saw, text, lines }); return true; }
  c.queue.push({ id, group: waits.map((g) => g.group), word: waits.map((g) => g.word).join('; '), title: w.title, date: w.date ?? '', description: clip(w.description ?? '', SHOWN), categories: [...(w.categories ?? [])], page: more.page, original: path, sha256, class: line.license_class, set: more.set, licence: more.licence, ...(again ? { again: 'the words beside it have changed since the look: a reader writes a new line' } : {}), ...(saw ? { saw } : {}) });
  bump(c.waits, more.set);
  return false;
}

/** The record as it was imported, given again: a file of it is away for the moment. */
function again(c: Ctx, id: string, item: Item): boolean {
  const old = c.run.record(id);
  if (!old || old.x?.original !== item.path) return false;
  const x = { ...old.x };
  delete x.alt; delete x.chapter_none;
  c.report.count('kept as imported: a file is away for the moment');
  return c.gate.add({ ...old, x }, { lines: [[item.path, ...(item.beside ? [item.beside] : [])]] });
}

const HOLDER = /metropolitan museum|cleveland museum of art|rijksmuseum|m(?:ü|u|ue)nzkabinett|princeton university art|walters art|art institute of chicago|minneapolis institute|national gallery of art|smithsonian|penn museum|wellcome|classical numismatic group|\bcng\b|cngcoins/i;

// ── Commons. ──────────────────────────────────────────────────────────────────────────────────────────────

/** The fact of the licence: for the public domain with its reason, word for word, and where the name of it stands on the file page. */
export function reasonWords(words: readonly string[], categories: readonly string[]): string {
  const has = new Set(categories), part = (what: string, of: string[]) => (of.length ? [`Commons ${what}: ${of.join('; ')}`] : []);
  return ['Public domain', ...part('category', words.filter((w) => has.has(w))), ...part('template', words.filter((w) => !has.has(w)))].join('; ');
}

async function commons(c: Ctx, item: Item): Promise<void> {
  const { gate, report, run } = c;
  const { path } = item, beside = item.beside!;
  const line = gate.line(path), id = `media/commons-${line.source_id}`, set = setOf(path);
  if (pictureBarred(line)) { report.count('pictures left out by no_pictures_from'); return; }
  const mark = [line, ...item.lines].map((l) => l.image_withheld).find((v) => v && !/^(?:false|no|0)$/i.test(String(v)));
  if (mark) { report.count('withheld by the harvest'); return; }
  const kept = c.once.text(gate.line(beside));
  const read = gate.reason(path, beside, { started: c.started, ...(kept ? { kept } : {}) });
  if (!read) { if (!again(c, id, item)) report.count('not finished: the file or its sidecar is away'); return; }
  const s = read.sidecar;
  if (!kept?.equals(read.bytes)) c.once.keepText(gate.line(beside), read.bytes.toString('utf8'));
  const title = plain(s.title).replace(/^File:/i, '');
  if (plain(s.license) !== line.license.replace(/\s+/g, ' ').trim()) { report.count('held: the sidecar and the line state different licences'); gate.hold(`\`${id}\``, `not written: the line says "${line.license}", and the sidecar "${plain(s.license)}"`); return; }
  // A file that somebody wants deleted, or whose licence somebody disputes, waits until Commons has decided; one that Commons marks as without freedom of panorama waits too.
  const names = templateNames(s.templates ?? gate.line(beside).templates ?? line.templates), all = [...rawCategories(s), ...names];
  const hold = (group: HeldLine['group'], word?: string): void => {
    report.count(PHOTOGRAPH_GROUPS.includes(group as PhotographGroup) ? `held: ${PHOTOGRAPH_GROUP_NAMES[group as PhotographGroup]}` : `public domain, held: ${group}`);
    if (!PHOTOGRAPH_GROUPS.includes(group as PhotographGroup)) report.count(`public domain, held: ${group} (lines)`, item.lines.length);
    c.held.push({ id, group, ...(word ? { word } : {}), categories: [...rawCategories(s), ...names.filter((t) => /^(?:PD[- ]|CC[- ]BY|GFDL)/i.test(t))], title, page: s.description_url ?? '', original: path, set });
  };
  for (const where of panoramaOf(names)) report.count(`files with a template of the freedom of panorama: ${where}`);
  const held = heldMark(rawCategories(s), names);
  if (held) { hold(held.group, held.word); return; }
  if (read.pd) {
    const { words, reason, group, signal, templates } = read.pd;
    report.count(signal ? 'public domain: the templates were read' : 'public domain: the templates are not there yet');
    if (signal) for (const n of unknownReasons(templates)) bump(c.unknown, n);
    if (!words) { hold(group!, read.pd.word); return; }
    report.count(`public domain, copied: ${reason}`); report.count(`public domain, copied: ${reason} (lines)`, item.lines.length);
  }
  const by = read.by && !('out' in read.by) ? read.by.name : undefined;
  if (read.by) {
    if ('out' in read.by) {
      const { out, name } = read.by;
      report.count(`"No restrictions", held: ${out === 'private' ? 'a private institution: the founder may widen the rule' : out === 'date' ? 'a public institution, and no date before 1930' : 'no public institution of the list says it'}`);
      if (name) report.count(`"No restrictions", held: ${name}`);
      return;
    }
    report.count('"No restrictions", copied'); report.count(`"No restrictions", copied: ${by}`);
  }
  const lic = gate.licence(path, 'picture');
  if (!lic.copy) { report.count(`refused by the gate: ${lic.sort ?? 'its class is not copied'}`); if (/licence ouverte/i.test(line.license)) report.list('"Licence Ouverte", which waits for the founder', `\`${id}\`: ${title}`); return; }
  // Where the photograph of a free work has a licence of its own, the record takes that one and names the photographer.
  const photograph = read.pd?.photograph;
  const file = photograph ? photographSidecar(s, photograph, all) : s;
  if (!file || (asksForMaker(file) && !makerToName(file))) { hold('maker'); return; }
  if (photograph) report.count(`two licences: the work is free, and the photograph has ${photograph.name}`);
  const second = commonsLicence(file, undefined, by);
  if (!second.copy) { report.count('refused by the second reading of the sidecar'); gate.hold(`\`${id}\``, `not written: ${second.why}`); return; }
  const ai = aiMade(s);
  if (ai) { report.count('made or changed by artificial intelligence'); report.list('made or changed by artificial intelligence', `\`${id}\`: "${ai}", ${title}`); return; }
  const free = read.pd?.words ? reasonWords(read.pd.words, rawCategories(s)) : undefined;
  const licence = photograph || !free ? second.name : free;
  const w = wordsOfSidecar(s);
  const inA = c.settings.group_a_sets.find((x) => item.lines.some((l) => setOf(l.local_path) === x));
  const inD = c.settings.group_d_sets.find((x) => item.lines.some((l) => setOf(l.local_path) === x));
  const marks: Marks = { ...(inA ? { wholeSetInA: `the set ${inA}` } : {}), ...(inD ? { wholeSetInD: `the set ${inD}` } : {}), ...(item.lines.some((l) => l.human_remains === true || l.sensitive === 'human-remains') ? { remains: 'the mark of the harvest' } : {}) };
  // The file's own statement "depicts" counts as a word does: a record that is never shown closes the picture until a person has looked.
  const stated = typeof s.depicts === 'string' ? s.depicts.split('|').map((q) => q.trim()).filter((q) => /^Q[1-9]\d*$/.test(q)) : [];
  const shows = stated.map((q) => c.never.get(q)).filter((flag) => flag !== undefined);
  if (shows.length) marks[shows.includes('modern-dead') ? 'dead' : 'holy'] = 'its statement "depicts" names a record that is never shown';
  const provisional = commonsMediaRecord({ ...file, set }, { base: '', w: [], ow: 0, oh: 0, fmt: '' }, gate.dayOf(path), (flags) => run.review.apply(id, flags), undefined, by);
  if ('why' in provisional) { report.count('no record: its sidecar lacks what a record needs'); gate.hold(`\`${id}\``, `not written: ${provisional.why}`); return; }
  if (!passes(c, id, path, w, { ...ruled(c, { ...provisional.rec, prov: { by: gate.by, v: V } }), ...marks }, { page: s.description_url ?? '', set, licence })) return;
  const got = await fileOf(c, id, path);
  if (!got) { if (!again(c, id, item)) report.count('not finished: the file or its sidecar is away'); return; }
  if ('why' in got) { report.count('pictures too small or unreadable'); gate.hold(`\`${id}\``, `\`${path}\` ${got.why}`); return; }
  const made = commonsMediaRecord({ ...file, set }, got.file as Required<NonNullable<Rec['file']>>, gate.dayOf(path), (flags) => run.review.apply(id, flags), undefined, by);
  if ('why' in made) { report.count('no record: its sidecar lacks what a record needs'); gate.hold(`\`${id}\``, `not written: ${made.why}`); return; }
  const { rec } = made;
  for (const f of rec.facts!) if (f.k === 'licence') f.v = licence;
  // Both sides are kept: the licence of the photograph above, and why the work in it is free.
  if (photograph) rec.facts!.push({ k: 'the work that it shows', v: clip(free!, 300), s: 0 });
  // A number of a private list never enters the repository, and nothing says which it was.
  const depicts = [...new Set(stated)].filter((q) => !c.secret(q));
  rec.x = { ...rec.x, original: path, ...(depicts.length ? { depicts } : {}) };
  rec.prov = { by: gate.by, v: V };
  englishTitle(rec);
  if (!gate.add(rec, { lines: [[path, beside]] })) { report.count('refused by the gate at the door'); return; }
  report.count('records given to the gate');
  const author = authorOf(s.artist);
  if (authorUnknown(author)) report.list('authors unknown', `\`${id}\`: ${title}`);
  if (rec.desc === rec.label) report.list('pictures without a description that can be used, the linked ones first', `${c.linked.has(id) ? '' : ' '}\`${id}\`: ${title}`);
  if (HOLDER.test([s.title, s.credit, s.artist, s.description].join(' | '))) report.list('files that name a holder of the family objects; they are not joined', `\`${id}\`: ${title}`);
}

// ── NASA, ESA, DVIDS, the Gertrude Bell Archive and the Australian War Memorial. ─────────────────────────

/** What the record file of a holder says, in one form. An empty value of the Bell archive is `{}`. */
export type HolderPicture = { number: string; title?: string; description?: string; credit?: string; author?: string; date?: string; origin?: string; page?: string; licence?: string; keywords: string[]; caution?: string };
const said = (v: unknown): string | undefined => (typeof v === 'string' || typeof v === 'number' ? plain(String(v)) || undefined : undefined);
const last = (path: string): string => path.split('/').at(-1)!.replace(/\.[^.]+$/, '');
/** The record file of one holder. Pure. `file` is nothing where the holder has none (the War Memorial, Bell in Turkey). */
export function readHolder(source: Source, path: string, line: Pick<ManifestLine, 'title'> & { page?: unknown }, file?: Record<string, unknown>): HolderPicture {
  const f = file ?? {}, page = said(f.source_page) ?? said(line.page);
  const words = (v: unknown): string[] => (Array.isArray(v) ? v.map(said).filter((x) => x !== undefined) : said(v)?.split(/[,;|]/).map((x) => x.trim()).filter(Boolean) ?? []);
  const common = { title: said(f.title) ?? said(line.title), description: said(f.description), credit: typeof f.credit === 'string' ? f.credit.trim() || undefined : undefined, date: said(f.date), page, keywords: words(f.keywords) };
  switch (source) {
    case 'nasa': return { ...common, number: said(f.nasa_id) ?? path.split('/').at(-2)! };
    case 'esa': return { ...common, number: said(f.mediaId) ?? /^\d+/.exec(last(path))?.[0] ?? '', licence: said(f.licence) };
    case 'dvids': return { ...common, number: said(f.photo_id) ?? last(path), author: said(f.author), origin: said(f.location), caution: said(f.caution) };
    case 'gertrude-bell': {
      const r = (f.record ?? {}) as Record<string, unknown>;
      return { number: last(path), title: said(r.title) ?? said(line.title), description: said(r.descri), credit: 'Gertrude Bell Archive, Newcastle University', author: said(r.creato), date: said(r.date), origin: said(f.album_title), page: said(f.item_url) ?? page, keywords: words(r.local) };
    }
    default: return { ...common, number: last(path) };
  }
}
const PREFIX: Record<Exclude<Source, typeof COMMONS>, string> = { nasa: 'nasa', esa: 'esa', dvids: 'dvids', 'gertrude-bell': 'bell', awm: 'awm' };

/** The record of a picture that is not of Commons (section 3 of the contract), or why there is none. It has no date and no place of its own: what the source says is a fact. Pure. */
export function otherMediaRecord(source: Exclude<Source, typeof COMMONS>, h: HolderPicture, o: { path: string; line: Pick<ManifestLine, 'source_url' | 'credit'>; file: NonNullable<Rec['file']>; at: string; licence: Fact; by: string; row?: { label: string; credit?: string }; depicts?: readonly string[] }): { rec: Rec } | { why: string } {
  const slug = slugify(h.number), id = `media/${PREFIX[source]}-${slug}`;
  if (!slug) return { why: 'it has no number that an id can be made of' };
  const label = o.row?.label ?? h.title;
  if (!label) return { why: 'it has no title: a person writes one in "labels" of ingest/commons.json' };
  // The line of the harvest gives the credit letter for letter where it has one; a person gives it only where the line and the file have none.
  const credit = o.line.credit ?? h.credit ?? o.row?.credit;
  if (!credit) return { why: 'it has no credit: a person writes one in "labels" of ingest/commons.json' };
  const page = h.page ?? o.line.source_url;
  const facts: Fact[] = [];
  const fact = (k: string, v: string | undefined) => { if (v) facts.push({ k, v: clip(v, 300), s: 0 }); };
  fact('author', h.author);
  facts.push(o.licence);
  fact('date', h.date);
  fact('origin', h.origin);
  return { rec: {
    id, kind: source === 'gertrude-bell' || source === 'dvids' ? 'photograph' : 'image', label: clip(label, 90), desc: clip(h.description ?? label, 240), facts, file: { ...o.file, base: baseOfMediaId(id) },
    ...(o.depicts?.length ? { rel: o.depicts.map((to): [string, string, { s: number }] => ['depicts', to, { s: 0 }]) } : {}),
    credit, page, x: { set: source, original: o.path }, src: [{ id: `source/${source}`, loc: h.number, url: page, at: o.at }], prov: { by: o.by, v: V },
  } };
}

async function other(c: Ctx, item: Item, given: Set<string>): Promise<void> {
  const { gate, report, settings } = c;
  const { path, beside } = item, source = c.source as Exclude<Source, typeof COMMONS>;
  const line = gate.line(path);
  if (pictureBarred(line)) { report.count('pictures left out by no_pictures_from'); return; }
  if (line.image_withheld && !/^(?:false|no|0)$/i.test(String(line.image_withheld))) { report.count('withheld by the harvest'); return; }
  const old = (gate.stateOf(path).state === 'waiting' || (beside && gate.stateOf(beside).state === 'waiting')) ? readLedgerOf(c).get(path)?.find((x) => x.startsWith('media/')) : undefined;
  let file: Record<string, unknown> | undefined;
  if (beside) {
    const bytes = gate.look(beside);
    if (!bytes) { if (!old || !again(c, old, item)) report.count('not finished: the file or its record is away'); return; }
    try { file = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>; } catch { report.count('a record file that is no JSON'); gate.hold(`\`${beside}\``, 'it is no JSON'); return; }
  }
  const lic = gate.licence(path, 'picture');
  if (!lic.copy) { report.count(`refused by the gate: ${lic.sort ?? 'its class is not copied'}`); return; }
  const h = readHolder(source, path, line, file), row = settings.labels.find((l) => l.path === path);
  const id = `media/${PREFIX[source]}-${slugify(h.number)}`;
  // The holder's own words for the licence where they say more than the class: "CC BY-SA 3.0 IGO".
  const licence: Fact = h.licence && line.license.startsWith(h.licence) ? { k: 'licence', v: h.licence, s: 0 } : licenceFact(lic.cls, lic.version);
  const w: Words = { title: row?.label ?? h.title ?? '', description: h.description ?? '', categories: h.keywords, date: h.date ?? '' };
  const make = (f: NonNullable<Rec['file']>) => otherMediaRecord(source, h, { path, line, file: f, at: gate.dayOf(path), licence, by: gate.by, ...(row ? { row } : {}), depicts: settings.depicts.filter((d) => d.id === id).map((d) => d.to) });
  // Asked before the bytes are read: a picture without a title or a credit has no record, whatever its size.
  const first = make({ base: '', w: [], fmt: '' });
  if ('why' in first) { report.count('held: a person must give a title, a credit or a number'); report.list('pictures that wait for a row of "labels"', `\`${path}\`: ${first.why}`); return; }
  if (given.has(id)) { report.count('held: its number is that of another picture'); gate.hold(`\`${path}\``, `not written: \`${id}\` is another picture of the same source`); return; }
  given.add(id);
  const marks: Marks = { ...(h.caution ? { people: 'the caution of the holder' } : {}), ...(line.human_remains === true || line.sensitive === 'human-remains' ? { remains: 'the mark of the harvest' } : {}) };
  if (!passes(c, id, path, w, { ...ruled(c, first.rec), ...marks }, { page: first.rec.page!, set: source, licence: String(licence.v) })) return;
  const got = await fileOf(c, id, path);
  if (!got) { if (!again(c, id, item)) report.count('not finished: the file or its record is away'); return; }
  if ('why' in got) { report.count('pictures too small or unreadable'); gate.hold(`\`${id}\``, `\`${path}\` ${got.why}`); return; }
  const { rec } = make(got.file) as { rec: Rec };
  englishTitle(rec);
  const words = [{ title: h.title ?? '', desc: h.description ?? '' }, ...h.keywords.map((k) => ({ title: k }))];
  if (!gate.add(rec, { lines: [[path, ...(beside ? [beside] : [])]], words })) { report.count('refused by the gate at the door'); return; }
  report.count('records given to the gate');
  if (!h.description) report.list('pictures without a description that can be used, the linked ones first', `${c.linked.has(id) ? '' : ' '}\`${id}\`: ${rec.label}`);
}
let ledgerOf: { by: string; made: Map<string, string[]> } | undefined;
/** What each line of a source gave in the runs before. */
function readLedgerOf(c: Ctx): Map<string, string[]> {
  if (ledgerOf?.by !== c.gate.by) ledgerOf = { by: c.gate.by, made: new Map(readLedger(LEDGER).filter((e) => e.line.by === c.gate.by).map((e) => [e.line.path, e.line.made])) };
  return ledgerOf.made;
}

// ── The step. ─────────────────────────────────────────────────────────────────────────────────────────────

/** Every line of the harvest that is not taken back. */
function* liveLines(run: ImportRun): Generator<readonly [string, ManifestLine]> { for (const part of run.harvest.parts) for (const [path, line] of part.read.lines) if (!run.harvest.isWithdrawn(path)) yield [path, line]; }
/** The items of a source, each with its record file where the harvest has a line for one. For Commons the small file is always asked for. */
function besides(run: ImportRun, source: Source, items: readonly Item[]): Item[] {
  if (source === COMMONS) return [...items];
  return items.map((i) => {
    // NASA names the picture after its size ("~orig") and the record after its folder.
    const beside = source === 'nasa' ? i.path.replace(/([^/]+)\/[^/]+$/, '$1/$1.json') : besideOf(i.path);
    return run.harvest.find(beside) ? { ...i, beside } : i;
  });
}
const pathsOf = (items: readonly Item[]): string[] => items.flatMap((i) => (i.beside ? [i.path, i.beside] : [i.path]));

/**
 * The step stops before it writes a byte when a small file of Commons has no line: the harvest is asked for the line, and the file is never read around the gate. A file that is not there yet,
 * or not whole, has a line: it is passed over and counted.
 */
function needsLines(run: ImportRun, items: readonly Item[]): void {
  const none = items.filter((i) => !run.harvest.find(i.beside!) && !run.harvest.isWithdrawn(i.beside!)).map((i) => i.beside!);
  if (none.length) throw new Error(`commons: ${none.length} sidecars of Wikimedia Commons have no manifest line, for example ${none[0]}. They were asked of the ground work on 26 December 2026: "manifest lines for the Commons sidecars". Run again when they are there, or take "wikimedia-commons" out of "sources" in ingest/commons.json.`);
}
/** Every source with lines needs its record in the museum. */
function needsSources(run: ImportRun, lines: ReadonlyMap<Source, Lines>): void {
  const missing = [...lines].filter(([s, l]) => l.items.length && !run.record(`source/${s}`)).map(([s]) => `source/${s}`);
  if (missing.length) throw new Error(`the museum lacks what the pictures need (schema/sources.json, then the step "base"): ${missing.join(', ')}`);
}
const statusText = (): string | undefined => (existsSync(STATUS) ? readFileSync(STATUS, 'utf8') : undefined);
const jsonLines = <T>(file: string): T[] => (existsSync(join(REPORTS, file)) ? [...readJsonl<T>(join(REPORTS, file))] : []);

export const importer: Importer = {
  v: V,
  inputs({ run, fileText }) {
    const text = fileText(SETTINGS_FILE);
    const lines = linesOf(liveLines(run), readSettings(text));
    return [text, `the harvest has started: ${harvestStarted(statusText(), country().slug)}`, ...[...lines].flatMap(([s, l]) => [`${s} ${JSON.stringify([...l.counts])}`, ...l.apart, ...besides(run, s, l.items).flatMap((i) => [
      // The further lines of a file say in which sets it stands, and whether they agree.
      ...i.lines.slice(1).map((x) => `${x.local_path} ${x.license_class}`),
      ...pathsOf([i]).map((p) => {
        const at = run.harvest.find(p);
        return at ? JSON.stringify({ ...at.line, timestamp_utc: undefined, finished: at.state === 'finished' }) : `${p} ${run.harvest.isWithdrawn(p) ? 'withdrawn' : 'none'}`;
      })])])];
  },
  async run(run, step) {
    const settings = readSettings(readFileSync(join(ROOT, SETTINGS_FILE), 'utf8'));
    const lines = linesOf(liveLines(run), settings);
    needsLines(run, lines.get(COMMONS)?.items ?? []);
    needsSources(run, lines);
    const had = new Set(readLedger(LEDGER).map((e) => e.line.by));
    const lists = readPrivateLists();
    const looks = new Map(mustRead(readReviews()).looks.map((l) => [l.id, l]));
    const linked = new Set(readLinks().flatMap((l) => l.img));
    // A hash that the tool of the looking copies wrote stays while the picture is the same.
    const saw = new Map(jsonLines<QueueRow>(QUEUE).flatMap((r) => (r.saw ? [[`${r.id} ${r.sha256}`, { saw: r.saw, text: textOf(r) }] as const] : [])));
    const released = new Map(jsonLines<Released>(RELEASED).map((r) => [r.id, r]));
    const once = new ReadOnce('commons-read', undefined, lines.get(COMMONS)?.items.length ? sidecarTexts(run.harvest.parts.map((p) => p.raw)) : []);
    const started = harvestStarted(statusText(), country().slug);
    const never = new Map<string, string>();
    if (lines.has(COMMONS)) for (const cls of LINK_CLASSES) for (const r of records(cls, '', ['"no-depiction"', '"prophet-depiction"', '"modern-dead"'])) {
      const flag = r.flags?.find((f) => ['modern-dead', 'prophet-depiction', 'no-depiction'].includes(f));
      if (flag && r.ext?.wikidata) never.set(r.ext.wikidata, flag);
    }
    const queue: QueueRow[] = [], held: HeldLine[] = [], results: StepResult[] = [], parts = new Map<string, string[]>();
    // A source that the settings turned off since the last import gives nothing any more: its records go.
    for (const source of SOURCES.filter((s) => lines.has(s) || had.has(`ingest/commons-${s}`))) {
      const of = lines.get(source) ?? { items: [], counts: new Map<string, number>(), apart: [] };
      const items = besides(run, source, of.items);
      const gate = new Gate(run, { by: `ingest/commons-${source}`, v: V, step: step.name, shard: `commons-${source}`, whole: true });
      const compared = gate.want(pathsOf(items));
      const report = new Report(of.counts);
      const c: Ctx = { run, gate, settings, source, report, same: new Set(compared.same), once, readers: { review: run.review, looks, by: gate.by }, queue, held, saw, released, waits: new Map(), linked, started, unknown: new Map(), secret: (q) => isListed(q, lists), never };
      for (const row of of.apart) { report.count('held: its lines state different licences'); gate.hold(row, 'not written: the lines of one file state different licences'); }
      const given = new Set<string>();
      const before = held.length;
      for (const [n, item] of items.entries()) {
        const away = [item.path, ...(item.beside ? [item.beside] : [])].find((p) => !gate.usable(p));
        if (away) report.count({ waiting: 'not finished: passed over, and looked at again in the next run', blocked: 'held back by the content-safety rule', withdrawn: 'its record file was taken back', none: 'no line', live: '' }[gate.stateOf(away).state]);
        else if (source === COMMONS) await commons(c, item); else await other(c, item, given);
        if ((n + 1) % 1000 === 0) console.error(`${step.name}: ${source}: ${n + 1} of ${items.length} files read`);
      }
      for (const [set, n] of [...c.waits].sort(([a], [b]) => (a < b ? -1 : 1))) gate.hold(`set \`${set}\``, `${n} pictures wait for the picture review of the museum (ingest/reports/${QUEUE})`);
      for (const g of PD_GROUPS) { const n = held.slice(before).filter((h) => h.group === g).length; if (n) gate.hold(`public domain, group \`${g}\``, `${n} files name no reason that the engine accepts (ingest/reports/${HELD})`); }
      for (const g of PHOTOGRAPH_GROUPS) { const n = held.slice(before).filter((h) => h.group === g).length; if (n) gate.hold(`the licence, group \`${g}\``, `${n} files: ${PHOTOGRAPH_GROUP_NAMES[g]} (ingest/reports/${HELD})`); }
      if (source === COMMONS && once.given) report.count('texts of sidecars that the raw folder gives in one file', once.given);
      if (c.unknown.size) for (const [name, n] of [...c.unknown].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))) report.list('names of templates that are on no list, on files that say "Public domain"', `${name}: ${n}`);
      // A plan writes no report: the screen gets the counts.
      if (run.plan) for (const row of report.rows()) gate.hold(`count, ${source}`, row);
      results.push(gate.finish());
      if (report.counts.size || report.lists.size) for (const [name, rows] of report.sections(source)) parts.set(name, rows);
    }
    const byId = <T extends { id: string }>(rows: T[]): T[] => rows.sort((a, b) => (a.id < b.id ? -1 : 1));
    run.reportLines(QUEUE, byId(queue));
    run.reportLines(HELD, byId(held));
    run.reportLines(RELEASED, byId([...released.values()]));
    run.report('commons.md', 'The pictures of Wikimedia Commons and of other holders', 'Written by `museum ingest` (contracts/commons.md, section 12). Each list shows at most 50 rows, and the number of all.', parts);
    return results;
  },
};
