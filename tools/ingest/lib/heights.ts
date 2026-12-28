import type { Rec } from './types.ts';

export const HEIGHTS = 'ingest/heights.json';
export const MODEL = 'source/copernicus-dem-glo30';
const kinds = new Set(['ancient-city', 'ancient-place', 'city', 'former-settlement', 'hamlet', 'quarter', 'settlement', 'site', 'town', 'village']);
type Height = { m: number; geo: [number, number]; square: string; cell: number };

export function eligible(r: Rec): boolean {
  return kinds.has(r.kind) && !!r.geo && r.geop === 'exact' && !r.flags?.some((f) => ['rough-position', 'doubtful-position'].includes(f));
}

export function readHeights(text: string): Map<string, Height> {
  const file = JSON.parse(text);
  if (file.v !== 1 || !file.heights || typeof file.heights !== 'object' || Array.isArray(file.heights)) throw new Error(HEIGHTS + ': expected a version 1 height table');
  return new Map(Object.entries(file.heights));
}

function square([lat, lon]: [number, number], cell: number): string {
  const part = (n: number, positive: string, negative: string, digits: number) =>
    (n < 0 ? negative : positive) + String(Math.abs(Math.floor(n))).padStart(digits, '0');
  // The grid of geodata.Heights is shifted by half a cell from the integer corner.
  const offset = 0.5 / (cell === 30 ? 3600 : 1200);
  return part(lat - offset, 'N', 'S', 2) + ' ' + part(lon + offset, 'E', 'W', 3);
}

export function heightFault(r: Rec, h: Height): string | undefined {
  if (!eligible(r)) return 'the place is ineligible for a height from the model';
  if (!h || !Array.isArray(h.geo) || h.geo.length !== 2 || h.geo.some((v, i) => v !== r.geo![i])) return 'the point has changed';
  if (![30, 90].includes(h.cell)) return 'the cell must be 30 or 90 metres';
  if (h.square !== square(r.geo!, h.cell)) return 'the point is outside the named square';
  if (!Number.isInteger(h.m) || h.m % 10 || h.m < -450 || h.m > 8900) return 'the height must be a multiple of ten within the model range';
  return undefined;
}

export function applyHeight(r: Rec, h: Height): string | undefined {
  const problem = heightFault(r, h);
  if (problem) throw new Error(HEIGHTS + ': ' + r.id + ': ' + problem);
  const height = r.facts?.find((f) => f.k === 'elevation');
  if (height && r.x?.sourced_elevation === true) {
    if (Math.abs(Number(height.v) - h.m) > 100) return r.id + ': Wikidata ' + height.v + ' m, model ' + h.m + ' m';
    return;
  }
  if (r.src.length === 1) {
    // Adding the second source makes the first one's implicit references explicit.
    const at = { geo: 0, ...(r.ext && Object.keys(r.ext).length ? { ext: 0 } : {}), ...(r.desc ? { desc: 0 } : {}) };
    r.x = { ...r.x, s: { ...at, ...(r.x?.s as Record<string, unknown> | undefined) } };
    for (const name of r.names ?? []) name.s ??= 0;
    for (const fact of r.facts ?? []) fact.s ??= 0;
    for (const rel of r.rel ?? []) rel[2] = { s: 0, ...rel[2] };
    if (r.start) r.start.s ??= 0;
    if (r.end) r.end.s ??= 0;
  }
  const s = r.src.push({ id: MODEL, loc: h.square, note: 'from the height model' }) - 1;
  r.facts = [...(r.facts ?? []).filter((f) => f.k !== 'elevation'), { k: 'elevation', v: h.m, u: 'm', s }];
}
