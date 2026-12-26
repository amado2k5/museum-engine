// What the typefaces of a museum must set: the characters of the built pages, each under the script whose face sets it, and what the
// style sheets say of typefaces. The command `museum fonts:subset` and the check `fonts` read the same text by this one file.
import { scriptOfCode } from '../../site/lib/scripts.ts';

/** The id of a script (site/lib/scripts.ts), or `latn` for the script of the page. */
export type Need = Map<string, Set<number>>;
/** The museum's own languages of scripts, from museum.json: "ar" → "arab". */
export type Langs = ReadonlyMap<string, string>;

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', shy: '\u00ad', ndash: '–', mdash: '—', hellip: '…', middot: '·', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', times: '×', copy: '©', larr: '←', rarr: '→', thinsp: '\u2009', zwj: '\u200d', zwnj: '\u200c', lrm: '\u200e', rlm: '\u200f' };
const decode = (s: string, unknown: (name: string) => void): string => (s.includes('&') ? s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]*));/gi, (whole, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
  if (name !== undefined) { if (!Object.hasOwn(NAMED, name)) unknown(whole); return NAMED[name] ?? whole; }
  const n = dec ? Number(dec) : parseInt(hex!, 16);
  return n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '\ufffd';
}) : s);

const COMMON = /[\p{Script=Common}\p{Script=Inherited}]/u;
/** Characters that no face draws: controls, line ends, joiners, marks of direction, variation selectors. */
const UNDRAWN = /[\p{Cc}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
/** Private use, unassigned and broken: no face can be asked for them. */
const NOBODYS = /[\p{Co}\p{Cn}\p{Cs}\ufffd]/u;

/** The script that a language tag names: by its script subtag, else as museum.json says. */
export function scriptOfLang(tag: string, langs: Langs): string {
  const low = tag.toLowerCase();
  return /^[a-z]{2,3}(?:-[a-z]{3})*-([a-z]{4})(?:-|$)/.exec(low)?.[1] ?? langs.get(low) ?? langs.get(low.split('-')[0]!) ?? 'latn';
}

/**
 * Adds the characters of one piece of text. A letter belongs to its own script. A digit, a space, a sign of punctuation or a mark
 * belongs to every script: it goes with the letters around it, and in a piece without letters with the language of the element.
 */
export function addText(need: Need, text: string, around: string): void {
  let own: string | undefined;
  let latin = false;
  const common: number[] = [];
  const put = (script: string, code: number) => { let set = need.get(script); if (!set) need.set(script, set = new Set()); set.add(code); };
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code < 0x80 ? code < 0x20 || code === 0x7f : UNDRAWN.test(ch)) continue;
    if (code < 0x80 ? !/[A-Za-z]/.test(ch) : COMMON.test(ch) || NOBODYS.test(ch)) { common.push(code); continue; }
    const script = scriptOfCode(code)?.id ?? 'latn';
    if (script === 'latn') latin = true; else own ??= script;
    put(script, code);
  }
  const home = latin ? 'latn' : own ?? around;
  for (const code of common) put(home === 'latn' ? scriptOfCode(code)?.id ?? 'latn' : home, code);
}

const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)|</gi;
const ATTRIBUTE = /\s(lang|alt|title|aria-label|placeholder)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;

/** The text that a page shows or says: the words of its body, and `alt`, `title`, `aria-label` and `placeholder`. `faults` holds the characters that nobody can set, and the entities that this reader does not know. */
export function textOf(html: string, langs: Langs): { need: Need; faults: string[] } {
  const need: Need = new Map();
  const faults = new Set<string>();
  const take = (raw: string, script: string) => {
    const text = decode(raw, (e) => faults.add(`the entity ${e} is not read: write the character itself`));
    for (const ch of text) if (ch > '\u007f' && NOBODYS.test(ch) && !UNDRAWN.test(ch)) faults.add(`${nameOf(ch.codePointAt(0)!)} is ${/\p{Co}/u.test(ch) ? 'a private-use character: every font draws something else for it' : 'no assigned character of Unicode'}`);
    addText(need, text, script);
  };
  const root = scriptOfLang(/<html\b[^>]*\slang="([^"]*)"/i.exec(html)?.[1] ?? 'en', langs);
  const start = html.search(/<body\b/i);
  const body = html.slice(Math.max(0, start)).replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '');
  const stack: { tag: string; script: string }[] = [];
  for (const m of body.matchAll(TOKEN)) {
    const around = stack.at(-1)?.script ?? root;
    if (m[4] !== undefined) { take(m[4], around); continue; }
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    if (m[1]) { const at = stack.findLastIndex((x) => x.tag === tag); if (at >= 0) stack.length = at; continue; }
    const attributes = [...m[3]!.matchAll(ATTRIBUTE)].map((a) => [a[1]!.toLowerCase(), a[2] ?? a[3] ?? ''] as const);
    const lang = attributes.find(([k]) => k === 'lang')?.[1];
    const script = lang === undefined ? around : scriptOfLang(lang, langs);
    for (const [k, v] of attributes) if (k !== 'lang') take(v, script);
    if (!VOID.test(tag) && !m[3]!.trimEnd().endsWith('/')) stack.push({ tag, script });
  }
  return { need, faults: [...faults] };
}

/** `"ṣ" (U+1E63)`. A character without a form is named by its number alone. */
export const nameOf = (code: number): string => {
  const [ch, n] = [String.fromCodePoint(code), `U+${code.toString(16).toUpperCase().padStart(4, '0')}`];
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(ch) ? `"${ch}" (${n})` : n;
};

/** One font stack: the families that a rule names, in their order. */
export type Stack = { selector: string; families: string[] };
export type FaceRule = { family: string; urls: string[]; range: string };
export type StyleFacts = { stacks: Stack[]; faces: FaceRule[]; /** The text that `content` prints. */ content: string; /** True when a rule sets capitals: then a page shows letters that its text does not hold. */ capitals: boolean };

const SIZE = /^(?:[\d.]+(?:%|[a-z]+)?|(?:clamp|calc|min|max)\(.*\)|(?:x{1,3}-|xx-)?(?:small|large)|medium|smaller|larger)(?:\/.+)?$/i;
/** Cuts at a separator that stands in no parenthesis. */
function split(s: string, at: RegExp): string[] {
  const out = [''];
  let depth = 0;
  for (const c of s) { if (c === '(') depth++; if (c === ')') depth--; if (!depth && at.test(c)) out.push(''); else out[out.length - 1] += c; }
  return out.map((x) => x.trim()).filter(Boolean);
}

/** What the style sheets of a page say of typefaces. The sheets are read together, because a stack may stand in a custom property of another sheet. */
export function readStyles(sheets: readonly string[]): StyleFacts {
  const strings: string[] = [];
  // A string is held aside: it may hold a brace, a comma or a semicolon.
  const css = sheets.join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/"((?:[^"\\]|\\[\s\S])*)"|'((?:[^'\\]|\\[\s\S])*)'/g, (_m, a: string | undefined, b: string | undefined) => {
    strings.push((a ?? b ?? '').replace(/\\([0-9a-f]{1,6})\s?/gi, (_x, h: string) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff))).replace(/\\([\s\S])/g, '$1'));
    return `\u0001${strings.length - 1}\u0002`;
  });
  const text = (s: string) => s.replace(/\u0001(\d+)\u0002/g, (_m, i: string) => strings[Number(i)]!);
  const rules: { selector: string; body: [string, string][] }[] = [];
  const vars = new Map<string, Set<string>>();
  for (const m of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const body = split(m[2]!, /;/).flatMap((d): [string, string][] => { const at = d.indexOf(':'); return at < 0 ? [] : [[d.slice(0, at).trim(), d.slice(at + 1).replace(/!\s*important\s*$/i, '').trim()]]; });
    rules.push({ selector: text(m[1]!.trim()), body });
    for (const [k, v] of body) if (k.startsWith('--')) vars.set(k, (vars.get(k) ?? new Set()).add(v));
  }
  /** Every value that a value with `var()` can take. */
  const expand = (value: string, depth = 0): string[] => {
    const at = value.search(/var\(/);
    if (at < 0 || depth > 8) return [value];
    let end = at + 4;
    for (let open = 1; open && end < value.length; end++) { if (value[end] === '(') open++; if (value[end] === ')') open--; }
    const [name = '', ...rest] = split(value.slice(at + 4, end - 1), /,/);
    const values = [...vars.get(name) ?? (rest.length ? [rest.join(',')] : [])];
    return values.flatMap((v) => expand(value.slice(0, at) + v + value.slice(end), depth + 1));
  };
  const unquoted = (s: string) => text(s).replace(/\s+/g, ' ').trim();
  const facts: StyleFacts = { stacks: [], faces: [], content: '', capitals: false };
  for (const { selector, body } of rules) {
    if (/@font-face$/i.test(selector)) {
      const of = (k: string) => body.filter(([x]) => x.toLowerCase() === k).map(([, v]) => v).join(',');
      facts.faces.push({ family: unquoted(of('font-family')), urls: [...of('src').matchAll(/url\(([^)]*)\)/gi)].map((u) => unquoted(u[1]!)), range: of('unicode-range') });
      continue;
    }
    for (const [key, value] of body) {
      const k = key.toLowerCase();
      if (k === 'text-transform' && /uppercase|capitalize/i.test(value)) facts.capitals = true;
      if (k === 'content') for (const v of expand(value)) facts.content += [...v.matchAll(/\u0001(\d+)\u0002/g)].map((x) => strings[Number(x[1])]).join('');
      if (k !== 'font' && k !== 'font-family') continue;
      for (const v of expand(value)) {
        let list = split(v, /,/);
        if (k === 'font' && list.length) {
          const words = split(list[0]!.replace(/\s*\/\s*/g, '/'), /\s/);
          const size = words.findLastIndex((w) => SIZE.test(w));
          if (size < 0) continue;
          list = [words.slice(size + 1).join(' '), ...list.slice(1)];
        }
        const families = list.map(unquoted).filter(Boolean);
        if (families.length && !/^(?:inherit|initial|unset|revert|revert-layer)$/i.test(families[0]!)) facts.stacks.push({ selector, families });
      }
    }
  }
  return facts;
}

/** Adds the capitals of the letters, for a museum whose styles set capitals. */
export function withCapitals(need: Need): void {
  for (const set of need.values()) for (const code of [...set]) for (const up of String.fromCodePoint(code).toUpperCase()) set.add(up.codePointAt(0)!);
}
