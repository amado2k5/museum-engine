// The dates of the editions of inscriptions (contracts/inscriptions.md, section 3.4). A date is taken only when its statement is wholly
// understood. Two dates, a year 0, a first year after the last: no date, and the words of the edition stay as a fact. Pure.
import { dateFromSakaYear } from './chronology.ts';
import { ordinalSpan } from './object-date.ts';
import type { DateV } from './types.ts';

export type Dated = { start?: DateV; end?: DateV; /** The words of a date that gave none. */ words?: string; why?: string; /** A year of another calendar, as the edition gives it. */ stone?: string };

const same = (d: DateV): Dated => ({ start: d, end: { ...d } });
/** Whether two years are the first and the last of one century. */
export function isCentury(a: number, b: number): boolean {
  const n = a > 0 ? Math.ceil(a / 100) : Math.floor(-a / 100);
  const [x, y] = ordinalSpan(a > 0 ? n : Math.max(1, n), 'century', a > 0 ? 'ce' : 'bce');
  return a === x && b === y;
}
/** Two years between which the text was written. */
export function spanOf(a: number, b: number, note?: string): Dated {
  if (!Number.isInteger(a) || !Number.isInteger(b) || !a || !b) return { why: 'a year 0, or none' };
  if (a > b) return { why: 'its first year comes after its last' };
  const p = isCentury(a, b) ? 'century' as const : 'circa' as const;
  return { start: { y: a, p, ...(note ? { note } : {}) }, end: { y: b, p, ...(note ? { note } : {}) } };
}
export const yearOf = (y: number): Dated => same({ y, p: 'year' });

/** EDH: only a first year means the year of the text; two are a span. */
export function edhDate(first: string, last: string): Dated {
  if (!first.trim() && !last.trim()) return {};
  const a = Number(first), b = Number(last);
  if (!first.trim()) return { words: `to ${last}`, why: 'a last year without a first one' };
  if (!last.trim()) return Number.isInteger(a) && a ? yearOf(a) : { words: first, why: 'no year' };
  const d = spanOf(a, b);
  return d.why ? { ...d, words: `${first} to ${last}` } : d;
}
/** The table of Palmyra: a year 0 is a filler and says nothing. */
export function palmyraDate(min: string, max: string): Dated {
  const [a, b] = [Number(min), Number(max)];
  if (!min.trim() || !max.trim() || a === 0 || b === 0) return { why: 'no date in the source' };
  if (a === b && Number.isInteger(a)) return yearOf(a);
  const d = spanOf(a, b);
  return d.why ? { ...d, words: `${min} to ${max}` } : d;
}
export type TeiDate = { from?: string; to?: string; exact?: string; words: string };
/** IAph: the numbers of the one date, with its words as the note. Two dates belong to two texts of one stone, and no number says which. */
export function iaphDate(dates: readonly TeiDate[]): Dated {
  const words = dates.map((d) => d.words).filter((w) => /[\p{L}\p{N}]/u.test(w) && !/^(?:unknown|undated|none)\W*$/i.test(w)).join('; ');
  const none = (why: string): Dated => ({ why, ...(words ? { words } : {}) });
  if (!dates.length) return {};
  if (dates.length > 1) return none('it has two dates');
  const d = dates[0]!;
  const n = (s?: string): number => (s && /^-?\d{1,4}$/.test(s.trim()) ? Number(s) : NaN);
  const [a, b] = [n(d.from), n(d.to)];
  if (Number.isNaN(a) || Number.isNaN(b)) return words ? none('it has words and no numbers') : {};
  if (a === b && a && d.exact === 'both') return same({ y: a, p: 'year', ...(words ? { note: words } : {}) });
  const span = spanOf(a, b, words || undefined);
  return span.why ? none(span.why) : span;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const isDay = (m: number, d: number): boolean => m >= 1 && m <= 12 && d >= 1 && d <= (m === 2 ? 29 : [4, 6, 9, 11].includes(m) ? 30 : 31);
const SAKA = '(?:Śaka|Ś)(?![\\p{L}])';

/**
 * The date in a title of DHARMA, which has it nowhere else. A day of the common era wins, then its year, its century, and at last a Śaka year alone. The words of the
 * title are the note, so "early", "~" and "?" stay beside the date.
 */
export function dharmaDate(title: string): Dated {
  const t = title.normalize('NFC');
  const all = (re: string): RegExpExecArray[] => [...t.matchAll(new RegExp(re, 'giu'))];
  const saka = all(`((?:in or )?(?:before|after) |between |ca\\. |~)?\\[?(\\d{3,4})\\]?(?:( and | or |[-–/])\\[?(\\d{3,4})\\]?)? ${SAKA}`);
  const stone = saka.map((m) => m[0]).join('; ').replace(/ Ś(?!\p{L})/gu, ' Śaka').replace(/[[\]]/g, '') || undefined;
  const more = stone ? { stone } : {};
  const days = [...all('(?<![\\d-])(\\d{3,4})-(\\d{1,2})-(\\d{1,2})(?![\\d-])').map((m) => [m[0], m[1], m[2], m[3]]), ...all(`(?<!\\d)(\\d{1,2}) (${MONTHS.join('|')}) (\\d{3,4})(?!\\d)`).map((m) => [m[0], m[3], String(MONTHS.indexOf(m[2]!.toLowerCase()) + 1), m[1]])];
  const years = all('(ca\\. |c\\. |~)?(?<![\\d-])(\\d{3,4})(?:[-–/](\\d{3,4}))? CE(\\?)?(?!\\p{L})');
  const centuries = all('((?:ca\\. |early |mid[- ]|late )*)(\\d{1,2})(?:st|nd|rd|th)?(?:(?: or |[-–/])(\\d{1,2})(?:st|nd|rd|th))?(?: c\\.| century)(?: CE)?(\\?)?(?!\\p{L})');
  const refuse = (why: string): Dated => ({ why, words: [...days.map((d) => d[0]!), ...years.map((m) => m[0]), ...centuries.map((m) => m[0]), ...saka.map((m) => m[0])].join('; '), ...more });
  if (days.length > 1 || (!days.length && (years.length > 1 || (!years.length && (centuries.length > 1 || (!centuries.length && saka.length > 1)))))) return refuse('it has two dates');
  if (days.length) {
    const [, y, m, d] = days[0]!.map(Number) as [number, number, number, number];
    const year = saka.length === 1 && !saka[0]![1] && !saka[0]![4] ? dateFromSakaYear(Number(saka[0]![2]))?.y : undefined;
    if (year !== undefined && y !== year && y !== year + 1) return refuse('its Śaka year and its day do not agree');
    return isDay(m, d) && y ? { ...same({ y, m, d, p: 'day', ...(stone ? { note: stone } : {}) }), ...more } : refuse('its day is none of the calendar');
  }
  // The words of the note: those of the common era with the Śaka year beside them, when more is said than the number.
  const note = (m: RegExpExecArray, plain: boolean): string | undefined => [...(stone ? [stone] : []), ...(plain ? [] : [m[0].trim()])].join(', ') || undefined;
  if (years.length) {
    const m = years[0]!, [a, b] = [Number(m[2]), Number(m[3] ?? m[2])], plain = !m[1] && !m[3] && !m[4], n = note(m, plain);
    if (a > b || !a) return refuse('its years cannot be read');
    return { ...(plain ? same({ y: a, p: 'year', ...(n ? { note: n } : {}) }) : { start: { y: a, p: 'circa' as const, note: n! }, end: { y: b, p: 'circa' as const, note: n! } }), ...more };
  }
  if (centuries.length) {
    const m = centuries[0]!, [a, b] = [Number(m[2]), Number(m[3] ?? m[2])], n = note(m, !m[1] && !m[3] && !m[4]);
    if (a > b || !a || b > 20) return refuse('its centuries cannot be read');
    const p = 'century' as const, more2 = n ? { note: n } : {};
    return { start: { y: ordinalSpan(a, 'century', 'ce')[0], p, ...more2 }, end: { y: ordinalSpan(b, 'century', 'ce')[1], p, ...more2 }, ...more };
  }
  if (!saka.length) return /\d{3,4}\s*(?:CE|AD|BCE)\b/.test(t) ? refuse('its date cannot be read') : {};
  const m = saka[0]!, how = (m[1] ?? '').trim().toLowerCase(), link = m[3]?.trim();
  if (/before|after/.test(how)) return refuse('it gives one end of a span');
  if (link && !(link === 'and' ? how === 'between' : true)) return refuse('it has two dates');
  const [a, b] = [dateFromSakaYear(Number(m[2])), dateFromSakaYear(Number(m[4] ?? m[2]))];
  if (!a || !b || a.y > b.y) return refuse('its Śaka year cannot be read');
  // "ca." and "~" are the doubt of the edition, and stay before the year in the note.
  const doubt = (d: DateV): DateV => (/^(?:ca\.|~)$/.test(how) ? { ...d, note: `${how === '~' ? '~' : 'ca. '}${d.note}` } : d);
  return { start: doubt(a), end: doubt(b), ...more };
}
