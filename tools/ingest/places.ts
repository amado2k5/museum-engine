// The importer of places: units, towns, ancient cities, and the villages, rivers and mountains that something in the museum names. It runs
// first after `base`, because every other importer points to places. Its contract is contracts/places.md. The rules stand in
// lib/places-build.ts; this file reads the harvest through the gate, stops where something is missing, and hands the records over.
//
//   node tools/ingest/wikidata-compact.ts          first: the short lines of the items, in the work folder
//   museum ingest places --on <day>                or with --plan --plan-out <folder>
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { config, country } from '../lib/config.mjs';
import { ROOT, WORK } from '../lib/paths.ts';
import { museumSchema } from '../lib/schema.ts';
import { adminList, areaByItem } from '../lib/units.ts';
import type { Area } from '../../site/lib/store.ts';
import { firstDatedYear } from './lib/chronology.ts';
import { COMPACT_V, partLines, type CompactMeta } from './lib/compact.ts';
import { fixesFile } from './lib/fixes.ts';
import { Gate, type ImportRun } from './lib/gate.ts';
import { applyHeight, eligible, HEIGHTS, MODEL, readHeights } from './lib/heights.ts';
import { readCsv } from './lib/holders-read.ts';
import { inPolygon, nearestOnLine } from './lib/geo.ts';
import type { LatinEntry } from './lib/latin-names.ts';
import { keepRules, typesFile, verdict } from './lib/leftout.ts';
import { IM, imSettings, numbersOfPlaces, openCommit } from './lib/im-read.ts';
import { languageFaults, museumLanguages, PLACES, type NameLanguages } from './lib/names-in.ts';
import { buildPlaces, settingFaults, UNITS_OF_IRAQ, type ListedUnit, type OchaList, type OchaPair, type Outline, type PlaceSettings, type Pleiades, type PleiadesPlace, type ThurayyaPlace } from './lib/places-build.ts';
import { pointsByCode, tablesIn } from './lib/tables.ts';
import { tarEntries } from './lib/tar.ts';
import { needQualifiers, wdEntities, wdLabels } from './lib/wd.ts';
import type { Importer } from './run.ts';

const V = 1;
const PLEIADES = ['places/pleiades/pleiades-places-latest.csv.gz', 'places/pleiades/pleiades-names-latest.csv.gz'] as const;
const THURAYYA = 'places/al-thurayya/althurayya-master.tar.gz';
const THURAYYA_FILE = '/experimental/Data/places.geojson';
/** Towns of the world with the numbers of Wikidata and GeoNames. In the public domain. */
const NATURAL_EARTH = 'places/natural-earth/ne_10m_populated_places.zip';
const UNIT_FILES = ['governorate', 'district', 'subdistrict'].map((l) => `places/admin-divisions/open-admin-data/data/all-${l}.json`);
const MUST = 'index/must-not-miss/places-top-1000.json';
/** What the ground work was asked for: the importer never writes a line itself. */
const ASKED = 'no manifest line: asked of the ground work on 26 December 2026';

/** ingest/places.json, or a stop that names every fault. */
export function readSettings(text: string): PlaceSettings {
  if (!text) throw new Error(`the museum has no ${PLACES} (contracts/places.md, section 8)`);
  let s: PlaceSettings;
  try { s = JSON.parse(text) as PlaceSettings; } catch (e) { throw new Error(`${PLACES}: ${(e as Error).message}`); }
  const faults = [...settingFaults(s), ...languageFaults(s?.name_languages, museumLanguages())];
  if (faults.length) throw new Error(`${PLACES}:\n  ${faults.join('\n  ')}`);
  return s;
}

type Files = { parts: string[]; must: string; gazetteer?: string; joined?: string; pleiades: string[]; thurayya?: string; units: string[]; ocha: [string, string][]; towns?: string };
const lined = (run: ImportRun, path: string): boolean => run.harvest.find(path) !== undefined || run.harvest.isWithdrawn(path);
/** The files that the step reads in this harvest. A gazetteer that the harvest does not have is not asked for; the lists under index/ are. */
function filesOf(run: ImportRun, set: PlaceSettings): Files {
  const slug = country().slug as string;
  const there = (p: string): boolean => lined(run, p) || run.harvest.parts.some((h) => existsSync(join(h.raw, p)));
  const [gazetteer, joined] = [`index/gazetteer/${slug}-places.jsonl`, `index/gazetteer/${slug}-coordinates-joined.jsonl`];
  return {
    parts: [...partLines(run.harvest).keys()], must: MUST,
    ...(there(gazetteer) ? { gazetteer } : {}), ...(there(joined) || set.ocha ? { joined } : {}),
    pleiades: PLEIADES.filter((p) => lined(run, p)), ...(lined(run, THURAYYA) ? { thurayya: THURAYYA } : {}),
    ...(lined(run, NATURAL_EARTH) ? { towns: NATURAL_EARTH } : {}),
    units: set.units === UNITS_OF_IRAQ ? UNIT_FILES : [], ocha: Object.entries(set.ocha ?? {}),
  };
}
const all = (f: Files): string[] => [...f.parts, f.must, f.gazetteer, f.joined, ...f.pleiades, f.thurayya, f.towns, ...f.units, ...f.ocha.map(([, p]) => p)].filter((p): p is string => p !== undefined);

/** Stops when the compact file is not made of the parts of today: a record would rest on a line that did not give it. */
export function freshCompact(parts: readonly (readonly [path: string, sha256: string])[], languages: NameLanguages, needTurkish = false): void {
  const file = join(WORK, 'wd', 'compact.meta.json');
  const stop = (why: string): never => { throw new Error(`${join(WORK, 'wd', 'compact.jsonl')} ${why}. Run "node tools/ingest/wikidata-compact.ts" first, with the same MUSEUM_ROOT, MUSEUM_RAW and MUSEUM_WORK`); };
  if (!existsSync(file) || !existsSync(join(WORK, 'wd', 'compact.jsonl'))) stop('is not there');
  const meta = JSON.parse(readFileSync(file, 'utf8')) as CompactMeta;
  if (needTurkish && !meta.turkish_sitelinks) stop('does not include Turkish article links');
  if (meta.v !== COMPACT_V) stop('was made by another version of the tool');
  if (JSON.stringify(meta.name_languages) !== JSON.stringify(languages)) stop('was made for other languages ("name_languages")');
  const of = new Map(meta.parts.map((p) => [p.path, p.sha256]));
  const other = parts.filter(([p, sha256]) => of.get(p) !== sha256.toLowerCase());
  if (other.length) stop(`was not made of ${other.length} part file(s) of today, the first ${other[0]![0]}`);
  needQualifiers(['P580', 'P582', 'P585', 'P518']);
}

type Shape = { type: string; coordinates: unknown };
/** The outline of the country: the shapes of its units (contracts/maps.md, section 6), when the museum has them. */
export function outlineOf(root: string = ROOT, levels: readonly string[] = (adminList().levels ?? []).map((l) => l.kind)): Outline | undefined {
  const dir = join(root, 'schema', 'geo');
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir).filter((f) => /^units-[a-z0-9-]+\.json$/.test(f)).sort();
  const file = levels.map((l) => `units-${l}.json`).find((f) => files.includes(f)) ?? files[0];
  if (!file) return undefined;
  const read = JSON.parse(readFileSync(join(dir, file), 'utf8')) as { features?: { geometry: Shape }[] };
  if (!Array.isArray(read.features)) throw new Error(`schema/geo/${file} has no "features": the outline of the country cannot be read from it`);
  type Ring = [number, number][];
  const polygons = read.features.flatMap(({ geometry: g }) => (g.type === 'MultiPolygon' ? g.coordinates as Ring[][] : g.type === 'Polygon' ? [g.coordinates as Ring[]] : []));
  if (!polygons.length) return undefined;
  const inside = (lat: number, lon: number): boolean => polygons.some((p) => inPolygon(lat, lon, p));
  return { inside, away: (lat, lon) => (inside(lat, lon) ? 0 : Math.min(...polygons.map((p) => nearestOnLine(lat, lon, p[0]!).km))) };
}

/** Rows of a list, each a line of JSON. */
const rowsOf = <T>(bytes: Buffer): T[] => bytes.toString('utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as T);
const point = (lat: unknown, lon: unknown): [number, number] | undefined => { const p = [lat, lon].map((x) => (typeof x === 'string' && !x.trim() ? NaN : Number(x))); return p.every(Number.isFinite) && Math.abs(p[0]!) <= 90 && Math.abs(p[1]!) <= 180 ? [Math.round(p[0]! * 1e5) / 1e5, Math.round(p[1]! * 1e5) / 1e5] : undefined; };

/** The two files of Pleiades. Pure. */
export function readPleiades(places: string, names: string, lines: string[]): Pleiades {
  const out = new Map<string, PleiadesPlace>();
  for (const r of readCsv(places)) {
    const geo = r.reprLat && r.reprLong ? point(r.reprLat, r.reprLong) : undefined;
    out.set(r.id!, { id: r.id!, title: r.title ?? '', types: (r.featureTypes ?? '').split(',').map((s) => s.trim()).filter(Boolean), precision: r.locationPrecision ?? '', ...(geo ? { geo } : {}), periods: r.timePeriodsKeys ?? '', ...(r.description ? { description: r.description } : {}) });
  }
  const of = new Map<string, { attested: { t: string; lang: string }[]; latin: string[] }>();
  for (const r of readCsv(names)) {
    const id = (r.pid ?? '').replace(/^\/places\//, '');
    const row = of.get(id) ?? { attested: [], latin: [] };
    const t = (r.nameAttested ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
    if (t && r.nameLanguage) row.attested.push({ t, lang: r.nameLanguage });
    row.latin.push(...(r.nameTransliterated ?? '').split(',').map((s) => s.trim()).filter(Boolean));
    of.set(id, row);
  }
  return { places: out, names: of, lines };
}
/** The places of al-Thurayya that have an Arabic name and a position. Pure. */
export function readThurayya(text: string): ThurayyaPlace[] {
  const { features } = JSON.parse(text) as { features: { properties?: { cornuData?: Record<string, string> } }[] };
  return features.flatMap(({ properties }) => {
    const c = properties?.cornuData, geo = c && point(c.coord_lat, c.coord_lon);
    return c?.cornu_URI && c.toponym_arabic && geo ? [{ id: c.cornu_URI, ar: c.toponym_arabic, latin: c.toponym_translit ?? '', geo, ...(c.toponym_search ? { plain: c.toponym_search } : {}), ...(c.top_type_hom ? { type: c.top_type_hom } : {}) }] : [];
  });
}
type Listed = { id: string; level: number; name: { local?: string; en?: string }; parent: { id: string } | null; geo?: { lat?: string; lon?: string } };
/** The towns of Natural Earth that have a number of Wikidata or GeoNames, with their English names. Pure. */
export function readTowns(tables: readonly string[][][], path: string): LatinEntry[] {
  return tables.flatMap(([head = [], ...rows]) => {
    const [english, name, item, geonames] = ['NAME_EN', 'NAME', 'WIKIDATAID', 'GEONAMESID'].map((k) => head.indexOf(k)) as [number, number, number, number];
    return rows.flatMap((r) => {
      const t = r[english] || r[name], q = /^Q[1-9]\d*$/.exec(r[item] ?? '')?.[0], g = /^[1-9]\d*(?=\.0*$|$)/.exec(r[geonames] ?? '')?.[0];
      return t && (q || g) ? [{ source: 'source/natural-earth', id: q ?? g!, path, t, numbers: { ...(q ? { wikidata: q } : {}), ...(g ? { geonames: g } : {}) } }] : [];
    });
  });
}

export const importer: Importer = {
  v: V,
  inputs({ run, fileText }) {
    const text = fileText(PLACES);
    const set = readSettings(text);
    const geo = join(ROOT, 'schema', 'geo');
    const im = fileText(IM);
    return [text, fileText(HEIGHTS), ...(im ? [IM, im] : []), fileText('museum.json'), String(COMPACT_V), ...(existsSync(geo) ? readdirSync(geo).filter((f) => /^units-.*\.json$/.test(f)).sort().map((f) => fileText(`schema/geo/${f}`)) : []),
      ...all(filesOf(run, set)).map((p) => {
        const found = run.harvest.find(p);
        return found ? JSON.stringify({ ...found.line, timestamp_utc: undefined, finished: found.state === 'finished' }) : `${p} ${run.harvest.isWithdrawn(p) ? 'withdrawn' : 'none'}`;
      })];
  },
  async run(run, step) {
    const set = readSettings(readFileSync(join(ROOT, PLACES), 'utf8'));
    const files = filesOf(run, set);
    const gate = new Gate(run, { by: 'ingest/places', v: V, step: step.name, shard: 'places', whole: true });

    // What the step needs is asked before anything is read.
    for (const p of [files.must, files.gazetteer, files.joined]) if (p && !run.harvest.find(p)) throw new Error(`${p}: ${run.harvest.isWithdrawn(p) ? 'its manifest line is withdrawn' : ASKED}`);
    if (!files.parts.length) throw new Error('no part file of Wikidata has a line in the manifests of the harvest');
    gate.want(all(files));
    for (const p of [files.must, files.gazetteer, files.joined]) if (p && gate.stateOf(p).state !== 'live') throw new Error(`${p}: its file cannot be read today (${gate.stateOf(p).state})`);
    const areas = museumSchema<{ areas?: Area[] }>('areas', {}).areas ?? [];
    const admin = adminList();
    const table = areaByItem(areas, admin);
    const unitKeys = new Map((admin.units ?? []).map((unit) => [unit.item, unit.unit]));
    freshCompact(files.parts.filter((p) => gate.usable(p)).map((p) => [p, gate.line(p).sha256]), set.name_languages);
    const ochaSource = `source/ocha-${country().slug as string}`;
    // The numbers of the places that islam.museum has published: the museum's own record gets the link (contracts/im.md, section 4).
    const im = imSettings();
    const needed = ['source/wikidata', ...(im ? ['source/islam-museum'] : []), ...(files.pleiades.length ? ['source/pleiades'] : []), ...(files.thurayya ? ['source/al-thurayya'] : []), ...(files.units.length ? [`source/${UNITS_OF_IRAQ}`] : []), ...(files.towns ? ['source/natural-earth'] : []), ...(files.ocha.length ? [ochaSource] : [])];
    const lacking = needed.filter((id) => !run.record(id));
    if (lacking.length) throw new Error(`schema/sources.json has no ${lacking.join(', ')}: a record names it as its source`);

    /** The bytes of a file that is there today. */
    const read = (p: string): Buffer | undefined => (gate.usable(p) ? gate.look(p) : undefined);
    const packed = (p: string): string | undefined => { const b = read(p); return b && gunzipSync(b).toString('utf8'); };
    const list = (p: string): Buffer => { const b = read(p); if (!b) throw new Error(`${p}: its file is not that of its line`); return b; };
    const must = JSON.parse(list(files.must).toString('utf8')) as { id: string }[];
    const gazetteer = files.gazetteer ? new Set(rowsOf<{ id?: string; sources?: { wikidata?: string } }>(list(files.gazetteer)).flatMap((r) => r.sources?.wikidata ?? /^wd:(Q\d+)$/.exec(r.id ?? '')?.[1] ?? [])) : undefined;
    const pairs = files.joined ? rowsOf<Record<string, unknown>>(list(files.joined)).map((r): OchaPair => ({ item: String(r.wikidata), list: String(r.coord_source), code: String(r.coord_source_id), match: String(r.match), candidates: Number(r.candidates_in_unit), inside: r.inside_unit_polygon === true })) : undefined;
    const [p1, p2] = files.pleiades.length === 2 ? files.pleiades.map(packed) : [];
    const pleiades = p1 && p2 ? readPleiades(p1, p2, files.pleiades) : undefined;
    const archive = files.thurayya && read(files.thurayya);
    let map: Buffer | undefined;
    if (archive) for await (const e of tarEntries(archive, (name) => name.endsWith(THURAYYA_FILE))) map ??= e.data;
    if (archive && !map) throw new Error(`${files.thurayya}: it holds no file …${THURAYYA_FILE}`);
    const units = files.units.length ? files.units.flatMap((f) => { const b = read(f); return b ? (JSON.parse(b.toString('utf8')) as Listed[]).map((u): ListedUnit => ({ id: u.id, level: u.level, ar: u.name.local ?? '', en: u.name.en ?? '', parent: u.parent?.id ?? null, file: f, ...((g) => (g ? { geo: g } : {}))(point(u.geo?.lat, u.geo?.lon)) })) : []; }) : undefined;
    const ocha = new Map<string, OchaList>();
    for (const [name, path] of files.ocha) {
      const bytes = read(path);
      if (bytes) ocha.set(name, { path, source: ochaSource, points: pointsByCode(tablesIn(path, bytes), new Set((pairs ?? []).filter((p) => p.list === name).map((p) => p.code))) });
    }

    // An item of a part that is withdrawn or blocked today is no item of this run.
    const open = new Map(files.parts.map((p) => [p, gate.usable(p)]));
    const entities = function* () { for (const e of wdEntities()) if (e.f && open.get(e.f)) yield e; };
    const labels = wdLabels();
    const rules = keepRules(labels, entities());
    const frame = (config() as { map?: { frame?: number[] } }).map?.frame;
    const outline = outlineOf();
    const built = buildPlaces({
      selected: run.selectedPlaces(),
      country: country().wikidata as string, settings: set, entities, verdict: (e) => verdict(e, rules), labels,
      areas, table, unitItems: new Set((admin.units ?? []).flatMap((u) => u.item ?? [])), rels: fixesFile().rels ?? [], relabel: fixesFile().labels ?? [],
      out: new Map((typesFile().out ?? []).map((r) => [r[0]!, r[2] ?? ''])),
      firstDatedYear: firstDatedYear(), harvested: files.parts.filter((p) => open.get(p)).map((p) => gate.dayOf(p)).sort().at(-1) ?? '',
      dayOf: (p) => gate.dayOf(p), urlOf: (p) => gate.line(p).source_url, mint: (slugs, keys) => gate.registry.mint('place', slugs, keys),
      mustNotMiss: must.map((r) => r.id), ...(gazetteer ? { gazetteer } : {}), ...(frame ? { frame } : {}), ...(outline ? { outline } : {}),
      ...(pleiades ? { pleiades } : {}), ...(im ? { im: { commit: im.commit, of: numbersOfPlaces(openCommit(im.commit).records()) } } : {}), ...(map ? { thurayya: { places: readThurayya(map.toString('utf8')), path: files.thurayya! } } : {}), ...(units ? { units } : {}), ...(pairs ? { pairs } : {}), ocha,
      ...(files.towns ? { latin: () => { const b = read(files.towns!); return b ? readTowns(tablesIn(files.towns!, b), files.towns!) : []; } } : {}),
    });
    const heights = existsSync(join(ROOT, HEIGHTS)) ? readHeights(readFileSync(join(ROOT, HEIGHTS), 'utf8')) : new Map();
    const differences: string[] = [];
    let measured = 0, sourced = 0, excluded = 0, absent = 0;
    const unsaid = [...new Set(built.places.flatMap((p) => p.rec.src.map((s) => s.id)))].filter((id) => !run.record(id));
    if (unsaid.length) throw new Error(`schema/sources.json has no ${unsaid.join(', ')}: a record names it as its source`);
    for (const h of built.held) run.caught(step.name, h.item, h.caught);
    const selected: string[] = [];
    for (const p of built.places) {
      if (p.caught.length) run.caught(step.name, p.item ?? p.rec.id, p.caught);
      // The registry already assigned the selected place's address to all incoming edges.
      // Its own step still publishes the curated record, even when that step runs later.
      const existing = run.record(p.rec.id);
      if (existing?.prov.by.startsWith('ingest/selected-') && p.item && existing.ext?.wikidata === p.item) {
        const reason = existing.rel?.some(([key]) => key === 'in_area') ? '' : '; its selected record gives its own position and no in_area relation';
        selected.push(`${p.item}: ${existing.id}${reason}`);
        continue;
      }
      const unit = p.item && unitKeys.get(p.item);
      if (unit && admin.unit_key === 'unit') p.rec.x = { ...p.rec.x, unit };
      if (eligible(p.rec) && p.rec.x?.sourced_elevation) sourced++;
      if (heights.has(p.rec.id)) {
        const difference = applyHeight(p.rec, heights.get(p.rec.id)!);
        if (difference) differences.push(difference);
        if (!p.rec.x?.sourced_elevation) p.lines.push([]);
        measured++;
      } else if (eligible(p.rec)) absent++;
      else excluded++;
      gate.add(p.rec, { lines: p.lines, raw: p.raw });
    }
    if (heights.size) {
      if (!run.record(MODEL)) throw new Error('schema/sources.json needs the height model source');
      built.report.set('Height model', [measured + ' read', sourced + ' with a sourced number at Wikidata', excluded + ' excluded', absent + ' without a square']);
      built.report.set('Differences of more than 100 metres', differences);
    }
    if (selected.length) built.report.set('Places already in a selected list', selected.sort());
    const result = gate.finish();
    run.report('places.md', 'Places: what came in, and what a person must look at', 'Written by the importer of places (contracts/places.md, section 9). A name in it is as the source writes it.', built.report);
    run.report('places-without-a-label.md', 'Places without a published name in Latin letters', 'Written by the importer of places (contracts/places.md, section 3.8). Each place passes the floor and has no record, because no source of the harvest gives it a name in Latin letters. After the first line each row is one line of JSON, for a tool. Cities come first, then units.', new Map([['', built.unnamed.length ? [`${built.unnamed.length} places`, ...built.unnamed] : []]]));
    return [result];
  },
};
