// The date of printing, never the date of the work that the book contains.
import { dateFromHijriYear } from './chronology.ts';
import { parseYear } from './library.ts';
import type { DateV, Fact } from './types.ts';

export type Imprint = { start?: DateV; end?: DateV; fact?: Fact; review?: boolean };

export function imprint(statement: string | undefined, yearNow: number): Imprint {
  const text = statement?.trim();
  if (!text) return {};
  const unread = (review = true): Imprint => ({ fact: { k: 'date in the catalogue', v: text }, review });
  if (/^\d{2,3}u{1,2}\.?$/i.test(text)) return unread(false);
  const hijri = /^(\d{1,4})\s+(?:A\.)?H\.?$/i.exec(text);
  if (hijri) {
    const h = Number(hijri[1]);
    const start = h < 1450 ? dateFromHijriYear(h) : undefined;
    return start && start.y <= yearNow ? { start } : unread();
  }
  const supplied = /\[(\d{4}(?:\s*[-–]\s*\d{4})?\??)\s*(?:M\.?)?\]|=\s*(\d{4}(?:\s*[-–]\s*\d{4})?\??)\s*(?:M\.?|\[M\.\])?\.?$/i.exec(text);
  const date = (supplied?.[1] ?? supplied?.[2] ?? text).trim();
  const span = /^(\d{4})\s*[-–]\s*(\d{4})\.?$/.exec(date);
  if (span) {
    const a = Number(span[1]), b = Number(span[2]);
    if (a < 1450 || b < a || b > yearNow) return unread();
    return { start: { y: a, p: 'year', ...(supplied ? { note: text } : {}) }, end: { y: b, p: 'year' } };
  }
  const circa = /^(?:ca\.\s*(\d{4})|(\d{4})\?)\.?$/i.exec(date);
  const y = parseYear(circa?.[1] ?? circa?.[2] ?? date);
  if (y === undefined || y > yearNow) return unread();
  return { start: { y, p: circa ? 'circa' : 'year', ...(supplied && text !== '[' + date + ']' ? { note: text } : {}) } };
}
