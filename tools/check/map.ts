// check:map. The page of the moving map, as the build made it (contracts/maps.md, sections 6a and 6b; decision E30).
//
// A museum without derived/tiles/tiles.json passes, and says `"atlas": false` in site/promises.json. With the list, the promise, the
// page, the index and the points must fit together: a deploy with a promise that nobody made is green over a map that does not load.
// With or without a map, every file that `search` of the promises names is in the build: the smoke test of a deploy asks for them
// after everything was published.
//
// The page is known by data-fills="map" in a museum with a land. A museum without one may have an outline map of its own under that name: it loads no
// script of the moving map, and its scripts are counted by `weight` like those of every page. For the page of the moving map alone the budget of the scripts is counted compressed, and `budgets.scripts` of
// museum.json, which counts plain bytes, passes over it (built.ts).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { TILES } from '../../site/kit/atlas.ts';
import { readHash } from '../../site/scripts/atlas.js';
import { lastZoomOf } from '../../site/scripts/basemap.js';
import { MOST_BYTES, type MapIndex, type MapPoint, type TileList } from '../../site/lib/map-points.ts';
import { ROOT, type Problem } from './lib.ts';

/** The most bytes of all scripts of the page of the map, each compressed by gzip at level 9. */
export const MAP_SCRIPTS = 75_000;
/** The scripts that belong to the page of the map alone. */
const MAP_ONLY = /<script\b[^>]*\ssrc="(\/assets\/(?:atlas|basemap|vendor\/leaflet|vendor\/pmtiles)\.js)(?:[?#][^"]*)?"/;
/** The script of the map that a page loads, or undefined. */
export const mapScriptOf = (html: string): string | undefined => MAP_ONLY.exec(html)?.[1];
export const isMapPage = (html: string): boolean => /<[a-z][^>]*\sdata-fills="map"/.test(html);
/**
 * What a page does that the page of the map alone may do, or undefined. A second page with data-fills="map" would stand outside both
 * budgets: `weight` passes over it, and `map` counts the scripts of the promised page. `land`: whether the museum has a land under a map. Without
 * one the name "map" is free for an outline map of the museum's own, and only a script of the moving map is out of place.
 */
export const mapPartOfPage = (html: string, land = true): string | undefined => { const script = mapScriptOf(html); return script ? `loads ${script}` : land && isMapPage(html) ? 'has data-fills="map"' : undefined; };

const ENTITIES: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&amp;': '&' };
const plain = (s: string): string => s.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
/** The words of a page as a visitor reads them. */
const textOf = (html: string): string => plain(html.replace(/<script\b[\s\S]*?<\/script>/g, '').replace(/<[^>]*>/g, '').replace(/&(?:lt|gt|quot|#39|nbsp|amp);/g, (m) => ENTITIES[m]!));

export type MapFacts = {
  /** The parsed site/promises.json. */
  promises: { atlas?: unknown; search?: unknown } | undefined;
  /** The parsed derived/tiles/tiles.json, or undefined for a museum without a land. */
  list: TileList | undefined;
  /** `notes` of ingest/maps.json. */
  notes: readonly string[];
  /** The bytes of a file of the build, by its address ("/map/index.json"), or undefined. */
  read: (path: string) => Buffer | undefined;
  /** True for the address of the page of a place or a monument. */
  isPlace: (url: string) => boolean;
  /** The scripts that the page of the map loads, with the ones that they import (`scriptsOf`). */
  scripts: readonly string[];
  /** The other pages that load a script of the map, or say that they are its page: their address and what they do. */
  others: readonly (readonly [page: string, does: string])[];
};

const promised = (atlas: unknown): { page: string; index: string } | undefined => {
  const a = atlas as { page?: unknown; index?: unknown } | null | undefined;
  return typeof a === 'object' && a && typeof a.page === 'string' && typeof a.index === 'string' && Object.keys(a).length === 2 ? { page: a.page, index: a.index } : undefined;
};
/** The address of the page of the map, as the museum promises it. */
export const mapPageOf = (promises: MapFacts['promises']): string | undefined => promised(promises?.atlas)?.page;

/** The bytes of the scripts, compressed one by one. */
export const packedBytes = (paths: readonly string[], read: MapFacts['read']): number => paths.reduce((n, p) => n + gzipSync(read(p) ?? Buffer.alloc(0), { level: 9 }).length, 0);

/** The points of one file, or what is wrong with it. */
function pointsFaults(file: string, read: MapFacts['read'], of?: { box: readonly number[]; group: string }): string[] {
  const body = read(file);
  if (!body) return [`the index names ${file}, which is not in the build`];
  const out: string[] = [];
  if (body.length > MOST_BYTES) out.push(`${file} has ${body.length} bytes; the most is ${MOST_BYTES}`);
  let rows: MapPoint[];
  try { rows = JSON.parse(body.toString('utf8')) as MapPoint[]; } catch { return [...out, `${file} cannot be read as JSON`]; }
  if (!Array.isArray(rows)) return [...out, `${file} holds no list of points`];
  for (const [lat, lon, id] of rows) {
    if (!read(`/${id}/index.html`)) out.push(`${file}: the point ${id} has no page in the build`);
    if (of && (lon < of.box[0]! || lat < of.box[1]! || lon > of.box[2]! || lat > of.box[3]!)) out.push(`${file}: the point ${id} lies outside the box that the index gives`);
  }
  const groups = new Set(rows.map((p) => p[4]));
  if (of && groups.size > 1) out.push(`${file} holds more than one group: ${[...groups].join(', ')}`);
  else if (of && groups.size && !groups.has(of.group)) out.push(`${file} holds the group "${[...groups][0]}", and the index says "${of.group}"`);
  return out;
}

/** What is wrong with the map of a museum. `html` is the page that `atlas` of the promises names, or undefined. */
export function mapFaults(html: string | undefined, o: MapFacts): string[] {
  const out: string[] = [];
  const PROMISES = 'site/promises.json';
  for (const file of Array.isArray(o.promises?.search) ? o.promises.search as string[] : []) if (!o.read(file)) out.push(`${PROMISES} promises the search file ${file}, which is not in the build: take the line out when the museum no longer writes it, or the deploy is red after it was published`);
  if (!o.list) {
    if (o.promises?.atlas !== false) out.push(`the museum has no land under a map (${TILES} is not there), so ${PROMISES} must say "atlas": false`);
    for (const [page, does] of o.others) out.push(`the page ${page} ${does}, and the museum has no map`);
    return out;
  }
  const atlas = promised(o.promises?.atlas);
  if (!atlas) return [...out, `the museum has a land under its map (${TILES}), so "atlas" of ${PROMISES} must be { "page": "/map/", "index": "/map/index.json" }: without it nobody asks whether the map loads`];
  for (const [page, does] of o.others) out.push(`the page ${page} ${does}: the moving map and its scripts stand on ${atlas.page} alone`);
  const names = o.list.archives.map((a) => a.name);
  if (html === undefined) out.push(`the page ${atlas.page}, which "atlas" of ${PROMISES} names, is not in the build`);
  else {
    if (!isMapPage(html)) out.push(`${atlas.page} has no element with data-fills="map" (mapPart of site/kit/atlas.ts)`);
    const between = (from: string, to: string): string => { const at = html.indexOf(from); return at < 0 ? '' : html.slice(at, html.indexOf(to, at) < 0 ? undefined : html.indexOf(to, at)); };
    if (!/<(?:img|svg)\b/.test(between('class="map-still"', 'id="map-moving"'))) out.push(`${atlas.page} has no still map: .map-still holds no <img> and no <svg>`);
    const text = textOf(html);
    if (!o.notes[0]) out.push('ingest/maps.json has no note: the first of "notes" is the sentence of the museum on borders');
    else if (!text.includes(plain(o.notes[0]))) out.push(`${atlas.page} does not say the first note of ingest/maps.json`);
    if (!o.list.credit) out.push(`${TILES} has no credit`);
    else if (!text.includes(plain(o.list.credit))) out.push(`${atlas.page} does not say the whole credit of ${TILES}`);
    for (const n of names) if (!html.includes(`"/tiles/${n}"`)) out.push(`${atlas.page} does not name the archive /tiles/${n}`);
    const links = [...between('class="map-lists"', 'id="map-list"').matchAll(/<a\b[^>]*\shref="(\/[^"#?]*)/g)].map((m) => m[1]!);
    if (!links.some(o.isPlace)) out.push(`${atlas.page} has no link to a place in .map-lists: without scripts the lists are the only way to the places`);
    const bytes = packedBytes(o.scripts, o.read);
    if (bytes > MAP_SCRIPTS) out.push(`the scripts of ${atlas.page} have ${bytes} bytes compressed; the most is ${MAP_SCRIPTS} (${o.scripts.join(', ')})`);
  }
  const body = o.read(atlas.index);
  if (!body) return [...out, `the index ${atlas.index}, which "atlas" of ${PROMISES} names, is not in the build`];
  let index: MapIndex;
  try { index = JSON.parse(body.toString('utf8')) as MapIndex; } catch { return [...out, `${atlas.index} cannot be read as JSON`]; }
  const tiles = [index.tiles?.light, index.tiles?.dark];
  for (const n of names) if (!tiles.includes(`/tiles/${n}`)) out.push(`${atlas.index} does not name the archive /tiles/${n}`);
  out.push(...pointsFaults(index.first, o.read));
  // The smoke test of a deploy asks for a point in this file, after everything was published; and the map would open on no place.
  if (/^\s*\[\s*\]\s*$/.test(o.read(index.first)?.toString('utf8') ?? '')) out.push(`${index.first} holds no point, so the map opens without a place and the smoke test of a deploy fails: give the best known places step 1 in the option "cut" of mapPart`);
  for (const f of index.files ?? []) out.push(...pointsFaults(f.file, o.read, f));
  return out;
}

/** The museum's own reader of an address, as its file of site/scripts/ exports it (the option `address` of mapPart). */
export type ReadAddress = (hash: string, index: MapIndex) => unknown;
/** The file of the museum's own reader that the page of the map names, or undefined. */
export const addressFileOf = (html: string): string | undefined => /<[a-z][^>]*\sdata-fills="map"[^>]*\sdata-address="([^"]+)"/.exec(html)?.[1];
/**
 * Asks of a fragment on the page of the map what the browser will ask: is it a view (`8/34.5/38.2`, `8/34.5/38.2/coast`), or a form that
 * the museum's own reader knows? Gives undefined for a right one, else what is wrong with it. A view must lie in the frame of the
 * index, and its zoom between 0 and `lastZoom`: the map would go to the nearest one that it has, and show another ground than the link says.
 */
export function viewFault(fragment: string, o: { index: MapIndex; readAddress: ReadAddress | null; lastZoom: number }): string | undefined {
  const asked = readHash(fragment, o.readAddress, o.index);
  if (!asked) return 'is no view of the map: neither <zoom>/<latitude>/<longitude>, with or without the id of a group, nor a form that the museum\'s own readAddress knows';
  if (!asked.view) return undefined;
  const [zoom, lat, lon] = asked.view;
  const [w, s, e, n] = o.index.frame;
  if (zoom < 0 || zoom > o.lastZoom) return `asks for the zoom ${zoom}, and the map has the zooms 0 to ${o.lastZoom}`;
  if (lat < s || lat > n || lon < w || lon > e) return `leads to ${lat}, ${lon}, outside the frame of the map (${o.index.frame.join(', ')})`;
  return undefined;
}
/** The last zoom of the map: `zooms` of ingest/maps.json gives the zooms of the archives (contracts/maps.md, section 9). */
export const lastZoom = (zooms: readonly number[] = json<{ zooms?: number[] }>('ingest/maps.json')?.zooms ?? [4, 12]): number => lastZoomOf({ maxZoom: zooms[1]! });

const json = <T>(file: string): T | undefined => (existsSync(join(ROOT, file)) ? JSON.parse(readFileSync(join(ROOT, file), 'utf8')) as T : undefined);
/** The facts of this museum that stand in no built file. */
export const mapSettings = (): Pick<MapFacts, 'promises' | 'list' | 'notes'> => ({
  promises: json('site/promises.json'), list: json<TileList>(TILES), notes: json<{ notes?: string[] }>('ingest/maps.json')?.notes ?? [],
});
export const mapProblems = (html: string | undefined, o: MapFacts): Problem[] => mapFaults(html, o).map((message) => ({ file: 'dist/map/', message }));
