// Makes a zip archive and an Excel file for the tests, with node:zlib alone.
import { crc32, deflateRawSync } from 'node:zlib';

/** An archive of some files. `store`: not packed. */
export function zipOf(files: Record<string, string | Buffer>, { store = false }: { store?: boolean } = {}): Buffer {
  const local: Buffer[] = [], list: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text as string), packed = store ? data : deflateRawSync(data), n = Buffer.from(name);
    const about = Buffer.alloc(22);
    about.writeUInt16LE(store ? 0 : 8, 0); about.writeUInt32LE(crc32(data), 6); about.writeUInt32LE(packed.length, 10); about.writeUInt32LE(data.length, 14); about.writeUInt16LE(n.length, 18);
    const head = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4, 20, 0, 0, 0]), about]);
    const entry = Buffer.alloc(16);
    entry.writeUInt32LE(at, 12);
    list.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 0]), about.subarray(0, 20), entry, n]));
    local.push(head, n, packed);
    at += head.length + n.length + packed.length;
  }
  const end = Buffer.alloc(22), listed = Buffer.concat(list);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10); end.writeUInt32LE(listed.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, listed, end]);
}

const letters = (i: number): string => (i >= 26 ? letters(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** A workbook with one sheet, whose empty cells are absent from its XML, as Excel writes them. */
export function xlsxOf(rows: readonly (readonly (string | number | undefined)[])[]): Buffer {
  const words: string[] = [];
  const cell = (v: string | number | undefined, ref: string): string => (v === undefined || v === '' ? '' : typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="s"><v>${words.push(v) - 1}</v></c>`);
  const sheet = rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, `${letters(x)}${y + 1}`)).join('')}</row>`).join('');
  return zipOf({ 'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`, 'xl/sharedStrings.xml': `<sst>${words.map((w) => `<si><t xml:space="preserve">${xml(w)}</t></si>`).join('')}</sst>` });
}
