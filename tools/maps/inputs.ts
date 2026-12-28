#!/usr/bin/env node
// The first step of a map (contracts/maps.md): which files may be used, and with which credit. It reads the settings of the museum and
// the manifests of the harvest, asks the licence reader for each file, compares the hash of each file that will be used, and writes
// <work>/inputs.json. The tools in Python read that file and nothing else. When something is held, missing or in a wrong colour it says
// so, names each group with its count and one example, and writes nothing.
//
//   node .engine/tools/maps/inputs.ts [--work <folder>] [--copy <folder>] [--layers heights,cover,osm,natural-earth,units] [--on <yyyy-mm-dd>]
//
//   --copy     brings each file that will be used to a folder on a fast disk while its hash is taken, so a slow drive is read once. A
//              copy that is there already is compared with the hash of its line, and used.
//   --layers   some layers alone: for the heights of the places, for the shapes of the units, for a trial of the relief.
//   --on       the day in the names of the archives; today when it is not given.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { inflateRawSync } from 'node:zlib';
import type { Design } from '../check/contrast.ts';
import { STYLES_FILE, mapStyleFaults } from '../check/map-styles.ts';
import { isMain, parseArgs } from '../deploy/lib/args.mjs';
import { classAOf } from '../deploy/lib/store.mjs';
import { classOfLine, mayCopy } from '../ingest/lib/licence-class.ts';
import { normaliseLicence } from '../ingest/lib/licence.ts';
import { isWithdrawn, lineFault, readManifest, textLines, fileIn, type ManifestLine } from '../ingest/lib/manifest.ts';
import { RAW, ROOT, WORK } from '../lib/paths.ts';
import { fromOpenStreetMap } from '../lib/osm-source.ts';
import { outsideRaw } from '../lib/raw-guard.ts';
import { findBlocked } from '../safety/blocked.ts';
import { NATURAL_EARTH, landCredit } from './credit.ts';
import { frameFault } from './frame-section.ts';

export const LAYERS = ['heights', 'cover', 'osm', 'natural-earth', 'units'] as const;
export type Layer = (typeof LAYERS)[number];
export type Frame = [west: number, south: number, east: number, north: number];
/** Every key of ingest/maps.json. Another one stops the tools. */
export const SETTINGS = ['frame', 'zooms', 'detail_tiles', 'osm', 'units', 'pairs', 'overlays', 'notes', 'no_points'];
const OVERLAY = ['name', 'label', 'from', 'date', 'frame', 'asked_in', 'note'] as const;
/** The cells of a side of a square of heights, by its size. */
const CELLS = { 30: 3600, 90: 1200 };
/** The shares of the tiles of zooms 11 and 12 that a map draws, and its bytes for each tile (the darker of its two archives): measured on the live map that is the pattern. */
const MEASURED = { z11: 0.104, z12: 0.069, light: 9670, dark: 5330 };

type Overlay = Record<(typeof OVERLAY)[number], string> & { date: number };
type Settings = { frame?: Frame; zooms?: [number, number]; detail_tiles?: number; osm?: { path: string; sha256: string; planet: string }; units?: string[]; pairs?: { shape: string; place: string }[] | Record<string, never>; overlays?: Overlay[]; notes?: string[]; no_points?: string[] };
type FileRow = { path: string; sha256: string; bytes: number };
export type Shapes = FileRow & { file: string; iso: string; level: number; year: number; source: string; licence: string; credit: string; osm: boolean };
export type Plan = {
  v: 1; country: string; root: string; raw: string; on: string; layers: Layer[];
  /** Whether the plan holds some layers alone: then the builder makes a trial. */
  part: boolean;
  frame: Frame; country_frame: Frame; zooms: [number, number]; detail_tiles: number; cells: typeof CELLS;
  heights: (FileRow & { square: string; metres: 30 | 90 })[]; cover: (FileRow & { tile: string })[];
  osm: (FileRow & { planet: string; box: Frame }) | null; natural_earth: { countries: FileRow; rivers: FileRow } | null;
  units: Shapes[]; overlays: (Omit<Overlay, 'from'> & { shapes: Shapes })[]; pairs: { shape: string; place: string }[];
  colours: Record<'light' | 'dark', object> | null; notes: string[]; archives: { light: string; dark: string };
  credits: { land: string | null; locator: string | null };
};
export type Options = { root: string; raw: string; copy?: string; layers?: readonly Layer[]; on: string };
export type Made = { stops: string[]; says: string[]; plan?: Plan };

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;
const round = (n: number): number => Math.round(n * 1e4) / 1e4;
/** The frame of the museum with an edge of 2° in the west and the east and 1.5° in the south and the north. */
export const withEdge = ([w, s, e, n]: Frame): Frame => [Math.max(-180, round(w - 2)), Math.max(-85, round(s - 1.5)), Math.min(180, round(e + 2)), Math.min(85, round(n + 1.5))];

const tileX = (lon: number, z: number): number => ((lon + 180) / 360) * 2 ** z;
const tileY = (lat: number, z: number): number => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z;
/** How many tiles of a zoom touch a frame. */
export function tilesOf([w, s, e, n]: Frame, z: number): number {
  return (Math.ceil(tileX(e, z)) - Math.floor(tileX(w, z))) * (Math.ceil(tileY(s, z)) - Math.floor(tileY(n, z)));
}

const SQUARE = /^Copernicus_DSM_COG_(10|30)_([NS])(\d\d)_00_([EW])(\d{3})_00_DEM\.tif$/;
const COVER_TILE = /^ESA_WorldCover_10m_2021_v200_([NS])(\d\d)([EW])(\d{3})_Map\.tif$/;
const corner = (ns: string, lat: string, ew: string, lon: string): [lat: number, lon: number] => [Number(lat) * (ns === 'N' ? 1 : -1), Number(lon) * (ew === 'E' ? 1 : -1)];
const touches = ([w, s, e, n]: Frame, lat: number, lon: number, size: number): boolean => lon < e && lon + size > w && lat < n && lat + size > s;

/** The most bytes that a file of an archive may have when it is unpacked here: it is a page of words on the shapes. */
const MOST_UNPACKED = 4 * 2 ** 20;
/** A file of a zip archive, by the end of its name; only what the archives of geoBoundaries need. A file that is larger than `most` stops the tool. */
export function fromZip(zip: Buffer, ending: string, most = MOST_UNPACKED): Buffer | undefined {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0) return undefined;
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    const [method, size, names, extra, note, start] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    const name = zip.toString('utf8', at + 46, at + 46 + names);
    if (name.endsWith(ending) && !basename(name).startsWith('.')) {
      const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
      const body = zip.subarray(from, from + size);
      if (method === 0 ? size > most : method !== 8) { if (method !== 0) return undefined; throw new Error(`${name}: more than ${most} bytes when it is unpacked`); }
      try { return method === 0 ? body : inflateRawSync(body, { maxOutputLength: most }); } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ERR_BUFFER_TOO_LARGE') throw e;
        throw new Error(`${name}: more than ${most} bytes when it is unpacked`);
      }
    }
    at += 46 + names + extra + note;
  }
  return undefined;
}

// The standalone GeoJSONs lack the metadata in a geoBoundaries zip. The
// harvest identifies these editions by hash and records their sources and years.
const standaloneUnits = new Map([
  ['DZA-ADM1', { sha256: '8b1a2f1f1321264c3f10b735416eb4865ca90bcad9faa6c77a5b3fb7c168ff8a', source: 'OpenStreetMap, Wambacher', year: '2017' }],
  ['PAK-ADM1', { sha256: '5cc2d67a2ed6457265bbca15b285182b339c98ee94e9b3ecac1d67f40113d8ef', source: 'geoBoundaries, Wikipedia', year: '2019' }],
  ['SDN-ADM1', { sha256: '374b782927cd044ae3e2e19d5629ab4c0dbb56632804f29a58f4a4809182f041', source: 'OCHA ROSEA, Information Management Working Group', year: '2020' }],
  ['YEM-ADM1', { sha256: '545328c00e95177eeda96b84d9bbd78dddb8a76ee213ca3006e498496bc07f0c', source: 'OpenStreetMap', year: '2017' }],
]);

/** The short name of the licence that a file of shapes gives itself, and its class; undefined when the reader does not know it. */
function licenceOfShapes(said: string): { cls: string; name: string } | undefined {
  const { cls, version } = normaliseLicence(said);
  const igo = /\bIGO\b|intergovernmental/i.test(said) ? ' IGO' : '';
  if (cls === 'odbl') return { cls, name: 'ODbL 1.0' };
  if (cls === 'cc0') return { cls, name: 'CC0 1.0' };
  if (cls === 'pd') return { cls, name: 'public domain' };
  if ((cls === 'cc-by' || cls === 'cc-by-sa') && version) return { cls, name: `${cls === 'cc-by' ? 'CC BY' : 'CC BY-SA'} ${version}${igo}` };
  return undefined;
}

/** Collects what stops the tool: each group once, with its count and one example. */
class Stops {
  private readonly groups = new Map<string, { n: number; eg: string; head: string; tail: string }>();
  add(kind: 'held' | 'missing' | 'wrong', what: string, why: string, example: string): void {
    const key = `${kind}\n${what}\n${why}`;
    const g = this.groups.get(key);
    if (g) g.n++; else this.groups.set(key, { n: 1, eg: example, head: kind, tail: `${what}: ${why}` });
  }
  lines(): string[] { return [...this.groups.values()].map((g) => `${g.head}: ${g.n} ${g.n === 1 ? 'file' : 'files'} of ${g.tail}; such as ${g.eg}`); }
}

/** The hash of a file, read once from start to end; with `to` it is copied on the way. */
async function hashOf(file: string, to?: string): Promise<{ sha256: string; bytes: number }> {
  const hash = createHash('sha256');
  let bytes = 0;
  const count = new Transform({ transform(chunk: Buffer, _, next) { hash.update(chunk); bytes += chunk.length; next(null, to ? chunk : undefined); } });
  const from = createReadStream(file, { highWaterMark: 1 << 22 });
  if (to) await pipeline(from, count, createWriteStream(to, { flags: 'wx' })); else { count.resume(); await pipeline(from, count); }
  return { sha256: hash.digest('hex'), bytes };
}

/** Copies a file and takes its hash. The copy gets its name when the hash is right; else the file that this run made goes, and no other. */
async function copyOf(file: string, to: string, right: (h: { sha256: string; bytes: number }) => boolean): Promise<boolean> {
  mkdirSync(dirname(to), { recursive: true });
  const part = `${to}.${randomUUID()}.part`;
  let done = false;
  try {
    done = right(await hashOf(file, part));
    if (done) renameSync(part, to);
    return done;
  } finally { if (!done) rmSync(part, { force: true }); }
}

/** What is wrong with the settings, as sentences. */
export function settingsFaults(s: Record<string, unknown>): string[] {
  const out: string[] = [];
  const bad = (why: string): void => { out.push(`wrong: ingest/maps.json: ${why}`); };
  for (const k of Object.keys(s)) if (!SETTINGS.includes(k)) bad(`"${k}" is no key of the settings`);
  const f = s.frame as number[] | undefined;
  if (f !== undefined && !(Array.isArray(f) && f.length === 4 && f.every((x) => Number.isFinite(x)) && f[0]! < f[2]! && f[1]! < f[3]! && f[0]! >= -180 && f[2]! <= 180 && f[1]! >= -85 && f[3]! <= 85)) bad('"frame" is west, south, east, north, in degrees');
  const z = s.zooms as number[] | undefined;
  if (z !== undefined && !(Array.isArray(z) && z.length === 2 && z.every(Number.isInteger) && z[0]! >= 1 && z[0]! <= z[1]! && z[1]! <= 12)) bad('"zooms" is the first zoom and the last one, 1 to 12: the heights have 30 m, and a finer map would be invented');
  if (s.detail_tiles !== undefined && !(Number.isInteger(s.detail_tiles) && (s.detail_tiles as number) >= 0)) bad('"detail_tiles" is a whole number');
  const o = s.osm as Settings['osm'];
  if (o !== undefined && !(o && typeof o.path === 'string' && /^[0-9a-f]{64}$/.test(o.sha256 ?? '') && /^\d{4}-\d\d-\d\d$/.test(o.planet ?? '') && Object.keys(o).length === 3)) bad('"osm" is { "path", "sha256", "planet" }: the copy of the extract, its hash, and the day of the planet file');
  for (const k of ['units', 'notes', 'no_points']) if (s[k] !== undefined && !(Array.isArray(s[k]) && (s[k] as unknown[]).every((x) => typeof x === 'string' && x.trim()))) bad(`"${k}" is a list of texts`);
  const pairs = s.pairs as unknown;
  if (pairs !== undefined && !(Array.isArray(pairs) ? pairs.every((p) => typeof p?.shape === 'string' && typeof p?.place === 'string') : pairs && typeof pairs === 'object' && !Object.keys(pairs).length)) bad('"pairs" is a list of { "shape", "place" }');
  if (s.overlays !== undefined && !Array.isArray(s.overlays)) bad('"overlays" is a list');
  else for (const [i, row] of ((s.overlays ?? []) as Partial<Overlay>[]).entries()) {
    const at = `the overlay ${typeof row?.name === 'string' ? `"${row.name}"` : i + 1}`;
    if (!row || typeof row !== 'object') { bad(`${at} is no object`); continue; }
    for (const k of Object.keys(row)) if (!(OVERLAY as readonly string[]).includes(k)) bad(`${at}: "${k}" is no key of an overlay`);
    for (const k of OVERLAY) if (k === 'date' ? !Number.isInteger(row.date) : typeof row[k] !== 'string' || !row[k]!.trim()) bad(`${at} has no "${k}": an overlay names its source, its date, the section of the frames that allows it and the section that asks for it`);
    if (typeof row.name === 'string' && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.name)) bad(`${at}: the name is that of its file: small letters, digits and dashes; the words that a visitor reads are its "label"`);
  }
  return out;
}

/** Reads, judges and compares; writes nothing but the copies that `copy` asks for. */
export async function makePlan({ root, raw, copy, layers = LAYERS, on }: Options): Promise<Made> {
  if (copy) outsideRaw(copy, raw);
  const says: string[] = [];
  const museum = readJson<{ country: { slug: string }; map?: { frame?: Frame } }>(join(root, 'museum.json'));
  const { slug } = museum.country;
  const settingsFile = join(root, 'ingest', 'maps.json');
  const settings = existsSync(settingsFile) ? readJson<Settings>(settingsFile) : {};
  const first = settingsFaults(settings as Record<string, unknown>);
  if (!/^\d{4}-\d\d-\d\d$/.test(on)) first.push(`wrong: --on is a day, as 2026-12-27, and not "${on}"`);
  if (!museum.map?.frame) first.push('missing: museum.json has no map.frame');
  if (first.length) return { stops: first, says };
  const inner = museum.map!.frame!;
  const frame = settings.frame ?? withEdge(inner);
  const zooms = settings.zooms ?? [4, 12];
  const wants = (l: Layer): boolean => layers.includes(l);
  const land = (['heights', 'cover', 'osm', 'natural-earth'] as const).filter(wants);
  const draws = wants('cover') || wants('natural-earth');
  const stops = new Stops();
  const more: string[] = [];

  // The colours and the sentences, before a large file is read.
  let colours: Plan['colours'] = null;
  if (land.length && existsSync(join(root, STYLES_FILE))) {
    const design = join(root, 'site', 'design.json');
    const styles = readJson<Record<'light' | 'dark', object>>(join(root, STYLES_FILE));
    more.push(...mapStyleFaults(styles, existsSync(design) ? readJson<Design>(design) : {}).map((f) => `wrong: ${STYLES_FILE}: ${f}`));
    colours = { light: styles.light, dark: styles.dark };
  } else if (draws) more.push(`missing: ${STYLES_FILE}: the colours of the land are decided for each museum, and no tool has colours of its own`);
  if (draws && !settings.notes?.[0]) says.push('ingest/maps.json has no "notes" yet: the first is the sentence of the museum on borders, and the site is not built with a map without it');

  // The lines. A file of a layer is used when it lies in the frame.
  const { lines, withdrawn } = readManifest(raw, { disk: false });
  const used = new Map<string, ManifestLine>();
  const take = (what: string, path: string, line: ManifestLine): boolean => {
    const v = classOfLine(line);
    if (!mayCopy(v, 'data')) { stops.add('held', what, v.look ?? `the class "${line.license_class}" gives facts and a link, and nothing is copied`, path); return false; }
    used.set(path, line);
    return true;
  };
  const dem = new Map<string, { path: string; metres: 30 | 90; square: string }>();
  const cover: { path: string; tile: string }[] = [];
  const earth: Partial<Record<'countries' | 'rivers', string>> = {};
  const demLines: { path: string; line: ManifestLine; metres: 30 | 90; square: string }[] = [];
  for (const [path, line] of lines) {
    const name = basename(path);
    if (wants('heights') && (line.source === 'copernicus-dem' || line.source === 'copernicus-dem-glo30') && name.endsWith('.tif')) {
      const m = SQUARE.exec(name);
      if (!m) { stops.add('wrong', 'the Copernicus heights', 'the name does not say which square it is', path); continue; }
      const [lat, lon] = corner(m[2]!, m[3]!, m[4]!, m[5]!);
      if (touches(frame, lat, lon, 1)) demLines.push({ path, line, metres: m[1] === '10' ? 30 : 90, square: `${m[2]}${m[3]} ${m[4]}${m[5]}` });
    } else if (wants('cover') && line.source === 'esa-worldcover') {
      const m = COVER_TILE.exec(name);
      if (!m) continue; // the grid of the tiles
      const [lat, lon] = corner(m[1]!, m[2]!, m[3]!, m[4]!);
      if (touches(frame, lat, lon, 3) && take('the land cover', path, line)) cover.push({ path, tile: `${m[1]}${m[2]} ${m[3]}${m[4]}` });
    } else if (wants('natural-earth') && line.source === 'natural-earth') {
      const what = name === 'ne_10m_admin_0_countries.zip' ? 'countries' : name === 'ne_10m_rivers_lake_centerlines.zip' ? 'rivers' : undefined;
      if (what && take('Natural Earth', path, line)) earth[what] = path;
    }
  }
  // A square of 90 m is used only where none of 30 m has the same corner.
  for (const d of demLines.sort((a, b) => a.metres - b.metres)) if (dem.get(d.square)?.metres !== 30 && take('the Copernicus heights', d.path, d.line)) dem.set(d.square, d);
  if (wants('heights') && !demLines.length) more.push(`missing: no manifest line of a square of heights lies in the frame: they stand in the folder copernicus-dem-glo30 of ${raw}`);
  if (wants('cover') && !cover.length && !stops.lines().some((l) => l.includes('the land cover'))) more.push('missing: no manifest line of the land cover lies in the frame');
  if (wants('natural-earth')) for (const [what, file] of [['countries', 'ne_10m_admin_0_countries.zip'], ['rivers', 'ne_10m_rivers_lake_centerlines.zip']] as const) {
    if (!earth[what] && !stops.lines().some((l) => l.includes('Natural Earth'))) more.push(`missing: the manifest line of ${file} (source "natural-earth")`);
  }

  // The extract of OpenStreetMap: its line names the file on the drive, and the settings name the copy.
  let osm: Plan['osm'] = null;
  if (wants('osm') && !settings.osm) says.push('ingest/maps.json has no "osm": the land has no rivers, canals and lakes of OpenStreetMap');
  if (wants('osm') && settings.osm) {
    const at = 'manifests/harvest_manifest-osm.jsonl';
    const id = `planet-${settings.osm.planet.slice(2).replaceAll('-', '')}/${slug}`;
    const all = existsSync(join(raw, at)) ? [...textLines(join(raw, at))].filter((t) => t.trim()).flatMap((t) => { try { return [JSON.parse(t) as ManifestLine]; } catch { return []; } }) : [];
    const mine = all.filter((l) => l?.source === 'openstreetmap' && typeof l.source_id === 'string' && l.source_id.endsWith(`/${slug}`));
    const line = mine.at(-1);
    if (!line) more.push(`missing: the manifest line of the extract of OpenStreetMap: source "openstreetmap", source_id "${id}", in ${at}. It comes from the ground work; without it nobody can say on which planet file the map rests`);
    else if (isWithdrawn(line) || withdrawn.has(line.local_path)) more.push(`missing: the harvest took the extract of OpenStreetMap back (${line.source_id})`);
    else if (lineFault({ ...line, local_path: basename(line.local_path) })) more.push(`wrong: the line of the extract in ${at} ${lineFault({ ...line, local_path: basename(line.local_path) })}`);
    else {
      const v = classOfLine(line);
      const boxes = join(dirname(dirname(line.local_path)), 'extracts.json');
      const box = existsSync(boxes) ? readJson<{ extracts: { output: string; bbox: Frame }[] }>(boxes).extracts.find((x) => x.output === basename(line.local_path))?.bbox : undefined;
      if (!mayCopy(v, 'data')) stops.add('held', 'OpenStreetMap', v.look ?? 'nothing is copied', line.local_path);
      else if (line.source_id !== id) more.push(`wrong: "planet" of "osm" is ${settings.osm.planet}, and the line of the extract says ${line.source_id}`);
      else if (settings.osm.sha256 !== line.sha256) more.push(`wrong: "sha256" of "osm" is ${settings.osm.sha256}, and the line of the extract says ${line.sha256}`);
      else if (!existsSync(settings.osm.path)) more.push(`missing: ${settings.osm.path}: copy the extract to the Mac's own disk first (contracts/maps.md, section 2.5)`);
      else if (!box) more.push(`missing: the box of ${basename(line.local_path)} in ${boxes}`);
      else osm = { path: resolve(settings.osm.path), sha256: line.sha256, bytes: line.file_size_bytes, planet: settings.osm.planet, box };
    }
  }

  // The shapes of the units and of the overlays.
  const shapeFiles = new Map<string, 'units' | 'overlay'>();
  if (wants('units')) for (const p of [...(settings.overlays ?? []).map((o) => o.from), ...(settings.units ?? [])]) {
    const line = lines.get(p);
    if (!line) { more.push(`missing: the manifest line of ${p}`); continue; }
    // The catalogue marks this edition public domain. Its source map has
    // the author's release at the linked Commons file. Keep the original
    // manifest intact and supply the evidence only for this exact edition.
    const pakistan = standaloneUnits.get('PAK-ADM1')!;
    const released = line.source === 'geoboundaries' && line.source_id === 'PAK-ADM1'
      && basename(p) === 'geoBoundaries-PAK-ADM1.geojson' && line.sha256 === pakistan.sha256
      && line.license_class === 'pd' && line.license === 'Public domain (geoBoundaries metadata, boundaryLicense)';
    const evidence = released ? { ...line, license: line.license + '; original map released by Rarelibra: https://commons.wikimedia.org/wiki/File:Districts_and_tehsils_of_Pakistan.png' } : line;
    if (take('the shapes', p, evidence)) shapeFiles.set(p, 'units');
  }

  const early = [...more, ...stops.lines()];
  if (early.length) return { stops: early, says };

  // The hash of each file that will be used, one after the other: the drive of the harvest is slow and shared.
  const rows = new Map<string, FileRow>();
  for (const [path, line] of [...used].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const what = 'the files that the map needs';
    const own = copy ? resolve(copy, path) : undefined;
    if (own) outsideRaw(own, raw);
    const right = (h: { sha256: string; bytes: number }): boolean => h.sha256 === line.sha256.toLowerCase() && h.bytes === line.file_size_bytes;
    if (own && existsSync(own) && statSync(own).size === line.file_size_bytes && right(await hashOf(own))) { rows.set(path, { path: own, sha256: line.sha256.toLowerCase(), bytes: line.file_size_bytes }); continue; }
    const file = fileIn(raw, path);
    if (!file) { stops.add('missing', what, 'the file of the line is not there', path); continue; }
    if (statSync(file).size !== line.file_size_bytes) { stops.add('wrong', what, 'the file has another size than its line says', path); continue; }
    if (!(own ? await copyOf(file, own, right) : right(await hashOf(file)))) { stops.add('wrong', what, 'the hash of the file is not that of its line (SHA-256)', path); continue; }
    rows.set(path, { path: own ?? file, sha256: line.sha256.toLowerCase(), bytes: line.file_size_bytes });
  }
  if (osm) {
    const h = await hashOf(osm.path);
    if (h.sha256 !== osm.sha256) more.push(`wrong: the hash of ${osm.path} is ${h.sha256}, and the line of the extract says ${osm.sha256}`);
  }

  // What each file of shapes says of itself.
  const shapes = new Map<string, Shapes>();
  for (const p of shapeFiles.keys()) {
    const row = rows.get(p);
    if (!row) continue;
    const meta = fromZip(readFileSync(row.path), 'metaData.json');
    const line = used.get(p)!;
    const edition = line.source === 'geoboundaries' && basename(p) === `geoBoundaries-${line.source_id}.geojson`
      ? standaloneUnits.get(line.source_id) : undefined;
    const m = meta ? JSON.parse(meta.toString('utf8')) as Record<string, string>
      : edition?.sha256 === row.sha256
        ? { boundaryISO: line.source_id.slice(0, 3), boundaryType: 'ADM1', boundaryYear: edition.year, boundarySource: edition.source, boundaryLicense: line.license }
        : {};
    const level = /^ADM(\d)$/.exec(m.boundaryType ?? '')?.[1];
    const lic = licenceOfShapes(m.boundaryLicense ?? '');
    if (!level || !m.boundarySource || !m.boundaryISO) { stops.add('wrong', 'the shapes', 'the file does not say its level, its country or its source', p); continue; }
    if (!lic) { stops.add('held', 'the shapes', `the file gives itself the licence "${m.boundaryLicense ?? ''}", which the reader does not take`, p); continue; }
    const v = classOfLine(used.get(p)!);
    if (v.cls !== lic.cls) { stops.add('held', 'the shapes', `the manifest line says "${v.cls}", and the file itself says "${lic.cls}"`, p); continue; }
    const year = Number(/\b(\d{4})\b/.exec(m.boundaryYear ?? '')?.[1] ?? NaN);
    shapes.set(p, { ...row, file: basename(p).replace(/-all\.zip$/, ''), iso: m.boundaryISO, level: Number(level), year: Number.isNaN(year) ? 0 : year, source: `geoBoundaries ${m.boundaryISO} ADM${level}: ${m.boundarySource}`, licence: lic.name, credit: `geoBoundaries; ${m.boundarySource}; ${lic.name}`, osm: fromOpenStreetMap(m.boundaryLicense ?? '', m.boundarySource, m.boundarySourceURL, m.licenseSource) });
  }
  const overlays: Plan['overlays'] = [];
  if (wants('units')) for (const { from, ...o } of settings.overlays ?? []) {
    const s = shapes.get(from);
    if (!s) continue;
    const fault = frameFault(root, o.frame);
    if (fault) more.push(`wrong: the overlay "${o.name}" ${fault}`);
    else if (s.osm) more.push(`wrong: the overlay "${o.name}": its shapes come from OpenStreetMap, which draws a border by who controls the ground. No border is drawn from it (E30)`);
    else if (!s.year) more.push(`wrong: the overlay "${o.name}": ${s.file} names no year, and a border without a year is not drawn`);
    else if (s.year !== o.date) more.push(`wrong: the overlay "${o.name}" has the date ${o.date}, and ${s.file} says ${s.year}`);
    else { overlays.push({ ...o, shapes: s }); says.push(`the overlay "${o.name}" has the shapes of ${s.iso}, level ${s.level}, of ${s.year}: ${s.source}`); }
  }
  const units = (settings.units ?? []).flatMap((p) => shapes.get(p) ?? []);
  if (new Set(units.map((u) => u.level)).size !== units.length) more.push('wrong: two files of "units" have one level, and each level has one file, schema/geo/units-<level>.json');
  const found = [...more, ...stops.lines()];
  if (found.length) return { stops: found, says };

  const heights = [...dem.values()].map((d) => ({ square: d.square, metres: d.metres, ...rows.get(d.path)! })).sort((a, b) => (a.square < b.square ? -1 : 1));
  const naturalEarth = earth.countries && earth.rivers ? { countries: rows.get(earth.countries)!, rivers: rows.get(earth.rivers)! } : null;
  const day = on.replaceAll('-', '');
  const plan: Plan = {
    v: 1, country: slug, root: resolve(root), raw: resolve(raw), on, layers: LAYERS.filter(wants), part: land.length < 4, frame, country_frame: inner, zooms, detail_tiles: settings.detail_tiles ?? 6000, cells: CELLS,
    heights, cover: cover.map((c) => ({ tile: c.tile, ...rows.get(c.path)! })), osm, natural_earth: naturalEarth, units, overlays, pairs: Array.isArray(settings.pairs) ? settings.pairs : [],
    colours, notes: settings.notes ?? [], archives: { light: `light-${day}.pmtiles`, dark: `dark-${day}.pmtiles` },
    credits: {
      land: land.length ? landCredit({ heights: [...new Set(heights.map((h) => h.metres))], cover: cover.length > 0, osm: osm !== null, naturalEarth: naturalEarth !== null }) : null,
      locator: naturalEarth ? NATURAL_EARTH : null,
    },
  };
  // The hard block reads what the files of the tools will say.
  const words = [...plan.notes, ...Object.values(plan.credits), ...[...units, ...overlays.map((o) => o.shapes)].flatMap((s) => [s.source, s.credit]), ...overlays.flatMap((o) => [o.label, o.note, o.frame])];
  const hits = new Set(words.flatMap((w) => (w ? findBlocked(w).map((h) => h.entry) : [])));
  if (hits.size) return { stops: [`held: a text of the plan names an entry of the list (entry ${[...hits].join(', ')})`], says };
  return { stops: [], says, plan };
}

/** The plan as the contract shows it (section 8). The Class A operations are an estimate until the archives are there. */
export function summary(p: Plan): object {
  const zooms = (from: number, to: number): number => { let n = 0; for (let z = Math.max(from, p.zooms[0]); z <= Math.min(to, p.zooms[1]); z++) n += tilesOf(p.frame, z); return n; };
  const wide = zooms(4, 10);
  const detail = Math.min(p.detail_tiles, zooms(11, 11) * MEASURED.z11 + zooms(12, 12) * MEASURED.z12);
  return {
    v: 1, country: p.country, frame: p.frame, zooms: p.zooms, tiles: { z4_10: wide, z11_12: 'by the land cover, at most detail_tiles' }, archives: Object.values(p.archives).sort(),
    class_a_operations: classAOf(Math.round((wide + detail) * MEASURED.light)) + classAOf(Math.round((wide + detail) * MEASURED.dark)), ...(p.notes[0] ? { note: p.notes[0] } : {}),
  };
}

const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export async function main(argv: string[], say: (line: string) => void = console.log): Promise<number> {
  const o = parseArgs(argv, { values: ['work', 'copy', 'layers', 'on'] }) as Record<string, string | undefined>;
  const layers = o.layers?.split(',') as Layer[] | undefined;
  const no = layers?.find((l) => !LAYERS.includes(l));
  if (no !== undefined) throw Object.assign(new Error(`"${no}" is no layer: ${LAYERS.join(', ')}`), { usage: true });
  const work = resolve(o.work ?? WORK);
  outsideRaw(join(work, 'inputs.json'), RAW);
  const { stops, says, plan } = await makePlan({ root: ROOT, raw: RAW, on: o.on ?? today(), ...(o.copy ? { copy: o.copy } : {}), ...(layers ? { layers } : {}) });
  for (const s of says) say(`note: ${s}`);
  if (!plan) {
    for (const s of stops) say(s);
    say('nothing was written');
    return 1;
  }
  const count = (n: number, what: string): string => `${n} ${what}`;
  say([count(plan.heights.filter((h) => h.metres === 30).length, 'squares of heights of 30 m'), count(plan.heights.filter((h) => h.metres === 90).length, 'of 90 m'), count(plan.cover.length, 'tiles of land cover'),
    plan.osm ? `the extract of ${plan.osm.planet}` : 'no extract', plan.natural_earth ? 'Natural Earth' : 'no Natural Earth', count(plan.units.length, 'files of units'), count(plan.overlays.length, 'overlays')].join('; '));
  if (plan.credits.land) say(`credit: ${plan.credits.land}`);
  say(JSON.stringify(summary(plan)));
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, 'inputs.json'), `${JSON.stringify(plan, null, 1)}\n`);
  say(`written: ${join(work, 'inputs.json')}`);
  return 0;
}

if (isMain(import.meta.url)) {
  try { process.exitCode = await main(process.argv.slice(2)); } catch (error) {
    const e = error as Error & { usage?: boolean };
    console.error(e.usage ? `${e.message}\nusage: node tools/maps/inputs.ts [--work <folder>] [--copy <folder>] [--layers <names>] [--on <day>]` : e.message);
    process.exitCode = e.usage ? 2 : 1;
  }
}
