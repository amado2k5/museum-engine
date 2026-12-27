// Small readers of the containers in which the gazetteers of the harvest come: CSV, a zip with a table in it, a workbook (.xlsx), the
// table of a shapefile (.dbf), a tar archive. Each takes the bytes that the gate has compared with their line, and gives the rows as
// text. They read what these files hold and no more: no formula, no date format, no encryption. Pure.
import { inflateRawSync } from 'node:zlib';

/** The rows of a CSV text (RFC 4180), each as an object by the names of the first row. */
export function* csvRows(text: string): Generator<Record<string, string>> {
  let head: string[] | undefined;
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const give = (): Record<string, string> | undefined => {
    row.push(cell); cell = '';
    const cells = row; row = [];
    if (cells.length === 1 && cells[0] === '') return undefined;
    if (!head) { head = cells.map((c, i) => (i ? c : c.replace(/^\ufeff/, ''))); return undefined; }
    return Object.fromEntries(head.map((k, i) => [k, cells[i] ?? '']));
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; continue; }
    if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { const r = give(); if (r) yield r; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { const r = give(); if (r) yield r; }
}

/** The files of a zip archive by their names, each unpacked when it is asked for. */
export function zipFiles(bytes: Buffer): Map<string, () => Buffer> {
  // The end record stands in the last 64 KB, before a comment.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (bytes.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('is no zip archive');
  const out = new Map<string, () => Buffer>();
  let at = bytes.readUInt32LE(end + 16);
  for (let n = bytes.readUInt16LE(end + 10); n > 0; n--) {
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('is a zip archive with a broken list');
    const [method, size, name, extra, note, start] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    const file = bytes.toString('utf8', at + 46, at + 46 + name);
    out.set(file, () => {
      const from = start + 30 + bytes.readUInt16LE(start + 26) + bytes.readUInt16LE(start + 28);
      const data = bytes.subarray(from, from + size);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error(`${file}: packed by a method that is not read (${method})`);
    });
    at += 46 + name + extra + note;
  }
  return out;
}

const unXml = (s: string): string => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex: string, dec: string, name: string) => (name ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name.toLowerCase()]! : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))));
const textOf = (xml: string): string => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unXml(m[1]!)).join('');
/** The cells of every sheet of a workbook: one list of rows for each sheet, in the order of their files. */
export function xlsxSheets(bytes: Buffer): string[][][] {
  const files = zipFiles(bytes);
  const shared = files.get('xl/sharedStrings.xml');
  const words = shared ? [...shared().toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textOf(m[1] ?? '')) : [];
  const column = (ref: string): number => [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const sheets = [...files.keys()].filter((f) => /^xl\/worksheets\/[^/]+\.xml$/.test(f)).sort();
  return sheets.map((f) => [...files.get(f)!().toString('utf8').matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map((r) => {
    const row: string[] = [];
    let next = 0;
    for (const m of (r[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+\d+)"/.exec(m[1]!)?.[1], type = /\bt="(\w+)"/.exec(m[1]!)?.[1], body = m[2] ?? '';
      const at = ref ? column(ref) : next;
      next = at + 1;
      const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1];
      row[at] = type === 's' ? words[Number(v)] ?? '' : type === 'inlineStr' ? textOf(body) : v === undefined ? '' : unXml(v);
    }
    return Array.from(row, (c) => c ?? '');
  }));
}

/** The rows of a dBASE table, the names of its columns first. */
export function dbfRows(bytes: Buffer): string[][] {
  const [n, head, size] = [bytes.readUInt32LE(4), bytes.readUInt16LE(8), bytes.readUInt16LE(10)];
  const fields: { name: string; from: number; size: number }[] = [];
  for (let at = 32, from = 1; at < head - 1 && bytes[at] !== 0x0d; at += 32) { const length = bytes[at + 16]!; fields.push({ name: bytes.toString('latin1', at, at + 11).replace(/\0[\s\S]*$/, ''), from, size: length }); from += length; }
  const out = [fields.map((f) => f.name)];
  for (let i = 0; i < n; i++) {
    const row = bytes.subarray(head + i * size, head + (i + 1) * size);
    // A star marks a row that was deleted.
    if (row.length < size || row[0] === 0x2a) continue;
    out.push(fields.map((f) => row.toString('utf8', f.from, f.from + f.size).replace(/\0/g, '').trim()));
  }
  return out;
}

/** One file of a tar archive: the first whose path ends so. */
export function tarFile(bytes: Buffer, ends: string): Buffer | undefined {
  let long: string | undefined;
  for (let at = 0; at + 512 <= bytes.length;) {
    const text = (from: number, n: number): string => bytes.toString('utf8', at + from, at + from + n).replace(/\0[\s\S]*$/, '');
    if (!bytes[at]) { at += 512; continue; }
    const size = parseInt(text(124, 12).trim() || '0', 8), type = text(156, 1);
    const body = bytes.subarray(at + 512, at + 512 + size);
    const name = long ?? (text(345, 155) ? `${text(345, 155)}/${text(0, 100)}` : text(0, 100));
    long = undefined;
    if (type === 'L') long = body.toString('utf8').replace(/\0[\s\S]*$/, '');
    else if (type === 'x') long = /\d+ path=([^\n]+)\n/.exec(body.toString('utf8'))?.[1];
    else if ((type === '0' || type === '') && name.endsWith(ends)) return body;
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return undefined;
}

export type CodedPoint = { geo: [number, number] } | { why: string };
/** The positions that a list gives for codes: the row that has the code in a cell, and its columns of latitude and longitude. A code with two positions has none. */
export function pointsByCode(tables: readonly string[][][], codes: ReadonlySet<string>): Map<string, CodedPoint> {
  const out = new Map<string, CodedPoint>();
  for (const rows of tables) {
    let lat = -1, lon = -1;
    for (const row of rows) {
      if (lat < 0) { const [a, b] = [row.findIndex((c) => /^lat(?!in)/i.test(c.trim())), row.findIndex((c) => /^lon/i.test(c.trim()))]; if (a >= 0 && b >= 0) [lat, lon] = [a, b]; continue; }
      const code = row.find((c) => codes.has(c.trim()))?.trim();
      if (code === undefined) continue;
      const geo: [number, number] = [Number(row[lat]), Number(row[lon])];
      if (!row[lat]?.trim() || !row[lon]?.trim() || geo.some((x) => !Number.isFinite(x)) || Math.abs(geo[0]) > 90 || Math.abs(geo[1]) > 180) continue;
      const point: [number, number] = [Math.round(geo[0] * 1e5) / 1e5, Math.round(geo[1] * 1e5) / 1e5];
      const was = out.get(code);
      if (was && 'geo' in was && (was.geo[0] !== point[0] || was.geo[1] !== point[1])) out.set(code, { why: 'the list gives it two positions' });
      else if (!was) out.set(code, { geo: point });
    }
  }
  return out;
}
/** The tables in a file of the harvest: a workbook, or a zip with the table of a shapefile in it. */
export function tablesIn(path: string, bytes: Buffer): string[][][] {
  if (path.endsWith('.xlsx')) return xlsxSheets(bytes);
  if (path.endsWith('.zip')) { const files = zipFiles(bytes); return [...files].filter(([f]) => /\.dbf$/i.test(f)).map(([, open]) => dbfRows(open())); }
  throw new Error(`${path}: no reader for a table of this kind`);
}
