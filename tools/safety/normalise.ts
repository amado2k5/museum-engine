// One form for every way of writing a name, for the hard block (blocked.ts). Pure functions.
//
// A name can stand in a title, an id (`a-b`), an address (`A_B`, `%D8%A7…`), with vowel marks, or over two lines. Before a
// pattern is tried, a text is brought to one form:
//   - percent-encoding is decoded (twice encoded too), and Unicode is taken apart (NFKD, which holds all of NFKC's foldings);
//   - marks are dropped: the accents of Latin letters, the vowel marks and the tatweel of Arabic script;
//   - Turkish İ, I, ı and i are one letter; the forms of alef, of yeh, of kaf, and of heh and teh marbuta are one letter each;
//   - hyphens, underscores, slashes, dots between letters, zero-width characters, apostrophes, Markdown signs and all white
//     space, line breaks included, are one space. An empty line is not: it ends the paragraph, and no name runs over it.
// Every character of the result knows where in the source it came from, so a hit can be reported with its line.

export interface Normal {
  /** The text with its capitals, for the few names that are a common word in small letters. */
  cased: string;
  /** The same text in small letters; both have the same length. */
  text: string;
  /** at[i] is the place in the source of the character i. */
  at: number[];
}

const PERCENT = /(?:%(?:25)*[0-9A-Fa-f]{2})+/y;
const PERCENT_UNIT = /%(?:25)*([0-9A-Fa-f]{2})/g;
/** Characters without a width, and the marks of direction. */
const ZERO_WIDTH = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/;
const APOSTROPHE = /['\u2018\u2019\u201a\u201b\u02b9-\u02bf\u02c8\u02cb\u0060\u00b4\u2032]/;
const SEPARATOR = /[\s\p{Z}\p{Pd}\p{Cc}_/\\|+*~#>\u00b7\u2022\u2044\u06d4]/u;
const HYPHEN_AT_LINE_END = /[-\u2010\u2011\u00ad][ \t]*\r?\n[ \t]*/y;
const LETTER = /\p{L}/u;
const MARK = /\p{M}/u;

const FOLD: Record<string, string> = { 'ı': 'i', 'ø': 'o', 'Ø': 'O', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D' };
for (const [to, from] of [['ا', 'ٱٲٳٵ'], ['ي', 'ىیېےۍێ'], ['ه', 'ةہھۃەۂ'], ['ك', 'کڪ'], ['ن', 'ں']] as const) for (const c of from) FOLD[c] = to;

/** The letters that one character of the source stands for: taken apart, without marks, folded. */
function lettersOf(ch: string): string {
  let out = '';
  for (const c of ch.normalize('NFKD')) if (!MARK.test(c) && c !== '\u0640') out += FOLD[c] ?? c;
  return out;
}

/**
 * The normal form of a text. `join` says what becomes of a zero-width character, of an apostrophe and of a hyphen at the
 * end of a line: a space, or nothing. Both readings are right somewhere ("Qa'ida", "l'État"), so the block tries both.
 */
export function normalise(source: string, { join = false }: { join?: boolean } = {}): Normal {
  let cased = '';
  const at: number[] = [];
  let gap = -1;
  let breaks = 0;
  const flush = () => {
    if (gap < 0) return;
    cased += breaks > 1 ? '\n' : ' ';
    at.push(gap);
    gap = -1;
    breaks = 0;
  };
  const open = (i: number) => { if (gap < 0) gap = i; };
  /** One character of the text as a reader sees it; `next` is what follows it. */
  const put = (ch: string, i: number, next: string) => {
    if (ZERO_WIDTH.test(ch)) { if (!join) open(i); return; }
    if (APOSTROPHE.test(ch)) { if (!join || /^s(?![\p{L}])/u.test(next)) open(i); return; }
    if (ch === '\n') { open(i); breaks++; return; }
    if (SEPARATOR.test(ch)) { open(i); return; }
    if (ch === '.' && gap < 0 && cased && LETTER.test(cased.at(-1)!) && LETTER.test(next.charAt(0))) { open(i); return; }
    const letters = lettersOf(ch);
    if (!letters) return;
    flush();
    for (const c of letters) { cased += SEPARATOR.test(c) ? ' ' : c; for (let k = 0; k < c.length; k++) at.push(i); }
  };
  for (let i = 0; i < source.length;) {
    const code = source.charCodeAt(i);
    // The common case first: a plain letter or digit.
    if ((code >= 97 && code <= 122) || (code >= 65 && code <= 90) || (code >= 48 && code <= 57)) { flush(); cased += source[i]; at.push(i); i++; continue; }
    if (code === 37) {
      PERCENT.lastIndex = i;
      const m = PERCENT.exec(source);
      if (m) {
        const bytes = [...m[0].matchAll(PERCENT_UNIT)].map((u) => parseInt(u[1]!, 16));
        const chars = [...new TextDecoder().decode(new Uint8Array(bytes))];
        const after = source.slice(i + m[0].length, i + m[0].length + 2);
        chars.forEach((c, k) => put(c, i, chars.slice(k + 1, k + 3).join('') + after));
        i += m[0].length;
        continue;
      }
    }
    if (join) {
      HYPHEN_AT_LINE_END.lastIndex = i;
      const m = HYPHEN_AT_LINE_END.exec(source);
      if (m) { i += m[0].length; continue; }
    }
    const ch = String.fromCodePoint(source.codePointAt(i)!);
    put(ch, i, source.slice(i + ch.length, i + ch.length + 2));
    i += ch.length;
  }
  flush();
  let text = cased.toLowerCase();
  // A letter whose small form is longer would move every place after it.
  if (text.length !== cased.length) text = Array.from({ length: cased.length }, (_, i) => { const c = cased[i]!.toLowerCase(); return c.length === 1 ? c : cased[i]!; }).join('');
  return { cased, text, at };
}

/** The readings of a text that the block tries: apart, and joined when that gives something else. */
export function readings(source: string): Normal[] {
  const apart = normalise(source);
  const mayJoin = /['\u2018\u2019\u201a\u201b\u02b9-\u02bf\u02c8\u02cb\u0060\u00b4\u2032\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff%]|[-\u2010\u2011][ \t]*\r?\n/.test(source);
  if (!mayJoin) return [apart];
  const joined = normalise(source, { join: true });
  return joined.cased === apart.cased ? [apart] : [apart, joined];
}

/** The line of a place in a text, counted from 1. */
export function lineAt(source: string, index: number): number {
  let line = 1;
  for (let i = source.indexOf('\n'); i !== -1 && i < index; i = source.indexOf('\n', i + 1)) line++;
  return line;
}
