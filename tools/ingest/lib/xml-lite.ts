// A small reader of XML: elements, attributes and text, as a tree. It opens no file and no address, and knows no entity but the five of XML and
// the numbers of characters. A file with a DOCTYPE is refused, because a DOCTYPE can name such things; a caller that knows an edition whose
// files all name an outside one ("tei-epidoc.dtd") may ask to pass over it. One that declares anything itself is refused always. Pure.

export type Xml = { name: string; attrs: Record<string, string>; kids: (Xml | string)[] };

const NAME = /[\p{L}_:][\p{L}\p{N}\p{M}_:.\-·]*/uy;
const ATTR = /\s+([\p{L}_:][\p{L}\p{N}\p{M}_:.\-·]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/uy;
const FIVE: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** Deeper than any edition: a file that goes on opening elements is no edition. */
const DEEPEST = 500;

function plain(text: string): string {
  return text.includes('&') ? text.replace(/&(#x[0-9a-fA-F]+|#\d+|[^;&\s]*);?/g, (all, what: string) => {
    if (!all.endsWith(';')) throw new Error('an "&" that begins no entity');
    if (what[0] !== '#') { if (Object.hasOwn(FIVE, what)) return FIVE[what]!; throw new Error(`the entity "&${what};" is not known`); }
    const n = what[1] === 'x' ? parseInt(what.slice(2), 16) : Number(what.slice(1));
    if (!(n > 0 && n <= 0x10ffff) || (n >= 0xd800 && n <= 0xdfff)) throw new Error(`"&${what};" is no character`);
    return String.fromCodePoint(n);
  }) : text;
}

/** The first element of a file with all that it holds. Whatever is no whole XML stops the reading, with the place. */
export function readXml(text: string, { doctype = 'refuse' }: { doctype?: 'refuse' | 'pass over' } = {}): Xml {
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const stop = (why: string): never => { throw new Error(`no whole XML at character ${at}: ${why}`); };
  const past = (mark: string, from: number): number => { const i = text.indexOf(mark, from); return i < 0 ? stop(`"${mark}" is missing`) : i + mark.length; };
  const open: Xml[] = [];
  let root: Xml | undefined;
  const say = (raw: string): void => {
    const last = open.at(-1);
    if (!last) { if (raw.trim()) stop('text outside the first element'); return; }
    if (typeof last.kids.at(-1) === 'string') last.kids[last.kids.length - 1] += raw; else if (raw) last.kids.push(raw);
  };
  while (at < text.length) {
    const next = text.indexOf('<', at);
    const words = text.slice(at, next < 0 ? text.length : next);
    if (words) { try { say(plain(words)); } catch (e) { if ((e as Error).message.startsWith('no whole XML')) throw e; stop((e as Error).message); } }
    if (next < 0) break;
    at = next;
    if (text.startsWith('<!--', at)) { at = past('-->', at + 4); continue; }
    if (text.startsWith('<![CDATA[', at)) { const to = past(']]>', at); say(text.slice(at + 9, to - 3)); at = to; continue; }
    if (text.startsWith('<?', at)) { at = past('?>', at); continue; }
    if (text.startsWith('<!', at)) {
      const to = past('>', at), said = text.slice(at, to);
      if (doctype !== 'pass over' || root || !/^<!DOCTYPE\s+[\w.:-]+(?:\s+(?:SYSTEM|PUBLIC\s+(?:"[^"]*"|'[^']*'))\s+(?:"[^"]*"|'[^']*'))?\s*>$/.test(said)) stop('a DOCTYPE, or a declaration');
      at = to; continue;
    }
    if (text[at + 1] === '/') {
      const to = past('>', at), name = text.slice(at + 2, to - 1).trim();
      if (open.pop()?.name !== name) stop(`</${name}> closes nothing that is open`);
      at = to; continue;
    }
    if (root && !open.length) stop('a second first element');
    NAME.lastIndex = at + 1;
    const name = NAME.exec(text)?.[0] ?? stop('a "<" that begins no element');
    let to = NAME.lastIndex;
    const attrs: Record<string, string> = {};
    for (;;) {
      ATTR.lastIndex = to;
      const m = ATTR.exec(text);
      if (!m) break;
      if (Object.hasOwn(attrs, m[1]!)) stop(`<${name}> has ${m[1]} twice`);
      try { Object.defineProperty(attrs, m[1]!, { value: plain(m[2] ?? m[3] ?? '').replace(/[\t\n\r]/g, ' '), enumerable: true }); } catch (e) { stop((e as Error).message); }
      to = ATTR.lastIndex;
    }
    const close = /\s*(\/?)>/y;
    close.lastIndex = to;
    const end = close.exec(text) ?? stop(`<${name}> is not well written`);
    const node: Xml = { name, attrs, kids: [] };
    if (open.length) open.at(-1)!.kids.push(node); else root = node;
    if (!end[1]) { open.push(node); if (open.length > DEEPEST) stop('its elements lie too deep in each other'); }
    at = close.lastIndex;
  }
  if (open.length) stop(`<${open.at(-1)!.name}> is never closed`);
  return root ?? stop('it holds no element');
}

/** Every element below one, itself too, in the order of the file. */
export function* elements(node: Xml): Generator<Xml> { yield node; for (const k of node.kids) if (typeof k !== 'string') yield* elements(k); }
/** The elements of a name below one, in the order of the file. */
export const all = (node: Xml, name: string): Xml[] => [...elements(node)].filter((e) => e.name === name);
/** The text of an element with everything in it, its white space made one space. */
export const textOf = (node: Xml): string => { const read = (n: Xml): string => n.kids.map((k) => (typeof k === 'string' ? k : read(k))).join(''); return read(node).replace(/\s+/g, ' ').trim(); };
