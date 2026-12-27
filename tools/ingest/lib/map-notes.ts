// The scans of printed maps that a visitor may misread: a map that shows a disputed border, and a map whose date is doubtful
// (contracts/maps.md, section 7b). Such a map waits until the museum has given its note, and the note stands with the map.
import { foldStatement } from './statement.ts';
import { museumSchema, schema } from '../../lib/schema.ts';
import { country } from '../../lib/config.mjs';
import type { ManifestLine } from './manifest.ts';

type Box = readonly [west: number, south: number, east: number, north: number];
export type Land = { id: string; name: string; words: string[]; box?: Box; states: string[]; clear?: string[] };
/** schema/map-notes.json of a museum: a note for a disputed land, or for one map. */
export type NoteRow = { land?: string; map?: string; note: string };
export type MapRules = { country: string; lands: Land[]; notes: NoteRow[] };

let held: MapRules | undefined;
/** The table of the engine with the museum's rows, and the notes of the museum. */
export function mapRules(): MapRules {
  if (held) return held;
  const rules = { country: country().slug as string, lands: schema<{ lands: Land[] }>('disputed-borders').lands, notes: museumSchema<{ notes: NoteRow[] }>('map-notes', { notes: [] }).notes };
  const wrong = noteFaults(rules);
  if (wrong.length) throw new Error(`schema/map-notes.json or schema/disputed-borders.json: ${wrong.join('; ')}`);
  return held = rules;
}

/** What is wrong with the rows of a museum. Pure. */
export function noteFaults({ lands, notes }: Pick<MapRules, 'lands' | 'notes'>): string[] {
  const out: string[] = [];
  for (const l of lands) {
    if (!l.id || !l.name || !Array.isArray(l.words) || !l.words.length || !Array.isArray(l.states)) out.push(`the land "${l.id ?? '?'}" needs id, name, words and states`);
    else for (const w of l.words) if (w !== plain(w)) out.push(`the land "${l.id}": the word "${w}" is not in small letters without marks`);
    if (l.box && !(l.box.length === 4 && l.box[0] < l.box[2] && l.box[1] < l.box[3])) out.push(`the land "${l.id}": "box" is west, south, east, north`);
  }
  if (!Array.isArray(notes)) return [...out, '"notes" is a list'];
  const seen = new Set<string>();
  for (const n of notes) {
    const key = n.land !== undefined ? `land ${n.land}` : `map ${n.map}`;
    if ((n.land === undefined) === (n.map === undefined)) out.push('a note is for a "land" or for a "map", and for one of them');
    else if (n.land !== undefined && !lands.some((l) => l.id === n.land)) out.push(`"${n.land}" is no land of the table`);
    if (typeof n.note !== 'string' || n.note.trim().length < 20) out.push(`the note of the ${key} is no sentence`);
    if (seen.has(key)) out.push(`the ${key} has two notes`);
    seen.add(key);
  }
  return out;
}

/** Words alone, with one space between them. */
const plain = (s: string): string => foldStatement(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** The box of a sheet of 1:250,000 in the grid of the International Map: "NI 37-9" is 36 to 37.5 E, 33 to 34 N. */
export function sheetBox(id: string): Box | undefined {
  const m = /^([NS])([A-V]) ?(\d\d?)[ -](\d\d?)$/.exec(id);
  if (!m) return undefined;
  const [zone, sheet] = [Number(m[3]), Number(m[4])];
  if (zone < 1 || zone > 60 || sheet < 1 || sheet > 16) return undefined;
  const row = m[2]!.charCodeAt(0) - 65;
  const top = m[1] === 'N' ? (row + 1) * 4 : 0 - row * 4;
  const west = (zone - 31) * 6 + ((sheet - 1) % 4) * 1.5;
  const north = top - Math.floor((sheet - 1) / 4);
  return [west, north - 1, west + 1.5, north];
}

/** The lands with a disputed border that a scan shows, as far as its line and its name say it. */
export function landsOn(line: Pick<ManifestLine, 'license' | 'local_path'>, maker: string, { country: slug, lands }: Pick<MapRules, 'country' | 'lands'>): Land[] {
  const [, , series = '', ...rest] = line.local_path.split('/');
  const file = rest.join(' ').replace(/oclc-\d+/g, ' ').replace(/\.[a-z]+$/i, '');
  const said = ` ${plain(`${series} ${file} ${maker}`)} `;
  // A map of a whole country, an index of sheets, and a sheet of 1:500,000 or smaller show the borders of the country.
  const wide = series === 'country' || /\bindex\b|\bkey\b/.test(plain(file)) || /1:(?:[5-9]\d\d|\d{1,2},\d{3}),000|navigation chart|pilotage chart|\b(?:onc|tpc)\b/i.test(`${maker} ${series}`);
  const sheet = /1:250,000/.test(maker) ? /\b([ns][a-v]) ?(\d\d) (\d\d?)\b/.exec(plain(file)) : null;
  const box = sheet ? sheetBox(`${sheet[1]!.toUpperCase()} ${sheet[2]} ${sheet[3]}`) : undefined;
  return lands.filter((l) => l.words.some((w) => said.includes(` ${w} `))
    || (wide && l.states.includes(slug) && !l.clear?.some((w) => ` ${plain(series)} `.includes(` ${w} `)))
    || (box && l.box && box[0] < l.box[2] && box[2] > l.box[0] && box[1] < l.box[3] && box[3] > l.box[1]));
}

const DOUBT = /\bundated\b|\bno date\b|\bn\.? ?d\.(?!\p{L})|\bdate (?:is )?(?:unknown|uncertain|unclear|doubtful|not known)\b|\bcirca\b|\bca?\. ?(?=\d{4})|\bprobably\b|\bperhaps\b|\b(?:about|around|before|after) (?=\d{4})|\d{4} ?\?|\d{3}-\?/iu;
/** Why the date of a scan is doubtful, or undefined: no year, a year that is guessed, or two that do not agree. */
export function dateDoubt(line: Pick<ManifestLine, 'local_path'>, maker: string): string | undefined {
  if (DOUBT.test(maker)) return 'the line itself doubts its date';
  const file = line.local_path.split('/').slice(3).join('/').replace(/oclc-\d+/g, ' ');
  const spans = [...maker.matchAll(/(?<![\d:,.])((?:1[6-9]|20)\d\d)(?:-(\d{4})?)?(?!\d|:|,\d)/g)].map((m) => [Number(m[1]), m[0].endsWith('-') ? 9999 : Number(m[2] ?? m[1])] as const);
  const named = [...file.matchAll(/(?<!\d)((?:1[6-9]|20)\d\d)(?!\d)/g)].map((m) => Number(m[1]));
  // "syria_pol90.jpg": two digits at the end of a name are a year in the folder of the maps of countries alone.
  const short = !named.length && line.local_path.startsWith('maps/pcl/country/') ? /[a-z_](\d\d)\.[a-z]+$/i.exec(file)?.[1] : undefined;
  if (short) named.push(Number(short) + (Number(short) < 30 ? 2000 : 1900));
  if (!spans.length && !named.length) return 'neither the line nor the name of the file gives a year';
  if (spans.length && named.length && !named.some((y) => spans.some(([a, b]) => y >= a && y <= b))) return `the name of the file says ${named[0]}, and the line says ${spans[0]![0]}`;
  return undefined;
}

/** What a scan needs before a visitor sees it: a note of the museum, or the reason why it waits; undefined when it needs none. */
export function noteOfScan(line: Pick<ManifestLine, 'license' | 'local_path'>, maker: string, rules: MapRules): { note: string } | { waits: string } | undefined {
  const own = rules.notes.find((n) => n.map === line.local_path)?.note;
  if (own) return { note: own };
  const date = dateDoubt(line, maker);
  if (date) return { waits: `its date is doubtful (${date}): it waits for a note of the museum on this map (schema/map-notes.json)` };
  const lands = landsOn(line, maker, rules);
  if (!lands.length) return undefined;
  const without = lands.filter((l) => !rules.notes.some((n) => n.land === l.id));
  if (without.length) return { waits: `it shows ${without.map((l) => l.name).join(' and ')}, where a border is disputed: it waits for the note of the museum (schema/map-notes.json)` };
  return { note: lands.map((l) => rules.notes.find((n) => n.land === l.id)!.note).join(' ') };
}
