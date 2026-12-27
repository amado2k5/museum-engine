// The moving map (decision E30; contracts/maps.md, section 6a). `mapPart` gives the template of the page /map/ its element, its
// scripts and its styles, and writes the index, the points, the lines of the overlays and the scripts into the build.
//
// The page is whole without the moving map: the museum's still map and its lists stand in it, and everything else that a visitor may
// need (the switches, the notes, the credit) is printed here and made by no script. A museum without derived/tiles/tiles.json gets the
// still map, the notes and the lists, and no file of the moving map.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE, ROOT } from '../../tools/lib/paths.ts';
import { fromOpenStreetMap } from '../../tools/lib/osm-source.ts';
import { schema } from '../../tools/lib/schema.ts';
import { squeezeCss, vendorFile } from '../lib/assets.ts';
import { h, raw, type Raw } from '../lib/html.ts';
import { cutPoints, LEFT, mapIndex, type Frame, type MapCut, type TileList } from '../lib/map-points.ts';
import type { R } from '../lib/store.ts';
import { t } from '../lib/strings.ts';
import type { Ctx } from './museum.ts';

export type { MapCut } from '../lib/map-points.ts';
export type MapOptions = {
  /** The still map: a picture or a drawing with its own text for people who do not see it. */
  still: Raw;
  /** The museum's lists of its places, whole, as links. */
  lists: Raw;
  /** In the order of the switches. */
  groups: readonly { id: string; label: string }[];
  /** The file, the group, the step and the rank of a record. null: no point, the place stands in the lists alone. */
  cut: (r: R) => MapCut | null;
  /** A file of site/scripts/ that reads the museum's own form of an address. */
  address?: string;
};
export type MapParts = { part: Raw; scripts: Raw; styles: readonly string[]; moving: boolean };

/** Where the land of a museum is listed. This path and no other. */
export const TILES = 'derived/tiles/tiles.json';
/** The licences of Leaflet, PMTiles and fflate. The museum's page on licences links to it when `hasMap()` is true. */
export const MAP_LICENCES = '/assets/vendor/licences.txt';
/** True when the museum has a land under its map. */
export const hasMap = (root: string = ROOT): boolean => existsSync(join(root, TILES));

const VENDOR = [['leaflet.js', 'leaflet/dist/leaflet.js'], ['pmtiles.js', 'pmtiles/dist/pmtiles.js'], ['leaflet.css', 'leaflet/dist/leaflet.css']] as const;
const KEYS = ['in', 'out', 'north', 'south', 'west', 'east', 'whole'] as const;
/** The words that the script says itself. The same list stands in site/scripts/atlas.js. */
export const SCRIPT_WORDS = ['wait', 'off', 'loading', 'part-off', 'land-off', 'lines-off', 'count', 'count-most', 'none', 'close'] as const;
const OSM = '© OpenStreetMap contributors';
/** The most bytes of the file of one overlay. */
const MOST_LINES = 500_000;

type Settings = { notes?: string[]; no_points?: string[]; overlays?: { name: string }[]; /** The museum's map order asks for the lines of its roads (contracts/routes.md, section 3.5). */ routes?: { asked_in: string; secondary?: boolean } };
type Overlay = { name: string; date: string | number; source: string; licence: string; credit?: string; note?: string; lines: { type: string; coordinates: unknown[] } };
const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;

/** A credit with the link that the licence of OpenStreetMap asks for. */
const credited = (text: string): Raw => h`${text.split(OSM).map((x, i) => h`${i ? h`<a href="https://www.openstreetmap.org/copyright" rel="external">${OSM}</a>` : ''}${x}`)}`;

/** One overlay of the museum. A line without its source and its date is drawn on no map, and OpenStreetMap is no source for a border. */
function overlay(root: string, name: string): Overlay & { file: string; body: string } {
  const from = `derived/geo/overlays/${name}.json`;
  const stop = (why: string): never => { throw new Error(`the map: the overlay ${from} ${why}`); };
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error(`the map: ingest/maps.json names the overlay "${name}": a name has small letters, digits and dashes`);
  if (!existsSync(join(root, from))) stop('is named in ingest/maps.json and is not there');
  const o = readJson<Overlay>(join(root, from));
  for (const key of ['name', 'date', 'source', 'licence', 'lines'] as const) if (!o[key]) stop(`has no "${key}"`);
  if (fromOpenStreetMap(o.licence, o.source, o.credit)) stop('names OpenStreetMap as its source: it draws a border by who controls the ground (decision E30)');
  if (o.lines.type !== 'MultiLineString' || !Array.isArray(o.lines.coordinates)) stop('has "lines" that are no MultiLineString');
  const { date, source, licence, credit = `${o.source}, ${o.licence}`, note, lines } = o;
  const label = o.name.includes(String(date)) ? o.name : `${o.name}, ${date}`;
  const body = `${JSON.stringify({ v: 1, name: label, date, source, licence, credit, lines })}\n`;
  if (Buffer.byteLength(body) > MOST_LINES) stop(`has ${Buffer.byteLength(body)} bytes; the most is ${MOST_LINES}`);
  return { name: label, date, source, licence, credit, ...(note ? { note } : {}), lines, file: `/map/lines/${name}.json`, body };
}

type RouteLines = { source: string; licence: string; credit: string; features: { properties: { certainty: string; route?: string }; geometry: { coordinates: unknown[] } }[] };
/** The lines of the roads, from derived/geo/routes.geojson (tools/maps/route-lines.ts). A line that is not certain is drawn broken. */
function roads(root: string, asked: NonNullable<Settings['routes']>, sources: readonly { id: string; label: string }[]) {
  const from = 'derived/geo/routes.geojson';
  if (typeof asked.asked_in !== 'string' || !asked.asked_in.trim()) throw new Error('the map: "routes" of ingest/maps.json says where the museum asks for the lines ("asked_in")');
  if (!existsSync(join(root, from))) throw new Error(`the map: ingest/maps.json asks for the lines of the roads, and ${from} is not there (node tools/maps/route-lines.ts)`);
  const { source, licence, credit, features } = readJson<RouteLines>(join(root, from));
  if (!source || !licence || !credit || !Array.isArray(features)) throw new Error(`the map: ${from} has no "source", "licence", "credit" or "features"`);
  const drawn = features.filter((f) => f.properties.route !== undefined || asked.secondary);
  const linesOf = (certain: boolean) => ({ type: 'MultiLineString', coordinates: drawn.filter((f) => (f.properties.certainty === 'certain') === certain).map((f) => f.geometry.coordinates) });
  const name = t('map.routes'), label = sources.find((s) => s.id === source)?.label ?? source;
  const body = `${JSON.stringify({ v: 1, name, source: label, licence, credit, lines: linesOf(true), broken: linesOf(false) })}\n`;
  if (Buffer.byteLength(body) > MOST_LINES) throw new Error(`the map: the lines of the roads have ${Buffer.byteLength(body)} bytes; the most is ${MOST_LINES}`);
  return { name, source: label, licence, credit, note: undefined as string | undefined, file: '/map/lines/routes.json', body };
}

/** `no_points` of ingest/maps.json. A row that names nothing would leave a place on the map that must not be there. */
function noPointsOf(rows: readonly string[]): readonly string[] {
  const kinds = new Set(Object.values(schema('kinds').kinds as Record<string, object>).flatMap((x) => Object.keys(x)));
  const flags = schema('flags').flags as Record<string, unknown>;
  for (const row of rows) {
    const [, what, id] = /^(kind|flag):(.+)$/.exec(row) ?? [];
    if (!id || (what === 'kind' ? !kinds.has(id) : !(id in flags))) throw new Error(`the map: "no_points" of ingest/maps.json has the row "${row}", which names no kind and no flag of the museum ("kind:<kind>" or "flag:<flag>")`);
  }
  return rows;
}

export const mapPart = (ctx: Ctx, o: MapOptions): MapParts => mapPartOf(ROOT, ctx, o);

/** The same for the museum in the folder `root`. */
export function mapPartOf(root: string, ctx: Pick<Ctx, 'config' | 'out' | 'count' | 'records' | 'museum'>, o: MapOptions): MapParts {
  const settings = join(root, 'ingest', 'maps.json');
  const { notes = [], no_points = [], overlays = [], routes } = existsSync(settings) ? readJson<Settings>(settings) : {};
  const said = notes.length ? h`<div class="map-notes">${notes.map((n) => h`<p>${n}</p>`)}</div>` : '';
  const lists = h`<div class="map-lists">${o.lists}</div>`;
  if (!hasMap(root)) return { part: h`<div class="map-part"><div class="map-room"><div class="map-still">${o.still}</div></div>${said}${lists}</div>`, scripts: raw(''), styles: [], moving: false };

  const styles = join(root, 'site', 'map-styles.json');
  if (!existsSync(styles)) throw new Error('the map: the museum has a land and no site/map-styles.json, which gives the colour of the points and of the ground');
  const { light, dark } = readJson<Record<'light' | 'dark', { point: string; background: string }>>(styles);
  if (o.address !== undefined && !existsSync(join(ctx.museum.site ?? join(root, 'site'), 'scripts', o.address))) throw new Error(`the map: the option "address" names ${o.address}, which is not in site/scripts/`);

  const list = readJson<TileList>(join(root, TILES));
  const lines = [...overlays.map((x) => overlay(root, x.name)), ...(routes ? [roads(root, routes, ctx.records('source'))] : [])];
  const cut = cutPoints([...ctx.records('place'), ...ctx.records('monument')], { noPoints: noPointsOf(no_points), cut: o.cut, groups: o.groups });
  const index = mapIndex({ frame: ctx.config.map.frame as Frame, list, cut, notes, credits: lines.map((x) => x.credit!) });

  const { out } = ctx;
  out.write('map/index.json', `${JSON.stringify(index)}\n`);
  for (const f of [cut.first, ...cut.files, ...lines]) out.write(f.file.slice(1), f.body);
  for (const [to, from] of VENDOR) out.write(`assets/vendor/${to}`, vendorFile(from));
  for (const f of ['atlas.js', 'basemap.js']) out.write(`assets/${f}`, readFileSync(join(ENGINE, 'site', 'scripts', f)));
  out.write('assets/atlas.css', squeezeCss(readFileSync(join(ENGINE, 'site', 'kit', 'atlas.css'), 'utf8')));
  out.write(MAP_LICENCES.slice(1), readFileSync(join(ENGINE, 'site', 'kit', 'map-licences.txt')));
  ctx.count('map: points', cut.points);
  ctx.count('map: files of points', cut.files.length + 1);
  for (const why of LEFT) ctx.count(`map: left out, ${why}`, cut.left[why]);

  const words = JSON.stringify(Object.fromEntries(SCRIPT_WORDS.map((w) => [w, t(`map.${w}`)])));
  const address = o.address === undefined ? undefined : `/assets/${o.address}`;
  const part = h`<div class="map-part" id="map-part" data-fills="map" data-v="1" data-index="/map/index.json" data-tiles-light="${index.tiles.light}" data-tiles-dark="${index.tiles.dark}" data-point-light="${light.point}" data-point-dark="${dark.point}" data-ground-light="${light.background}" data-ground-dark="${dark.background}" data-words="${words}"${address ? h` data-address="${address}"` : ''}>
<a class="map-to-list" href="#map-list" hidden>${t('map.to-list')}</a>
<div class="map-room">
<div class="map-still">${o.still}</div>
<div class="map-moving" id="map-moving" tabindex="0" role="group" aria-label="${t('map.label')}" hidden></div>
<div class="map-keys" role="group" aria-label="${t('map.keys')}" hidden>${KEYS.map((k) => h`<button type="button" data-act="${k}">${t(`map.${k}`)}</button>`)}</div>
<div class="map-card" id="map-card" hidden></div>
</div>
<p class="map-status" id="map-status" role="status"></p>
${index.groups.length ? h`<fieldset class="map-switches" id="map-groups" hidden><legend>${t('map.groups')}</legend>${index.groups.map((g) => h`<label><input type="checkbox" autocomplete="off" checked data-group="${g.id}"> ${g.label}</label> `)}</fieldset>` : ''}
${lines.length ? h`<fieldset class="map-switches" id="map-lines" hidden><legend>${t('map.lines')}</legend>${lines.map((x) => h`<label><input type="checkbox" autocomplete="off" data-lines="${x.file}"> ${x.name}</label> <span>${x.source}, ${x.licence}.${x.note ? ` ${x.note}` : ''}</span> `)}</fieldset>` : ''}
${said}
<p class="map-credit">${t('map.credit')} ${credited(index.credits)}</p>
${lists}
<div class="map-list" id="map-list" tabindex="-1" role="group" aria-label="${t('map.list')}"></div>
</div>`;
  return {
    part,
    scripts: h`<script defer src="/assets/vendor/leaflet.js"></script>
<script defer src="/assets/vendor/pmtiles.js"></script>
${address ? h`<script type="module" src="${address}"></script>\n` : ''}<script type="module" src="/assets/basemap.js"></script>
<script type="module" src="/assets/atlas.js"></script>`,
    styles: ['/assets/vendor/leaflet.css', '/assets/atlas.css'],
    moving: true,
  };
}
