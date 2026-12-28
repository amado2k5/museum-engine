// A small XML reader for catalogue metadata. No DTD, external references or network access.
export type Xml = { name: string; attrs: Record<string, string>; children: (Xml | string)[] };
const names = /^[A-Za-z_][\w.:-]*/;
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(?:[^;\s&]*;)?/g, (ref) => {
    const key = ref.slice(1, -1);
    if (Object.hasOwn(entities, key)) return entities[key]!;
    const n = /^#x[\da-f]+$/i.test(key) ? Number.parseInt(key.slice(2), 16) : /^#\d+$/.test(key) ? Number(key.slice(1)) : NaN;
    if (!Number.isInteger(n) || n <= 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) throw new Error('invalid XML entity');
    return String.fromCodePoint(n);
  });
}

export function readXml(text: string): Xml {
  const stack: Xml[] = [];
  let root: Xml | undefined;
  const parts = /<!--[\s\S]*?-->|<\?[^]*?\?>|<!\[CDATA\[[^]*?\]\]>|<(?:"[^"]*"|'[^']*'|[^<>"'])*>|[^<]+/gy;
  let i = 0;
  while (i < text.length) {
    const token = parts.exec(text)?.[0];
    if (!token) throw new Error('malformed XML');
    i += token.length;
    if (token.startsWith('<!--') || token.startsWith('<?')) continue;
    const parent = stack.at(-1);
    if (!token.startsWith('<') || token.startsWith('<![CDATA[')) {
      const value = token.startsWith('<') ? token.slice(9, -3) : decode(token);
      if (parent) parent.children.push(value);
      else if (value.trim()) throw new Error('text outside XML root');
      continue;
    }
    if (token.startsWith('<!')) throw new Error('XML declarations and DOCTYPE are forbidden');
    if (token.startsWith('</')) {
      if (stack.pop()?.name !== token.slice(2, -1).trim()) throw new Error('mismatched XML end tag');
      continue;
    }
    const closed = token.endsWith('/>');
    const tag = token.slice(1, closed ? -2 : -1);
    const name = names.exec(tag)?.[0];
    if (!name) throw new Error('missing XML name');
    const attrs: Record<string, string> = Object.create(null);
    let rest = tag.slice(name.length);
    while (rest.trim()) {
      const m = /^\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(rest);
      if (!m || Object.hasOwn(attrs, m[1]!)) throw new Error('invalid XML attribute');
      attrs[m[1]!] = decode(m[2] ?? m[3]!);
      rest = rest.slice(m[0].length);
    }
    const node: Xml = { name, attrs, children: [] };
    if (parent) parent.children.push(node);
    else if (root) throw new Error('multiple XML roots');
    else root = node;
    if (!closed) {
      if (stack.length >= 256) throw new Error('XML nesting too deep');
      stack.push(node);
    }
  }
  if (!root || stack.length) throw new Error('incomplete XML');
  return root;
}

export function elements(node: Xml, name: string): Xml[] {
  const out: Xml[] = [];
  for (const child of node.children) {
    if (typeof child === 'string') continue;
    if (child.name.split(':').at(-1) === name) out.push(child);
    out.push(...elements(child, name));
  }
  return out;
}

export function xmlText(node: Xml): string {
  return node.children.map((c) => typeof c === 'string' ? c : xmlText(c)).join('');
}
