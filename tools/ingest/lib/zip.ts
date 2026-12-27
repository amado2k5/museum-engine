// A small reader of zip archives, with node:zlib alone. Some editions and tables of the harvest come as one archive; it is read in memory and
// nothing of it is ever written to the disk. It reads what such archives hold and no more: no encryption, no archive in several parts, no
// archive of more than 4 GB. Pure.
import { crc32, inflateRawSync } from 'node:zlib';

/** No entry of the harvest unpacks to more. An archive that says so, or does so, is refused: a few bytes can unpack to a whole disk. */
export const MOST = 1 << 29;

/** The files of a zip archive by their names, in the order of its list, each unpacked when it is asked for. A folder is no file. An archive that is broken is refused, as a whole where its list is, else at the entry. */
export function zipFiles(bytes: Buffer, most: number = MOST): Map<string, () => Buffer> {
  const need = (at: number, size: number, what: string): void => { if (at < 0 || at + size > bytes.length) throw new Error(`is a zip archive that is cut off or broken (${what})`); };
  // The end record stands in the last 64 KB, before a comment.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (bytes.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('is no zip archive');
  const out = new Map<string, () => Buffer>();
  let at = bytes.readUInt32LE(end + 16);
  for (let n = bytes.readUInt16LE(end + 10); n > 0; n--) {
    need(at, 46, 'its list');
    if (bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('is a zip archive with a broken list');
    const [flags, method, sum, packed, size] = [bytes.readUInt16LE(at + 8), bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 16), bytes.readUInt32LE(at + 20), bytes.readUInt32LE(at + 24)];
    const [name, extra, note, start] = [bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    need(at + 46, name, 'its list');
    const file = bytes.toString('utf8', at + 46, at + 46 + name);
    at += 46 + name + extra + note;
    // Nothing is unpacked to the disk, so such a name does no harm here. It is still no name of an honest archive.
    if (/^[\\/]|^[a-z]:|(?:^|[\\/])\.\.(?:[\\/]|$)|\0/i.test(file)) throw new Error('is a zip archive with a name that leads out of its folder');
    if (file.endsWith('/')) continue;
    if (out.has(file)) throw new Error(`is a zip archive that holds ${file} twice`);
    out.set(file, () => {
      if (flags & 1) throw new Error(`${file}: it is encrypted`);
      if (size > most) throw new Error(`${file}: it unpacks to ${size} bytes, more than ${most}`);
      need(start, 30, file);
      if (bytes.readUInt32LE(start) !== 0x04034b50) throw new Error(`${file}: its place in the archive holds no file`);
      const from = start + 30 + bytes.readUInt16LE(start + 26) + bytes.readUInt16LE(start + 28);
      need(from, packed, file);
      const data = bytes.subarray(from, from + packed);
      let whole: Buffer;
      if (method === 0) whole = Buffer.from(data);
      else if (method === 8) {
        // The limit holds for what comes out, whatever the list says.
        try { whole = inflateRawSync(data, { maxOutputLength: Math.max(1, size) }); } catch (e) { throw new Error(`${file}: it cannot be unpacked (${(e as Error).message})`); }
      } else throw new Error(`${file}: packed by a method that is not read (${method})`);
      if (whole.length !== size || crc32(whole) !== sum) throw new Error(`${file}: what was unpacked is not what the archive says`);
      return whole;
    });
  }
  return out;
}
