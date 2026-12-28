// The roads of Itiner-e (contracts/routes.md, section 3): from its segments to one line with its stops in order, its date and how certain it is.
// Pure. Coordinates of a line are [longitude, latitude] as the file has them; a distance is in kilometres.
import { distanceKm, nearestOnLine, type Position } from './geo.ts';
import { normName } from './resolve.ts';
import type { DateV } from './types.ts';

export type RoadPlace = { id: string; name: string; geo: Position };
export type Segment = {
  id: number; name: string; type: string; certainty: string; period: string | null; itinerary: string | null; bibliography: string | null;
  km: number; inCountry: boolean; line: Position[]; places: RoadPlace[]; author?: string | null;
};

const text = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.trim() : null);
const isPosition = (x: unknown): x is Position => Array.isArray(x) && x.length >= 2 && Number.isFinite(x[0]) && Number.isFinite(x[1]);

/** The segments of the file, one on each line. A line that is no segment stops the step: a road with a piece missing would be another road. */
export function readSegments(file: string): Segment[] {
  return file.split('\n').filter((l) => l.trim()).map((l, i) => {
    const s = JSON.parse(l) as { id?: unknown; in_country?: unknown; geometry?: { type?: string; coordinates?: unknown[] }; properties?: Record<string, unknown>; pleiadesPlaces?: { id?: unknown; properties?: { name?: unknown }; geometry?: { coordinates?: unknown } }[] };
    const p = s.properties ?? {};
    const line = s.geometry?.type === 'LineString' ? (s.geometry.coordinates ?? []) : [];
    if (!Number.isInteger(s.id) || !text(p.type) || line.length < 2 || !line.every(isPosition) || !Number.isFinite(p._lengthInKm)) throw new Error(`line ${i + 1} is no segment with an id, a type, a length and a line`);
    return {
      id: s.id as number, name: text(p.name) ?? '', type: text(p.type)!, certainty: text(p.segmentCertainty) ?? '', period: text(p.constructionPeriod),
      itinerary: text(p.itinerary), bibliography: text(p.bibliography), author: text(p.author), km: p._lengthInKm as number, inCountry: s.in_country === true,
      line: line.map((c) => [(c as Position)[0], (c as Position)[1]] as Position),
      places: (s.pleiadesPlaces ?? []).flatMap((x) => (x.id !== undefined && text(x.properties?.name) && isPosition(x.geometry?.coordinates)
        ? [{ id: String(x.id), name: text(x.properties!.name)!, geo: x.geometry!.coordinates as Position }] : [])),
    };
  });
}

/** The same survey appears twice in some files, with sub-metre differences in the coordinates. */
function sameSurvey(a: Segment, b: Segment): boolean {
  if (a.author !== b.author || a.certainty !== b.certainty || a.period !== b.period ||
      a.itinerary !== b.itinerary || a.bibliography !== b.bibliography || a.inCountry !== b.inCountry ||
      a.line.length !== b.line.length || a.places.length !== b.places.length) return false;
  const ids = new Set(a.places.map((p) => p.id));
  if (!b.places.every((p) => ids.has(p.id))) return false;
  const close = (reverse: boolean) => a.line.every((p, i) => km(p, b.line[reverse ? b.line.length - 1 - i : i]!) <= 0.0002);
  return close(false) || close(true);
}

/** Keep the lowest id of a repeated survey, and report both ids for the source audit. */
export function mainRoads(segments: readonly Segment[], repeats: string[] = []): [string, Segment[]][] {
  const by = new Map<string, Segment[]>();
  for (const s of [...segments].sort((a, b) => a.id - b.id)) {
    if (s.type !== 'Main Road' || !s.name) continue;
    const group = by.get(s.name) ?? [];
    const original = group.find((other) => sameSurvey(other, s));
    if (original) {
      repeats.push(`${s.name}: kept ${original.id}, repeated as ${s.id}`);
      continue;
    }
    group.push(s);
    by.set(s.name, group);
  }
  return [...by].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/** The part of the length of a road that lies in the country, 0 to 1. */
export function shareIn(segments: readonly Segment[]): number {
  const all = segments.reduce((n, s) => n + s.km, 0);
  return all ? segments.reduce((n, s) => n + (s.inCountry ? s.km : 0), 0) / all : 0;
}

const km = (a: Position, b: Position): number => distanceKm([a[1], a[0]], [b[1], b[0]]);

export type Chain = { segments: Segment[]; line: Position[]; pieces: Position[][] } | { gap: number };
/**
 * The segments in the order of one line: it begins with the smallest id, and always adds the one whose end lies nearest to an end of the line,
 * turned round when needed. A gap of more than `gapKm`: the road makes no one line.
 */
export function chain(segments: readonly Segment[], gapKm: number): Chain {
  const [first, ...rest] = [...segments].sort((a, b) => a.id - b.id);
  const order = [first!];
  const pieces = [first!.line];
  while (rest.length) {
    let best: { i: number; gap: number; tail: boolean; flip: boolean } | undefined;
    for (const [i, s] of rest.entries()) {
      for (const tail of [true, false]) for (const flip of [false, true]) {
        const end = tail ? pieces.at(-1)!.at(-1)! : pieces[0]![0]!;
        // At the tail the segment begins where the line ends; at the head it ends where the line begins.
        const near = (tail !== flip) ? s.line[0]! : s.line.at(-1)!;
        const gap = km(end, near);
        if (!best || gap < best.gap) best = { i, gap, tail, flip };
      }
    }
    if (best!.gap > gapKm) return { gap: best!.gap };
    const [s] = rest.splice(best!.i, 1);
    const piece = best!.flip ? [...s!.line].reverse() : s!.line;
    if (best!.tail) { order.push(s!); pieces.push(piece); } else { order.unshift(s!); pieces.unshift(piece); }
  }
  return { segments: order, line: pieces.flat(), pieces };
}

export type RoadStop = RoadPlace & { /** Kilometres along the line. */ along: number; /** Kilometres from the line. */ off: number };

/** The places of all segments, each once, that lie near enough to the line, in their order along it. "Untitled…" is no name. */
export function stopsOn(segments: readonly Segment[], pieces: Position[][], nearKm: number): { stops: RoadStop[]; length: number } {
  // A gap can be small enough to order two segments without being part of the surveyed road.
  let length = 0;
  const measured = pieces.map((line) => {
    const at = [length];
    for (let i = 1; i < line.length; i++) at.push(at[i - 1]! + km(line[i - 1]!, line[i]!));
    length = at.at(-1)!;
    return { line, at };
  });
  const places = new Map(segments.flatMap((s) => s.places).filter((p) => !/^untitled/i.test(p.name)).map((p) => [p.id, p]));
  const stops = [...places.values()].flatMap((p) => {
    let nearest: RoadStop | undefined;
    for (const { line, at } of measured) {
      const n = nearestOnLine(p.geo[1], p.geo[0], line);
      if (n.km > nearKm || (nearest && nearest.off <= n.km)) continue;
      const start = at[n.segment]!;
      nearest = { ...p, off: n.km, along: start + n.along * (at[n.segment + 1]! - start) };
    }
    return nearest ? [nearest] : [];
  });
  return { stops: sorted(stops), length };
}
const sorted = (stops: RoadStop[]): RoadStop[] => stops.sort((a, b) => a.along - b.along || (a.id < b.id ? -1 : 1));

const halves = (name: string): string[] => name.split('/').map((s) => normName(s)).filter(Boolean);
const fits = (stops: readonly RoadStop[], part: string): RoadStop | undefined => {
  const want = new Set(halves(part));
  return stops.filter((s) => halves(s.name).some((h) => want.has(h))).sort((a, b) => a.off - b.off)[0];
};
/**
 * Whether the line must be turned round: it runs from the place that the name says first. When neither end of the name fits a stop, the smallest
 * id comes first.
 */
export function backwards(name: string, stops: readonly RoadStop[], length: number, segments: readonly Segment[]): boolean {
  const parts = name.split(/[-–]/);
  if (parts.length > 1) {
    const first = fits(stops, parts[0]!);
    if (first) return first.along > length / 2;
    const last = fits(stops, parts.at(-1)!);
    if (last) return last.along < length / 2;
  }
  const smallest = Math.min(...segments.map((s) => s.id));
  return segments.findIndex((s) => s.id === smallest) > (segments.length - 1) / 2;
}

/** Two stops with less than `apartKm` between them on the line are one: the one that lies nearer to the line stays. */
export function oneEach(stops: readonly RoadStop[], apartKm: number): RoadStop[] {
  const out: RoadStop[] = [];
  for (const s of stops) {
    const last = out.at(-1);
    if (!last || s.along - last.along >= apartKm) out.push(s);
    else if (s.off < last.off) out[out.length - 1] = s;
  }
  return out;
}

export type Road = { segments: Segment[]; line: Position[]; length: number; stops: RoadStop[] };
/** The line of one road with its stops in order (section 3.1, steps 3 to 7), or the gap that keeps it from being one line. */
export function roadOf(name: string, segments: readonly Segment[], near: number, gap: number): Road | { gap: number } {
  const chained = chain(segments, gap);
  if ('gap' in chained) return chained;
  let { segments: order, line } = chained;
  let { stops, length } = stopsOn(order, chained.pieces, near);
  if (backwards(name, stops, length, order)) {
    order = [...order].reverse();
    line = [...line].reverse();
    stops = sorted(stops.map((s) => ({ ...s, along: length - s.along })));
  }
  return { segments: order, line, length, stops: oneEach(stops, near) };
}

// ── Dates (section 3.3) ─────────────────────────────────────────────────────────────────────────────────

export type Period = { who: string; from: number; to: number; era: 'CE' | 'BCE' };
/** "Vespasian (75 CE)", "Tetrarchy (293-305 CE)". Another form is not read; there is no year 0. */
export function readPeriod(said: string): Period | undefined {
  const m = /^(.+?) \((\d+)(?:-(\d+))? (CE|BCE)\)$/.exec(said);
  if (!m) return undefined;
  const [from, to, era] = [Number(m[2]), Number(m[3] ?? m[2]), m[4] as Period['era']];
  if (!from || !to || (era === 'CE' ? from > to : from < to)) return undefined;
  return { who: m[1]!, from, to, era };
}
const yearOf = (p: Period): number => (p.era === 'CE' ? p.from : -p.from);
const years = (p: Period): string => `${p.from === p.to ? p.from : `${p.from} and ${p.to}`} ${p.era}`;

export type Dated = { start?: DateV; builtUnder?: string; /** Forms that were not read. */ unread: string[]; /** Some segments of a dated road have no date. */ partly: boolean };
/**
 * The date of a road: the earliest period of its segments, with a note that names the others. A road of which the source dates a part alone says so:
 * a date of a part is not the date of the road.
 */
export function dateOf(segments: readonly Segment[]): Dated {
  const unread = [...new Set(segments.flatMap((s) => (s.period && !readPeriod(s.period) ? [s.period] : [])))];
  const read = segments.flatMap((s) => (s.period ? readPeriod(s.period) ?? [] : []));
  if (!read.length) return { unread, partly: false };
  const each = [...new Map(read.map((p) => [`${p.who}|${p.from}|${p.to}|${p.era}`, p])).values()].sort((a, b) => yearOf(a) - yearOf(b) || (a.who < b.who ? -1 : 1));
  const [first, ...others] = each;
  const partly = read.length < segments.length;
  const note = [
    ...(first!.from === first!.to ? [] : [`between ${years(first!)}`]),
    ...(others.length ? [`parts built under ${others.map((p) => `${p.who} (${p.from === p.to ? p.from : `${p.from}-${p.to}`} ${p.era})`).join(', ')}`] : []),
    ...(partly ? ['the source gives no date for a part of the road'] : []),
  ].join('; ');
  return { start: { y: yearOf(first!), p: first!.from === first!.to ? 'year' : 'circa', ...(note ? { note } : {}), s: 0 }, builtUnder: first!.who, unread, partly };
}

// ── How certain (section 3.2) ───────────────────────────────────────────────────────────────────────────

/** A segment that is not "Certain" is a scholar's line, and so is one of which the source says nothing. */
export const guessed = (certainty: string): boolean => certainty.toLowerCase() !== 'certain';
const ORDER = ['certain', 'conjectured', 'hypothetical'];
/** One word when every segment says the same; else the share of each by length. A share never reads as nothing or as all. */
export function certaintyOf(segments: readonly Segment[]): { said: string; conjectured: boolean } {
  const by = new Map<string, number>();
  for (const s of segments) { const w = s.certainty.toLowerCase() || 'not stated'; by.set(w, (by.get(w) ?? 0) + s.km); }
  const rank = (w: string): number => (ORDER.indexOf(w) + 1 || ORDER.length + 1);
  const words = [...by.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
  const all = [...by.values()].reduce((n, x) => n + x, 0);
  const part = (w: string): string => { const p = (100 * by.get(w)!) / all; return p < 1 ? 'under 1%' : p > 99 ? 'over 99%' : `${Math.round(p)}%`; };
  return { said: words.length === 1 ? words[0]! : words.map((w) => `${w} ${part(w)}`).join(', '), conjectured: segments.some((s) => guessed(s.certainty)) };
}

/** The names of books as they stand, each once. A short name with a year in every part is a list; anything else stays whole. */
export function literatureOf(segments: readonly Segment[]): string {
  const parts = segments.flatMap((s) => { if (!s.bibliography) return []; const of = s.bibliography.split(', '); return of.every((p) => /\d/.test(p)) ? of : [s.bibliography]; });
  return [...new Set(parts)].join(', ');
}

/** "Palmyra–Soura road": a long dash between the ends, and the word "road". */
export const roadLabel = (name: string): string => { const n = name.replaceAll('-', '–'); return /\bRoad$/.test(n) ? n : `${n} road`; };

// ── The line on the map (section 3.5) ───────────────────────────────────────────────────────────────────

/** Douglas and Peucker: the line with no point farther than `by` kilometres from what stays. */
export function simplify(line: Position[], by: number): Position[] {
  if (line.length <= 2) return line;
  const keep = new Set([0, line.length - 1]);
  const todo: [number, number][] = [[0, line.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    let far = -1, at = 0;
    for (let i = a + 1; i < b; i++) { const d = nearestOnLine(line[i]![1], line[i]![0], [line[a]!, line[b]!]).km; if (d > far) { far = d; at = i; } }
    if (far > by) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  return line.filter((_, i) => keep.has(i));
}
