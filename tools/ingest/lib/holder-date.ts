// The date of a holder's object, from its words and its two numbers (contracts/objects.md, section 6). The function is that of the contract, word for word.
import { dateFromHijriYear } from './chronology.ts';
import { readSpan, type Span } from './object-date.ts';

export type HolderDate = { span: Span; how: 'text' | 'hijri' | 'numbers' | 'wider' | 'none' | 'unread' | 'too-wide' | 'refused' };
const nth = (n: number): string => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const WIDTH: Record<string, number> = { day: 1, month: 1, year: 1, circa: 10, decade: 10, century: 100, millennium: 1000 };

/** The date of a holder: its words first, its two numbers second. `hundreds`: "1100s" is the 12th century (Cleveland). */
export function holderDate(given: string | undefined, b?: unknown, e?: unknown, hundreds = false): HolderDate {
  const words = (given ?? '').trim();
  const text = hundreds ? words.replace(/\b(\d{1,2})00s\b(?!\s*B)/g, (_, n: string) => `${nth(Number(n) + 1)} century`) : words;
  const begin = Number(b) || undefined, end = Number(e) || undefined;
  const ah = /^A\.?H\.?\s*(\d{1,4})$/i.exec(text);
  if (ah && !begin && !end) {
    const d = dateFromHijriYear(Number(ah[1]));
    return d ? { span: { start: d, end: d }, how: 'hijri' } : { span: {}, how: 'unread' };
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
  const { start, end: last } = whole.span;
  // The words name two times and the reader took one of them: the numbers of the holder reach further.
  if (begin !== undefined && end !== undefined && start && last && !/\bA\.?\s?H\b/i.test(text) && /\b(?:and|or|to)\b|[;,/&]/.test(text)) {
    const w = (WIDTH[last.p ?? 'year'] ?? 1) / 2;
    if ((end - last.y >= w || start.y - begin >= w) && begin <= last.y && end >= start.y) return { span: { start: { y: begin, p: 'circa', note }, end: { y: end, p: 'circa', note } }, how: 'wider' };
  }
  return whole.refused ? { span: {}, how: 'refused' } : { span: whole.span, how: 'text' };
}
