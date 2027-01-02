// The importer of routes (contracts/routes.md): the main Roman roads of Itiner-e, each with its stops in order. The rules of the line, the date
// and the certainty stand in lib/road.ts; this file reads the harvest through the gate, joins the stops and hands the records over.
// al-Thurayya and every other source of roads are not asked for: nothing of them is read.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { country } from '../lib/config.mjs';
import { ROOT } from '../lib/paths.ts';
import { Gate, type ImportRun } from './lib/gate.ts';
import { certaintyOf, dateOf, literatureOf, mainRoads, readSegments, roadLabel, roadOf, shareIn, type RoadStop, type Segment } from './lib/road.ts';
import { slugify } from './lib/slug.ts';
import type { Fact, Rec, Stop } from './lib/types.ts';
import type { Importer } from './run.ts';

const V = 2;
const BY = 'ingest/routes';
export const ROUTES = 'ingest/routes.json';
const SOURCE = 'source/itiner-e';
export const segmentsFile = (slug: string): string => `datasets/itiner-e/route-segments-${slug}.ndjson`;

export type RouteSettings = { v: 1; about?: string; near_km: number; gap_km: number; min_stops: number; to: Record<string, string>; sentences?: Record<string, string> };

/** ingest/routes.json, or a stop that names every fault. */
export function readSettings(text: string): RouteSettings {
  if (!text) throw new Error(`the museum has no ${ROUTES} (contracts/routes.md, section 9)`);
  let s: RouteSettings;
  try { s = JSON.parse(text) as RouteSettings; } catch (e) { throw new Error(`${ROUTES}: ${(e as Error).message}`); }
  const faults = Object.keys(s).filter((k) => !['v', 'about', 'near_km', 'gap_km', 'min_stops', 'to', 'sentences'].includes(k)).map((k) => `"${k}" is no setting`);
  if (s.v !== 1) faults.push('"v" is 1');
  for (const k of ['near_km', 'gap_km'] as const) if (!(typeof s[k] === 'number' && s[k] > 0)) faults.push(`"${k}" is a number of kilometres`);
  if (!(Number.isInteger(s.min_stops) && s.min_stops >= 2)) faults.push('"min_stops" is 2 or more');
  if (!s.to || typeof s.to !== 'object' || Array.isArray(s.to) || Object.values(s.to).some((v) => typeof v !== 'string')) faults.push('"to" gives for the name of a road the slug of a museum');
  if (s.sentences !== undefined && (!s.sentences || typeof s.sentences !== 'object' || Array.isArray(s.sentences)
    || Object.entries(s.sentences).some(([name, sentence]) => !name.trim() || typeof sentence !== 'string' || !sentence.trim()))) {
    faults.push('"sentences" gives a non-empty description for each named road');
  }
  if (faults.length) throw new Error(`${ROUTES}:\n  ${faults.join('\n  ')}`);
  return s;
}

const round = (x: number): number => Math.round(x * 1e5) / 1e5;

/** The id of a road: the one that it had, when one of its segments is still in it; else one for its name. */
function idOf(gate: Gate, run: ImportRun, name: string, segments: readonly Segment[]): string {
  const keys = segments.map((s) => s.id).sort((a, b) => a - b).map((n) => `itiner-e:${n}`);
  const slug = slugify(name);
  // The segment with the smallest id names the road. When it is gone, the road is still the road that stood at this address.
  const old = slug ? run.record(`route/${slug}`) : undefined;
  const same = old?.prov.by === BY && (old.x?.segments as number[] | undefined)?.some((n) => segments.some((s) => s.id === n));
  if (same) { gate.registry.claim(old.id, keys.slice(0, 1)); return old.id; }
  return gate.registry.mint('route', [slug, `road-${keys[0]!.slice('itiner-e:'.length)}`], keys);
}

/** The stops of a record: a place of the museum where its number joins one, else a named point. A name alone joins nothing. */
function stopsOf(gate: Gate, id: string, stops: readonly RoadStop[], path: string, missing: Map<string, { name: string; roads: Set<string> }>): { stops: Stop[]; joined: number; points: number } {
  const out: Stop[] = [];
  let joined = 0, points = 0;
  for (const s of stops) {
    const place = gate.registry.lookup([`pleiades:${s.id}`]) && gate.join(`\`${id}\`, a stop`, { name: s.name, ext: { pleiades: { id: s.id, line: path } } }, ['place', 'monument']);
    if (place) {
      if (out.at(-1)?.id !== place) { out.push({ id: place, s: 0 }); joined++; }
      continue;
    }
    out.push({ t: s.name.split('/')[0]!.trim() || s.name, geo: [round(s.geo[1]), round(s.geo[0])], s: 0 });
    points++;
    const of = missing.get(s.id) ?? { name: s.name, roads: new Set<string>() };
    missing.set(s.id, of);
    of.roads.add(id);
  }
  return { stops: out, joined, points };
}

export const importer: Importer = {
  v: V,
  inputs({ run, fileText }) {
    const text = fileText(ROUTES);
    readSettings(text);
    const path = segmentsFile(country().slug as string);
    const found = run.harvest.find(path);
    return [text, found ? JSON.stringify({ ...found.line, timestamp_utc: undefined, finished: found.state === 'finished' }) : `${path} ${run.harvest.isWithdrawn(path) ? 'withdrawn' : 'none'}`];
  },
  async run(run, step) {
    const set = readSettings(readFileSync(join(ROOT, ROUTES), 'utf8'));
    const slug = country().slug as string;
    const path = segmentsFile(slug);
    const gate = new Gate(run, { by: BY, v: V, step: step.name, shard: 'routes', whole: true });
    gate.want([path]);
    const state = gate.stateOf(path).state;

    // A file that is there and cannot be read today stops the step: the step gives all its roads, so an empty answer would take them all away.
    let segments: Segment[] = [];
    if (state === 'live' || state === 'waiting') {
      const licence = gate.licence(path, 'data');
      if (!licence.copy) gate.hold(`\`${path}\``, `no road is made of it: its statement is not of an open licence ("${gate.line(path).license}")`);
      else {
        const source = run.record(SOURCE);
        if (!source) throw new Error(`schema/sources.json has no ${SOURCE}: a record names it as its source`);
        // The terms of the open data follow the source record (site/lib/licence.ts), so it must say the licence of the line.
        if (source.lic !== licence.cls) throw new Error(`schema/sources.json gives ${SOURCE} the licence "${source.lic}", and the line of ${path} is "${licence.cls}": the roads would carry other terms than their data`);
        const bytes = gate.look(path);
        if (!bytes) throw new Error(`${path}: its file cannot be read today; nothing was changed`);
        segments = readSegments(bytes.toString('utf8'));
      }
    }

    const repeats: string[] = [];
    const roads = mainRoads(segments, repeats);
    const abroad: string[] = [], broken: string[] = [], forms = new Set<string>(), twoEnds: string[] = [], partly: string[] = [];
    const count = { short: 0, guessed: 0, undated: 0, joined: 0, points: 0 };
    const missing = new Map<string, { name: string; roads: Set<string> }>();
    let made = 0;
    let withoutSentence = 0;
    const unused = new Set(Object.keys(set.sentences ?? {}));
    for (const [name, of] of roads) {
      const share = shareIn(of), to = Object.hasOwn(set.to, name) ? set.to[name] : undefined;
      if (share < 0.5 && to !== slug) { abroad.push(`${name}: ${Math.round(share * 100)}% of its length in the country${to ? `; it goes to ${to}` : ''}`); continue; }
      const road = roadOf(name, of, set.near_km, set.gap_km);
      if ('gap' in road) { broken.push(`${name}: a gap of ${road.gap.toFixed(1)} km`); continue; }
      if (road.stops.length < set.min_stops) { count.short++; continue; }
      const date = dateOf(road.segments);
      for (const f of date.unread) forms.add(`${name}: "${f}"`);
      if (date.partly) partly.push(name);
      const id = idOf(gate, run, name, road.segments);
      const { stops, joined, points } = stopsOf(gate, id, road.stops, path, missing);
      const certainty = certaintyOf(road.segments);
      const literature = literatureOf(road.segments);
      const itinerary = [...new Set(road.segments.flatMap((s) => s.itinerary ?? []))].join(', ');
      const fact = (k: string, v: string | number, u?: string): Fact => ({ k, v, ...(u ? { u } : {}), s: 0 });
      const ids = road.segments.map((s) => s.id);
      const sentence = set.sentences && Object.hasOwn(set.sentences, name) ? set.sentences[name] : undefined;
      const rec: Rec = {
        ...(sentence ? { desc: sentence.trim() } : {}),
        id, kind: 'roman-road', label: roadLabel(name),
        ...(date.start ? { start: date.start } : {}), stops,
        facts: [
          fact('length', Math.round(road.length), 'km'), fact('kind of road', 'main road'), fact('certainty', certainty.said),
          ...(date.builtUnder ? [fact('built under', date.builtUnder)] : []), ...(itinerary ? [fact('ancient itinerary', itinerary)] : []), ...(literature ? [fact('literature', literature)] : []),
        ],
        ext: { 'itiner-e': String(Math.min(...ids)) },
        src: [{ id: SOURCE, loc: `segments ${ids.join(', ')}`, url: 'https://itiner-e.org/', at: gate.dayOf(path) }],
        prov: { by: BY, v: V }, imp: 2,
        x: { segments: ids, ...(certainty.conjectured ? { conjectured: true } : {}) },
      };
      if (!gate.add(rec, { lines: [[path]] })) continue;
      made++;
      if (!rec.desc) withoutSentence++;
      else unused.delete(name);
      count.joined += joined;
      count.points += points;
      if (certainty.conjectured) count.guessed++;
      if (!date.start) count.undated++;
      if (!name.includes('-')) twoEnds.push(name);
    }
    const result = gate.finish();

    const named = new Set(roads.map(([n]) => n));
    const top = [...missing].sort((a, b) => b[1].roads.size - a[1].roads.size || (a[1].name < b[1].name ? -1 : 1)).slice(0, 20)
      .map(([n, { name, roads: of }]) => `${name} (Pleiades ${n}): ${of.size} road(s)`);
    run.report('routes.md', 'Roads: what came in, and what a person must look at', 'Written by the importer of routes (contracts/routes.md, section 10). A name in it is as the source writes it.', new Map([
      ['', [
        `segments read: ${segments.length}`, `main roads: ${roads.length}`, `roads made: ${made}`, `with a conjectured part: ${count.guessed}`,
        `without a sentence of the museum: ${withoutSentence}`, `segments of the secondary layer: ${segments.filter((s) => s.type === 'Secondary Road' && s.inCountry).length}`,
        `left out, less than half in the country: ${abroad.length}`, `left out, no one line: ${broken.length}`, `left out, fewer than ${set.min_stops} stops: ${count.short}`,
        `without a date: ${count.undated}`, `stops joined to a place: ${count.joined}`, `stops that are only points: ${count.points}`,
      ]],
      ['Roads of another museum', abroad],
      ['Repeated surveys counted once', repeats],
      ['Roads that make no one line', broken],
      ['Places that most roads name and the museum does not have', top],
      ['Names without two ends', twoEnds],
      ['Forms of a date that were not read', [...forms]],
      ['Roads of which the source dates a part alone', partly],
      ['Sentences without a matching road', [...unused]],
      ['Names in "to" of the settings that no road has', Object.keys(set.to).filter((n) => !named.has(n))],
    ]));
    return [result];
  },
};
