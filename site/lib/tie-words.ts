// What a source says about a tie, for the row of the other record: its doubt, its note, and the years where they are rough or
// have a note of their own. A tie with nothing of the kind gives no word.
import type { DateV } from '../../tools/ingest/lib/types.ts';
import { bounded, date, isBound, span } from './dates.ts';
import { t } from './strings.ts';
import { stripCites } from './prose.ts';

/**
 * Notes that are not for a visitor: a mark of work that is left to do, a remark to an editor or to the second reader, the path of a
 * file, an address of the web, of mail or of a telephone. The rule reads the note itself, so no list of records is kept.
 */
const NOT_FOR_VISITORS = [
  /\b(?:TODO|FIXME|TBC|TBD|XXX)\b/, /<!--|verify-at-launch/i,
  /\b(?:to be|must be|needs to be|not yet) (?:checked|verified|confirmed|reviewed|decided)\b/i, /\b(?:second reader|editor['’]s note|note to (?:the )?editors?|the importer|the harvest)\b/i,
  /[\w-]+\/[\w./-]*\.(?:jsonl?|md|ts|mjs|js|csv|txt|html?)\b/i, /\bhttps?:\/\/|\bwww\./i, /[\w.+-]+@[\w-]+\.\w+/, /\+\d[\d\s().-]{7,}\d/,
];
/** The note as a visitor may read it, or '' when there is none or the note is not for a visitor. */
export function visitorNote(note: unknown): string {
  if (typeof note !== 'string' || NOT_FOR_VISITORS.some((re) => re.test(note))) return '';
  return stripCites(note).trim();
}

const EXACT = new Set(['day', 'month', 'year']);
const dateOf = (v: unknown): DateV | undefined =>
  typeof v === 'number' ? { y: v } as DateV : v !== null && typeof v === 'object' && typeof (v as DateV).y === 'number' ? v as DateV : undefined;

/** The years of a tie. `span` has no words for a bound that has another date beside it. */
function yearsOf(from?: DateV, to?: DateV): string {
  if (from && to && (isBound(from) || isBound(to))) return t('date.range.wide', bounded(date(from), from.note), bounded(date(to), to.note));
  return span(from, to);
}

/** "in the source: probable", "820–856 CE: about; the years are disputed", "The town was held after 1308.", or ''. Plain text: the template escapes it. */
export function tieWords(q: Record<string, unknown> | undefined): string {
  if (!q) return '';
  const [from, to] = [dateOf(q.from), dateOf(q.to)];
  const own = (d: DateV | undefined, other: DateV | undefined): string => {
    const note = d && !isBound(d) ? visitorNote(d.note) : '';
    return note && other ? `${date(d!)} (${note})` : note;
  };
  const notes = [...new Set([visitorNote(q.note), own(from, to), own(to, from)].filter(Boolean))];
  const rough = [from, to].some((d) => d && ((d.p && !EXACT.has(d.p)) || isBound(d)));
  // The years stand in front of a note that speaks of them: "about" alone says nothing.
  const years = notes.length || rough ? yearsOf(from, to) : '';
  const said = [years, notes.join('; ')].filter(Boolean).join(': ');
  return [typeof q.cert === 'string' && q.cert ? t('rec.cert', q.cert) : '', said].filter(Boolean).join('; ');
}

/** The words for several statements of one tie: where one has no doubt it counts, and the doubted ones fall away. */
export function tiesWords(all: readonly (Record<string, unknown> | undefined)[]): string {
  const sure = all.filter((q) => typeof q?.cert !== 'string');
  return [...new Set((sure.length ? sure : all.slice(0, 1)).map(tieWords).filter(Boolean))].join('; ');
}
