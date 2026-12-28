// The lines of the roads for the map (contracts/routes.md, section 3.5): `derived/geo/routes.geojson`, one line for each segment of a road of
// the museum, with its certainty, and the secondary roads of the country as a layer without records. A record holds no line: it names its
// segments in `x.segments`, and this tool reads them in the harvest. It is no importer: it makes no record.
//
//   node tools/maps/route-lines.ts      after "museum ingest"; with the MUSEUM_ROOT and MUSEUM_RAW of the import
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { entriesOf } from '../check/hard-block.ts';
import { country } from '../lib/config.mjs';
import { ROOT } from '../lib/paths.ts';
import { schema } from '../lib/schema.ts';
import { Harvest } from '../ingest/lib/harvest.ts';
import { allRecords } from '../ingest/lib/jsonl.ts';
import { classOfLine, mayCopy } from '../ingest/lib/licence-class.ts';
import { readFileOf } from '../ingest/lib/manifest.ts';
import { readSegments, simplify, type Segment } from '../ingest/lib/road.ts';
import { segmentsFile } from '../ingest/routes.ts';

export const LINES = 'derived/geo/routes.geojson';
/** A line is made simpler by at most this much. */
const BY_KM = 0.1;
const round = (x: number): number => Math.round(x * 1e5) / 1e5;

/** Writes the file, or takes it away where there is nothing to draw it from. Returns what it says to a person. */
export function routeLines(harvest: Harvest = new Harvest()): string {
  const out = join(ROOT, LINES);
  const path = segmentsFile(country().slug as string);
  const gone = (why: string): string => { rmSync(out, { force: true }); return `no ${LINES}: ${why}`; };
  const found = harvest.find(path);
  if (!found) return gone(harvest.isWithdrawn(path) ? `the line of ${path} is withdrawn` : `no manifest has a line for ${path}`);
  const verdict = classOfLine(found.line);
  if (!mayCopy(verdict, 'data')) return gone(`the statement of ${path} is not of an open licence`);
  if (found.state !== 'finished') throw new Error(`${path}: its file cannot be read today (${found.state}); ${LINES} stays as it was`);
  const segments = readSegments(readFileOf(found.line, found.raw).toString('utf8'));
  const byId = new Map(segments.map((s) => [s.id, s]));

  let caught = 0;
  const feature = (s: Segment, properties: Record<string, unknown>) => ({
    type: 'Feature', properties: { ...properties, certainty: s.certainty.toLowerCase() || 'not stated' },
    geometry: { type: 'LineString', coordinates: simplify(s.line, BY_KM).map(([lon, lat]) => [round(lon), round(lat)]) },
  });
  const roads = [...allRecords()].filter((r) => r.id.startsWith('route/') && r.prov.by === 'ingest/routes').sort((a, b) => (a.id < b.id ? -1 : 1));
  const features = roads.flatMap((r) => (r.x?.segments as number[]).map((n) => {
    const s = byId.get(n);
    if (!s) throw new Error(`${r.id} names the segment ${n}, which ${path} does not have: run "museum ingest" first`);
    return feature(s, { route: r.id });
  }));
  for (const s of segments.filter((x) => x.type === 'Secondary Road' && x.inCountry).sort((a, b) => a.id - b.id)) {
    if (entriesOf({ label: s.name }).length) { caught++; continue; }
    features.push(feature(s, { layer: 'secondary', name: s.name }));
  }
  const cls = (schema('licences').classes as Record<string, { label: string }>)[verdict.cls]!.label;
  const licence = verdict.version && /^CC BY/.test(cls) ? `${cls} ${verdict.version}` : cls;
  const head = { type: 'FeatureCollection', source: 'source/itiner-e', licence, credit: found.line.credit ?? found.line.license };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(head).slice(0, -1)},"features":[\n${features.map((f) => JSON.stringify(f)).join(',\n')}\n]}\n`);
  return `${LINES}: ${roads.length} road(s), ${features.length} line(s)${caught ? `; ${caught} segment(s) held back by the content-safety rule` : ''}`;
}

if (import.meta.main) console.log(routeLines());
