// The date of a holder's object, from its words and its two numbers (contracts/objects.md, section 6). The words lead, and the holder's own
// numbers are the fence: a year that the words seem to give and the numbers do not is a slip of the reading, and never passes.
import { dateFromHijriYear } from './chronology.ts';
import { readSpan, type Span } from './object-date.ts';

export type HolderDate = { span: Span; how: 'text' | 'hijri' | 'numbers' | 'wider' | 'none' | 'unread' | 'too-wide' | 'refused' | 'against the numbers' | 'several' };
const nth = (n: number): string => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const WIDTH: Record<string, number> = { day: 1, month: 1, year: 1, circa: 10, decade: 10, century: 100, millennium: 1000 };
const BROAD = new Set(['decade', 'century', 'millennium']);
/** 1201 to 1300 and 1200 to 1299 are one century: a holder's number may lie one year beside the reading. */
const BESIDE = 1;
const BEFORE_OUR_ERA = /b\.?\s?c\.?\s?e?\b|v\.\s?chr|(?:^|\s)-\d/i;
/** A sign that joins two times: "13th century-early 15th century". */
const JOINED = /\p{Pd}/u;

/** The year of the Hijra that a text gives and nothing else: "AH 648", "204 AH". */
function hijri(text: string): Span | undefined {
  const m = /^(?:A\.?H\.?\s*(\d{1,4})|(\d{1,4})\s*A\.?H\.?)$/i.exec(text);
  const d = m ? dateFromHijriYear(Number(m[1] ?? m[2])) : undefined;
  return d ? { start: d, end: d } : undefined;
}

const DOUBT = /\?|(?<!\p{L})(?:possibly|probably|perhaps|likely|uncertain|vermutlich|wahrscheinlich|mogelijk|waarschijnlijk)(?!\p{L})/iu;

/** The date of a holder: its words first, its two numbers second. A doubt of the holder ("2nd century?") stands beside the years as a note. */
export function holderDate(given: string | undefined, b?: unknown, e?: unknown): HolderDate {
  const d = readDate(given, b, e);
  if (d.how !== 'text' || !given || !DOUBT.test(given)) return d;
  const note = `in doubt at the holder: "${given.trim()}"`;
  const marked = (at: Span['start']): Span['start'] => at && (at.note ? at : { ...at, note });
  return { ...d, span: { ...(d.span.start ? { start: marked(d.span.start) } : {}), ...(d.span.end ? { end: marked(d.span.end) } : {}) } };
}

function readDate(given: string | undefined, b?: unknown, e?: unknown): HolderDate {
  const words = (given ?? '').trim();
  // "1800s" is the century for most writers and the ten years for some. The 19th century is true of both.
  const text = words.replace(/\b(\d{1,2})00s\b(?!\s*B)/g, (_, n: string) => `${nth(Number(n) + 1)} century`);
  const begin = Number(b) || undefined, end = Number(e) || undefined;
  if (begin === undefined && end === undefined && /^(?:A\.?H\b|\d{1,4}\s*A\.?H\b)/i.test(text)) {
    const span = hijri(text);
    if (span) return { span, how: 'hijri' };
  }
  const note = words ? `the holder's own years for "${words}"` : "the holder's own years";
  const read = readSpan(text || undefined).span;
  if (!read.start && !read.end) {
    if (begin === undefined || end === undefined) return { span: {}, how: words ? 'unread' : 'none' };
    if (!words && end - begin > 500) return { span: {}, how: 'too-wide' };
    const n = readSpan(undefined, begin, end);
    if (n.refused || !n.span.start || !n.span.end) return { span: {}, how: 'refused' };
    return { span: { start: { ...n.span.start, p: 'circa', note }, end: { ...n.span.end, p: 'circa', note } }, how: 'numbers' };
  }
  const whole = readSpan(text, begin, end);
  if (whole.refused) return { span: {}, how: 'refused' };
  const { start, end: last } = whole.span;
  if (begin === undefined || end === undefined || begin > end) {
    // "1925-04" is no span that runs back into the time before our era: without the word for that era such a year is a guess.
    if (!BEFORE_OUR_ERA.test(text) && [start?.y, last?.y].some((y) => y !== undefined && y < 0)) return { span: {}, how: 'unread' };
    return { span: whole.span, how: 'text' };
  }

  const numbers = (): HolderDate => {
    const n = readSpan(undefined, begin, end);
    if (n.refused || !n.span.start || !n.span.end) return { span: {}, how: 'refused' };
    // The holder's words hold one year, and so do its numbers: that year, and no "about".
    if (begin === end && new RegExp(`(?<!\\d)${begin}(?!\\d)`).test(words) && !/\b(?:c|ca|circa|about|around|before|after)\b|\?/i.test(words)) return { span: { start: { y: begin, p: 'year' }, end: { y: end, p: 'year' } }, how: 'numbers' };
    return { span: { start: { y: begin, p: 'circa', note }, end: { y: end, p: 'circa', note } }, how: 'wider' };
  };
  // Only one side was read ("before 1893"): it must be the side of the holder's own number.
  if (!start || !last) {
    const beside = start ? Math.abs(start.y - begin) : Math.abs(last!.y - end);
    const p = (start ?? last)!.p ?? 'year';
    if (beside <= (BROAD.has(p) ? WIDTH[p]! : BESIDE)) return { span: whole.span, how: 'text' };
    return start && (start.y > end || start.y < begin) || last && (last.y < begin || last.y > end) ? { span: {}, how: 'against the numbers' } : numbers();
  }
  if (last.y < begin - BESIDE || start.y > end + BESIDE) return { span: {}, how: 'against the numbers' };
  const within = start.y >= begin - BESIDE && last.y <= end + BESIDE;
  // A century says less than two years do, and no wrong year: it stands when it holds both numbers.
  const around = BROAD.has(start.p ?? 'year') && BROAD.has(last.p ?? 'year') && start.y <= begin + BESIDE && last.y >= end - BESIDE;
  if (!within && !around) return numbers();
  // The words name two times and the reader took one of them: the numbers of the holder reach further.
  const several = /\b(?:and|or|to)\b|[;,/&]/.test(text) || (JOINED.test(text) && (start.y === last.y || last.y - start.y < (WIDTH[last.p ?? 'year'] ?? 1)));
  if (several && !/\bA\.?\s?H\b/i.test(text)) {
    const w = (WIDTH[last.p ?? 'year'] ?? 1) / 2;
    if (end - last.y >= w || start.y - begin >= w) return numbers();
  }
  return { span: whole.span, how: 'text' };
}

/**
 * The date of a thing for which the holder gives several texts and no numbers (Smithsonian). They must agree: each is read, and one of them
 * holds all the others; a year of the Hijra must be that of the years beside it. Else the thing has no date, and the words stay.
 */
export function holderDates(texts: readonly string[]): HolderDate {
  const none: HolderDate = { span: {}, how: 'several' };
  const read = texts.map((t) => ({ t: t.trim(), d: holderDate(t) }));
  const closed = read.filter((r) => r.d.span.start && r.d.span.end && r.d.how !== 'hijri');
  const holds = (a: Span, y1: number, y2: number, by = 0): boolean => a.start!.y - by <= y1 && y2 <= a.end!.y + by;
  const widest = closed.find((r) => closed.every((o) => holds(r.d.span, o.d.span.start!.y, o.d.span.end!.y)));
  if (!widest) return none;
  for (const r of read) {
    if (closed.includes(r)) continue;
    const ah = hijri(r.t);
    const bare = /^\d{1,4}$/.test(r.t) ? Number(r.t) : undefined;
    if (ah ? !holds(widest.d.span, ah.start!.y, ah.end!.y, BESIDE) : bare === undefined || !holds(widest.d.span, bare, bare)) return none;
  }
  return widest.d;
}
