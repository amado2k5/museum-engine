// The dates of islam.museum (contracts/im.md, section 3.1). It writes them in EDTF, a way of writing uncertain dates, with the Hijri year, the
// calendar, the precision and the state of the evidence beside it. A page of ours has one year, a precision and a short note. So everything that
// makes a date less sure goes into that note in plain words, and the whole note of islam.museum goes into `x.im.dates`: a doubt is never lost on the way.
// The functions are pure.
import type { DateV } from './types.ts';

/** What stands in `x.im.dates` for one date. */
export type KeptNote = { /** The date in words, where no year of the common era is known: "AH 604". */ words?: string; /** The note of islam.museum, whole. */ note?: string; lang?: string };
export type ReadDate = { v?: DateV; kept?: KeptNote; /** The text that no rule reads. */ fault?: string; /** The sources that the date names. */ sources: string[] };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const HIJRI = ['Muharram', 'Safar', 'Rabi I', 'Rabi II', 'Jumada I', 'Jumada II', 'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhu al-Qada', 'Dhu al-Hijja'];
const STATUS: Record<string, string> = { tradition: 'by tradition', debated: 'debated', legend: 'by legend', scriptural: 'by scripture' };

type Piece = { y: number; m?: number; d?: number; circa: boolean; unsure: boolean; wide?: 'decade' | 'century' };
/** One date of EDTF: "1207-09-30~", "-0384", "809", "127X", "12XX". Nothing for another form, for a month or a day that is none, and for a year 0. */
function piece(text: string): Piece | undefined {
  const m = /^~?(-?)(\d{3,4}|\d{1,3}X|\d{1,2}XX)(?:-(\d\d)(?:-(\d\d))?)?[~?%]*$/i.exec(text);
  if (!m) return undefined;
  const marks = { circa: /[~%]/.test(text), unsure: /[?%]/.test(text) };
  const [sign, raw] = [m[1] ? -1 : 1, m[2]!.toUpperCase()];
  if (raw.includes('X')) {
    if (m[3]) return undefined;
    // A century is told by a year inside it: 1201 lies in the 13th, and 1200 is the last year of the 12th.
    const wide = raw.endsWith('XX') ? 'century' as const : 'decade' as const;
    const n = Number(raw.replace(/X/g, '0')) + (wide === 'century' ? 1 : 0);
    return n ? { y: sign * n, ...marks, wide } : undefined;
  }
  const [y, mo, d] = [sign * Number(raw), m[3] ? Number(m[3]) : undefined, m[4] ? Number(m[4]) : undefined];
  // The year before the common era as it stands: islam.museum has no year 0 (-0384 is 384 BCE).
  if (!y || (mo !== undefined && (mo < 1 || mo > 12)) || (d !== undefined && (d < 1 || d > 31))) return undefined;
  return { y, ...(mo ? { m: mo } : {}), ...(d ? { d } : {}), ...marks };
}
const yearWords = (y: number): string => (y < 0 ? `${-y} BCE` : String(y));
const words = (p: Piece): string => `${p.circa || p.unsure ? 'about ' : ''}${p.d ? `${p.d} ` : ''}${p.m ? `${MONTHS[p.m - 1]} ` : ''}${yearWords(p.y)}${p.wide === 'decade' ? 's' : ''}`;

/** "0604" is "AH 604", "0600-03-23~" is "about AH 600, 23 Rabi I". `year`: the year alone. */
export function hijriWords(text: unknown, year = false): string | undefined {
  const s = String(text ?? '').trim();
  const m = /^~?(-?)0*(\d{1,4})(?:-(\d\d)(?:-(\d\d))?)?[~?%]*$/.exec(s);
  if (!m || !Number(m[2])) return undefined;
  const month = m[3] && !year ? HIJRI[Number(m[3]) - 1] : undefined;
  return `${/[~%]/.test(s) ? 'about ' : ''}${m[1] ? 'BH' : 'AH'} ${m[2]}${month ? `, ${m[4] ? `${Number(m[4])} ` : ''}${month}` : ''}${/[?%]/.test(s) ? ', uncertain' : ''}`;
}
/** The year of the common era in which a Hijri year begins, near enough to say whether somebody can be alive. */
export const nearYear = (hijri: unknown): number | undefined => { const m = /^~?(-?)(\d{1,4})/.exec(String(hijri ?? '').trim()); return m ? Math.round(622 + (m[1] ? -1 : 1) * Number(m[2]) * 0.970229) : undefined; };

/** The note as text: without the citations and the marks of direction. */
export const plainNote = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s*\{cite:[^}]*\}/g, '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim() : '');
export const languageOf = (t: string): string => ((t.match(/\p{Script=Arabic}/gu)?.length ?? 0) > (t.match(/\p{Script=Latin}/gu)?.length ?? 0) ? 'ar' : 'en');

const isDate = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Match the birth and death check in islam.museum's scripts/build-graph.ts. A year repeated in
 * the person's own summary counts, including a Hijri year within one year of the conversion. */
export function unverifiedLifeDate(date: unknown, summary: unknown): boolean {
  if (!isDate(date) || !String(date.note ?? '').includes('Date-enrichment pass')) return false;
  if (Array.isArray(date.sources) && date.sources.length) return false;
  const year = /^0*(\d+)/.exec(String(date.edtf ?? ''));
  if (!year || !isDate(summary)) return true;
  const ce = Number(year[1]);
  const ah = Math.round((ce - 622) * 1.0307);
  for (const text of Object.values(summary)) {
    const digits = String(text).replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) - (c <= '٩' ? 0x660 : 0x6f0)));
    for (const value of digits.match(/\d{2,4}/g) ?? []) {
      const n = Number(value);
      if (n === ce || (ah > 0 && Math.abs(ah - n) <= 1)) return false;
    }
  }
  return true;
}
/** True when a field says anything of a date, also when it gives no year. */
export const saysDate = (v: unknown): boolean => isDate(v) && ['edtf', 'hijri', 'note'].some((k) => String(v[k] ?? '').trim() !== '');

/** Reads one date. `bare`: of a person who may be living, the year and its doubt alone, without month, day and the note of islam.museum. */
export function readDate(raw: unknown, { bare = false }: { bare?: boolean } = {}): ReadDate | undefined {
  if (!saysDate(raw)) return undefined;
  const d = raw as Record<string, unknown>;
  const edtf = String(d.edtf ?? '').trim();
  const sources = (Array.isArray(d.sources) ? d.sources : []).filter((s): s is string => typeof s === 'string');
  const said = bare ? '' : plainNote(d.note);
  const calendar = d.calendar === 'julian' || d.calendar === 'gregorian' ? d.calendar : undefined;
  const says: string[] = [];
  let v: DateV | undefined, fault: string | undefined;
  if (edtf) {
    const [a, b, more] = edtf.split('/');
    const [from, to] = [piece(a!), b === undefined ? undefined : piece(b)];
    if (more !== undefined) fault = edtf;
    else if (b === undefined && from) v = one(from, String(d.precision ?? ''), says);
    else if (from && (b === '..' || b === '')) { v = one(from, '', says); says.unshift('or later'); }
    else if (to && (a === '..' || a === '')) { v = one(to, '', says); says.unshift('or earlier'); }
    else if (from && to && words(from) === words(to)) v = one(from, String(d.precision ?? ''), says);
    else if (from && to && !from.wide && !to.wide && order(from) <= order(to)) { v = { y: from.y, p: 'circa' }; const [x, z] = [from, to].map((p) => words(bare ? { ...p, m: undefined, d: undefined } : p)); says.push(`between ${x} and ${z}${from.y < 0 && to.y > 0 ? ' CE' : ''}`); }
    else fault = edtf;
    if (v && bare) { delete v.m; delete v.d; if (v.p === 'day' || v.p === 'month') v.p = 'year'; }
  }
  const ah = hijriWords(d.hijri, bare);
  if (ah) says.push(ah); else if (String(d.hijri ?? '').trim() && !fault) fault = `hijri ${String(d.hijri)}`;
  if (d.derived === true) says.push('a converted date');
  const status = STATUS[String(d.status ?? '')];
  if (status) says.push(status);
  if (v) { if (calendar) v.cal = calendar; if (says.length) v.note = says.join('; '); }
  const kept: KeptNote = { ...(!v && ah ? { words: says.join('; ') } : {}), ...(said ? { note: said, lang: languageOf(said) } : {}) };
  return { ...(v ? { v } : {}), ...(Object.keys(kept).length ? { kept } : {}), ...(fault ? { fault } : {}), sources };
}
const order = (p: Piece): number => p.y * 400 + (p.m ?? 0) * 31 + (p.d ?? 0);
/** A single date. A precision that is wider than the text wins: the day is written there, and nobody knows it. */
function one(p: Piece, precision: string, says: string[]): DateV {
  if (p.unsure) says.push('uncertain');
  if (p.wide) return { y: p.y, p: p.wide };
  if (precision === 'decade' || precision === 'century') { says.push(`known to the ${precision}`); return { y: p.y, p: 'circa' }; }
  const m = precision === 'year' ? undefined : p.m, d = precision === 'month' ? undefined : m && p.d;
  return { y: p.y, ...(m ? { m } : {}), ...(d ? { d } : {}), p: p.circa || p.unsure ? 'circa' : d ? 'day' : m ? 'month' : 'year' };
}
