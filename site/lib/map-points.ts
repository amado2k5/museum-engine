// The points of the moving map: which records are points, how they are cut into files, and the index that names the files.
// All of it is pure. site/kit/atlas.ts writes what comes out; contracts/maps.md, section 6a, says what each file holds.
import { markOf } from './labels.ts';
import type { R } from './store.ts';

export type MapCut = { file: string; group: string; step: 1 | 2 | 3; rank: number };
export type MapGroup = { id: string; label: string };
export type Frame = [west: number, south: number, east: number, north: number];
/** One row of a file of points. `own` and `lang` are the name in its own script and its language, from one row of `names`. */
export type MapPoint = [lat: number, lon: number, id: string, name: string, group: string, step: number, rank: number, own: string | null, lang: string | null];
/** Why a record is no point, in the order in which the reasons are asked. */
export const LEFT = ['no-position', 'no-points', 'not-sure', 'cut'] as const;
export type Left = (typeof LEFT)[number];
export type PointRules = { /** `no_points` of ingest/maps.json. */ noPoints: readonly string[]; cut: (r: R) => MapCut | null };
export type PointFile = { file: string; box: Frame; group: string; body: string };
export type CutResult = { first: { file: string; body: string }; files: PointFile[]; groups: MapGroup[]; points: number; left: Record<Left, number> };

/** The most bytes of one file of points. */
export const MOST_BYTES = 100_000;
/** The flags that say that a position is not sure. */
const UNSURE = ['rough-position', 'doubtful-position', 'snapped'];
/** Names of today and of old that stand beside the title of a record; the others are other spellings of it. */
const OTHER_FORMS = ['variant', 'old', 'romanised'];
const FILE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TAKEN = ['index', 'first'];
const four = (n: number): number => Number(n.toFixed(4));

/** The name of a record in its own script, with its language: the first one that is not written in Latin letters. */
function ownName(r: R): [string, string] | [null, null] {
  for (const n of r.names ?? []) {
    if (OTHER_FORMS.includes(n.type ?? '')) continue;
    const { lang, script } = markOf(n.t, n.lang);
    if (script) return [n.t, lang];
  }
  return [null, null];
}

/** The point of a record and the file that the museum gives it, or the first reason why it is none. */
export function pointOf(r: R, { noPoints, cut }: PointRules): { point: MapPoint; file: string } | { left: Left } {
  if (!r.geo) return { left: 'no-position' };
  if (noPoints.some((row) => row === `kind:${r.kind}` || (r.flags ?? []).some((f) => row === `flag:${f}`))) return { left: 'no-points' };
  if (r.geop !== 'exact' || r.flags?.some((f) => UNSURE.includes(f))) return { left: 'not-sure' };
  const c = cut(r);
  if (!c) return { left: 'cut' };
  return { point: [four(r.geo[0]), four(r.geo[1]), r.url.replace(/^\/|\/$/g, ''), r.label, c.group, c.step, c.rank, ...ownName(r)], file: c.file };
}

const rowsOf = (points: MapPoint[]): string => {
  const sorted = points.sort((a, b) => b[6] - a[6] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
  return `[${sorted.map((p) => JSON.stringify(p)).join(',\n')}]\n`;
};
const boxOf = (points: readonly MapPoint[]): Frame => {
  const [lats, lons] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const least = (l: number[]) => l.reduce((a, b) => Math.min(a, b));
  const most = (l: number[]) => l.reduce((a, b) => Math.max(a, b));
  return [least(lons), least(lats), most(lons), most(lats)];
};
const small = (file: string, body: string): string => {
  const bytes = Buffer.byteLength(body);
  if (bytes > MOST_BYTES) throw new Error(`the map: ${file} has ${bytes} bytes; the most is ${MOST_BYTES}. ${file === '/map/first.json' ? 'Give fewer places step 1' : 'Cut it finer'} (the option "cut" of mapPart)`);
  return body;
};

/** Cuts the points of the records into files. The points of step 1 go into `first`, whatever file `cut` names. */
export function cutPoints(records: readonly R[], o: PointRules & { groups: readonly MapGroup[] }): CutResult {
  const left = Object.fromEntries(LEFT.map((k) => [k, 0])) as Record<Left, number>;
  const known = new Set(o.groups.map((g) => g.id));
  const first: MapPoint[] = [];
  const files = new Map<string, MapPoint[]>();
  for (const r of records) {
    const got = pointOf(r, o);
    if ('left' in got) { left[got.left]++; continue; }
    const { point, file } = got;
    const [, , , , group, step, rank] = point;
    const stop = (why: string): never => { throw new Error(`the map: ${r.id}: ${why} (the option "cut" of mapPart)`); };
    if (!known.has(group)) stop(`the group "${group}" is not in "groups"`);
    if (![1, 2, 3].includes(step)) stop(`the step is 1, 2 or 3, not ${step}`);
    if (!Number.isInteger(rank) || rank < 0 || rank > 99) stop(`the rank is a whole number from 0 to 99, not ${rank}`);
    if (step === 1) { first.push(point); continue; }
    if (TAKEN.includes(file)) stop(`the name "${file}" of a file is taken`);
    if (!FILE_NAME.test(file)) stop(`the name of a file has small letters, digits and dashes, not "${file}"`);
    const rows = files.get(file);
    if (!rows) files.set(file, [point]);
    else if (rows[0]![4] !== group) stop(`the file "${file}" would hold two groups, "${rows[0]![4]}" and "${group}"`);
    else rows.push(point);
  }
  const all = [...first, ...[...files.values()].flat()];
  const used = new Set(all.map((p) => p[4]));
  return {
    first: { file: '/map/first.json', body: small('/map/first.json', rowsOf(first)) },
    files: [...files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, rows]) => {
      const file = `/map/${name}.json`;
      return { file, box: boxOf(rows), group: rows[0]![4], body: small(file, rowsOf(rows)) };
    }),
    groups: o.groups.filter((g) => used.has(g.id)).map(({ id, label }) => ({ id, label })),
    points: all.length, left,
  };
}

/** derived/tiles/tiles.json: the archives of the land, and the whole credit of what they show. */
export type TileList = { v: 1; credit?: string; archives: { name: string; sha256: string; bytes: number }[] };
export type MapIndex = {
  v: 1; frame: Frame; tiles: { light: string; dark: string }; first: string;
  files: { file: string; box: Frame; group: string }[]; groups: MapGroup[]; notes: string[]; credits: string;
};

/** The index of the map. `credits` are the credits of the overlays of the page. */
export function mapIndex(o: { frame: Frame; list: TileList; cut: CutResult; notes: readonly string[]; credits?: readonly string[] }): MapIndex {
  const names = o.list.archives.map((a) => a.name);
  const of = (theme: 'light' | 'dark'): string => {
    const mine = names.filter((n) => n.startsWith(`${theme}-`));
    if (mine.length !== 1 || names.length !== 2) throw new Error(`the map: derived/tiles/tiles.json must name exactly one archive that begins with "light-" and one with "dark-"; it names ${names.join(', ') || 'none'}`);
    return `/tiles/${mine[0]}`;
  };
  if (!o.notes[0]?.trim()) throw new Error('the map: ingest/maps.json has no note. The first of "notes" is the sentence of the museum on borders, and it stands on every map');
  if (!o.list.credit?.trim()) throw new Error('the map: derived/tiles/tiles.json has no credit. The whole line stands on every map (contracts/maps.md, section 3.2)');
  return {
    v: 1, frame: o.frame, tiles: { light: of('light'), dark: of('dark') }, first: o.cut.first.file,
    files: o.cut.files.map(({ file, box, group }) => ({ file, box, group })), groups: o.cut.groups,
    notes: [...o.notes], credits: [o.list.credit, ...(o.credits ?? [])].join(' '),
  };
}
