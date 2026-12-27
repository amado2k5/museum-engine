#!/usr/bin/env node
// Writes the made-up land of Testland: two archives of PMTiles version 3, one for each theme, and their sizes and hashes in
// fixture/derived/tiles/tiles.json. The land is one island in one colour, the water is another (fixture/site/map-styles.json). It has no name.
//
//   node tests/fixtures/atlas/make-archives.mjs [--out <folder>]     with --out the list of the test museum stays as it is
//
// Zooms 4 to 7 of the frame 0, 0, 10, 10. One tile of zoom 7 (NO_TILE) is left out on purpose: the reader leaves its ground empty.
// Tiles with the same bytes are stored once, and two runs give the same bytes.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { zxyToTileId } from 'pmtiles';
import sharp from 'sharp';
import { isMain, parseArgs } from '../../../tools/deploy/lib/args.mjs';

const FIXTURE = join(import.meta.dirname, '..', '..', '..', 'fixture');
const LIST = join(FIXTURE, 'derived', 'tiles', 'tiles.json');
export const DAY = '20261227';
export const FRAME = [0, 0, 10, 10];
export const ZOOMS = [4, 7];
/** The tile of zoom 7 that the archives do not have: a corner of the sea. */
export const NO_TILE = [7, 67, 60];
const PIXELS = 512;

/** True where the island of Testland is. */
function isLand(lon, lat) {
  const [x, y] = [(lon - 5) / 4.3, (lat - 5) / 4];
  return Math.hypot(x, y) < 0.92 + 0.08 * Math.sin(5 * Math.atan2(y, x));
}
const lonOf = (x, z) => (x / 2 ** z) * 360 - 180;
const latOf = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** The tiles of the frame: [z, x, y], without NO_TILE. */
export function tilesOfFrame() {
  const [w, s, e, n] = FRAME;
  const out = [];
  for (let z = ZOOMS[0]; z <= ZOOMS[1]; z++) {
    for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) {
      if (lonOf(x + 1, z) <= w || lonOf(x, z) >= e || latOf(y, z) <= s + 1e-9 || latOf(y + 1, z) >= n) continue;
      if (NO_TILE.join() !== [z, x, y].join()) out.push([z, x, y]);
    }
  }
  return out;
}

async function picture([z, x, y], land, water) {
  const data = Buffer.alloc(PIXELS * PIXELS * 3);
  for (let j = 0; j < PIXELS; j++) {
    const lat = latOf(y + (j + 0.5) / PIXELS, z);
    for (let i = 0; i < PIXELS; i++) data.set(isLand(lonOf(x + (i + 0.5) / PIXELS, z), lat) ? land : water, (j * PIXELS + i) * 3);
  }
  return sharp(data, { raw: { width: PIXELS, height: PIXELS, channels: 3 } }).webp({ lossless: true }).toBuffer();
}

function varint(n) {
  const out = [];
  for (; n >= 128; n = Math.floor(n / 128)) out.push((n % 128) + 128);
  return [...out, n];
}

/** One root directory, in the form of version 3: the numbers of the tiles as steps, the runs, the lengths, the places. */
function directory(entries) {
  const bytes = varint(entries.length);
  entries.forEach((e, i) => bytes.push(...varint(e.id - (entries[i - 1]?.id ?? 0))));
  for (const e of entries) bytes.push(...varint(e.run));
  for (const e of entries) bytes.push(...varint(e.length));
  entries.forEach((e, i) => { const last = entries[i - 1]; bytes.push(...varint(last && e.offset === last.offset + last.length ? 0 : e.offset + 1)); });
  return gzipSync(Buffer.from(bytes), { level: 9 });
}

/** One archive as bytes. `style` is one theme of site/map-styles.json. */
export async function archive(style, credit) {
  const tiles = tilesOfFrame().map((t) => ({ id: zxyToTileId(...t), t })).sort((a, b) => a.id - b.id);
  const places = new Map();
  const parts = [];
  const entries = [];
  let size = 0;
  for (const { id, t } of tiles) {
    const bytes = await picture(t, rgb(style.land.flat), rgb(style.water_deep));
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (!places.has(hash)) { places.set(hash, { offset: size, length: bytes.length }); parts.push(bytes); size += bytes.length; }
    const place = places.get(hash);
    const last = entries.at(-1);
    if (last && last.offset === place.offset && last.id + last.run === id) last.run++;
    else entries.push({ id, run: 1, ...place });
  }
  const root = directory(entries);
  const metadata = gzipSync(Buffer.from(JSON.stringify({ attribution: credit })), { level: 9 });
  const head = Buffer.alloc(127);
  head.write('PMTiles', 0, 'latin1');
  head[7] = 3;
  const at = [127, 127 + root.length, 127 + root.length + metadata.length];
  // Where each part begins and how long it is: the root, the metadata, the further directories (none), the tiles; then three counts.
  [at[0], root.length, at[1], metadata.length, at[2], 0, at[2], size, tiles.length, entries.length, places.size].forEach((n, i) => head.writeBigUInt64LE(BigInt(n), 8 + i * 8));
  head.set([1, 2, 1, 4, ...ZOOMS], 96); // in order; directories in gzip; tiles as they are; WebP; the zooms
  const e7 = (n, place) => head.writeInt32LE(Math.round(n * 1e7), place);
  FRAME.forEach((n, i) => e7(n, 102 + i * 4));
  head[118] = ZOOMS[0];
  e7((FRAME[0] + FRAME[2]) / 2, 119);
  e7((FRAME[1] + FRAME[3]) / 2, 123);
  return Buffer.concat([head, root, metadata, ...parts]);
}

/** Writes both archives into `folder` and returns their rows for the list. */
export async function makeArchives(folder) {
  const styles = JSON.parse(readFileSync(join(FIXTURE, 'site', 'map-styles.json'), 'utf8'));
  const { credit } = JSON.parse(readFileSync(LIST, 'utf8'));
  mkdirSync(folder, { recursive: true });
  const rows = [];
  for (const theme of ['dark', 'light']) {
    const bytes = await archive(styles[theme], credit);
    const name = `${theme}-${DAY}.pmtiles`;
    writeFileSync(join(folder, name), bytes);
    rows.push({ name, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length });
  }
  return { credit, rows };
}

if (isMain(import.meta.url)) {
  const { out } = parseArgs(process.argv.slice(2), { values: ['out'] });
  const { credit, rows } = await makeArchives(out ?? join(import.meta.dirname, 'tiles'));
  if (!out) writeFileSync(LIST, `${JSON.stringify({ v: 1, credit, archives: rows }, null, 1)}\n`);
  for (const r of rows) console.log(`${r.name}  ${r.bytes} bytes  ${r.sha256}`);
}
