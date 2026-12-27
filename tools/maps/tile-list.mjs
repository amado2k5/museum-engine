#!/usr/bin/env node
// Writes derived/tiles/tiles.json: the credit of the land, and the name, the size and the SHA-256 of its two PMTiles archives. The
// credit is the line that build-basemap.py wrote into the metadata of each archive (contracts/maps.md, section 6). The archives themselves are not in git; they are assets of the release "media-packs", and the Media
// workflow brings them to R2 (tools/deploy/publish-tiles.mjs). Run it at the root of the museum after a new build of the
// basemap, then upload the same files to the release.
//
//   node .engine/tools/maps/tile-list.mjs --from <folder with *.pmtiles> [--out derived/tiles/tiles.json]
import { mkdir, open, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { isMain, parseArgs } from '../deploy/lib/args.mjs';
import { classAOf } from '../deploy/lib/store.mjs';
import { byCodeUnit, hashFile } from '../deploy/manifest.mjs';
import { TILES_LIST, parseTileList } from '../deploy/publish-tiles.mjs';

/** The first bytes of a PMTiles archive of version 3. */
export const PMTILES_MAGIC = Buffer.from('PMTiles\x03', 'latin1');

const HEADER_BYTES = 127;
/** The most bytes of the metadata of an archive that anybody made in earnest. */
const MOST_METADATA = 1 << 20;

/** The metadata of an open archive: its place stands in the header, and it is JSON, plain or packed with gzip. */
async function metadataOf(handle, name) {
  const { buffer: head, bytesRead } = await handle.read(Buffer.alloc(HEADER_BYTES), 0, HEADER_BYTES, 0);
  if (bytesRead < PMTILES_MAGIC.length || !head.subarray(0, PMTILES_MAGIC.length).equals(PMTILES_MAGIC)) throw new Error(`${name} is not a PMTiles archive of version 3`);
  if (bytesRead < HEADER_BYTES) throw new Error(`${name} ends inside its header`);
  const [at, length, packed] = [Number(head.readBigUInt64LE(24)), Number(head.readBigUInt64LE(32)), head[97]];
  if (!length || length > MOST_METADATA) throw new Error(`${name} has no metadata, so it has no credit`);
  const { buffer, bytesRead: got } = await handle.read(Buffer.alloc(length), 0, length, at);
  if (got < length) throw new Error(`${name} ends inside its metadata`);
  if (packed !== 1 && packed !== 2) throw new Error(`${name} packs its metadata in a way that this tool does not read (${packed})`);
  try { return JSON.parse((packed === 2 ? gunzipSync(buffer) : buffer).toString('utf8')); } catch { throw new Error(`${name} has metadata that cannot be read`); }
}

/** The list of the two archives of a folder with their credit. A file that is not a PMTiles archive of version 3 stops the tool. */
export async function tileList(folder) {
  const names = (await readdir(folder)).filter((name) => name.endsWith('.pmtiles') && !name.startsWith('.')).sort(byCodeUnit);
  for (const theme of ['light', 'dark']) {
    const of = names.filter((name) => name.startsWith(`${theme}-`));
    if (of.length !== 1) throw new Error(`the folder has ${of.length} archives whose name begins with "${theme}-", and the map needs one: ${of.join(', ') || 'none'}`);
  }
  const other = names.find((name) => !/^(?:light|dark)-/.test(name));
  if (other) throw new Error(`${other} is neither the light archive nor the dark one: the map finds the theme by the first word of the name`);
  const archives = [];
  const credits = new Map();
  for (const name of names) {
    const handle = await open(join(folder, name), 'r');
    try {
      const credit = (await metadataOf(handle, name))?.attribution;
      if (typeof credit !== 'string' || !credit.trim()) throw new Error(`${name} has no credit: the key "attribution" of its metadata is empty`);
      credits.set(credit, name);
    } finally {
      await handle.close();
    }
    const { h, n } = await hashFile(join(folder, name));
    archives.push({ name, sha256: h, bytes: n });
  }
  if (credits.size > 1) throw new Error(`${names.join(' and ')} have two credits: they were not made from one plan`);
  // The publisher reads the list: what it would refuse (a name that the host cannot serve) stops here.
  return { v: 1, credit: [...credits.keys()][0], archives: parseTileList({ v: 1, archives }, folder) };
}

if (isMain(import.meta.url)) {
  try {
    const options = parseArgs(process.argv.slice(2), { values: ['from', 'out'] });
    if (!options.from) throw Object.assign(new Error('--from is needed'), { usage: true });
    const list = await tileList(options.from);
    const out = options.out ?? TILES_LIST;
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, `${JSON.stringify(list, null, 1)}\n`);
    for (const a of list.archives) console.log(`${a.name}  ${a.bytes} bytes  ${a.sha256}`);
    console.log(`an upload of both: ${list.archives.reduce((n, a) => n + classAOf(a.bytes), 0)} Class A operations`);
    console.log(`credit: ${list.credit}`);
    console.log(`written: ${out}`);
  } catch (error) {
    console.error(error.usage ? `${error.message}\nusage: node tools/maps/tile-list.mjs --from <folder with *.pmtiles> [--out ${TILES_LIST}]` : error.message);
    process.exit(error.usage ? 2 : 1);
  }
}
