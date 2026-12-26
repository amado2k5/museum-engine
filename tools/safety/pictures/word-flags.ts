// The flags that the words of a record ask for, and the records that should carry a protective flag and do not. A part of the rule of the pictures
// (rule.ts): the check `depiction` reports what stands here, and the build withholds by it. The words are not the flag's own data: a tool that drops a
// statement drops the flag with it, and a look with the same eyes would miss the same things.
import { isHumanRemains, prophetWords } from '../../ingest/lib/flags.ts';
import type { Marks } from '../../ingest/lib/no-depiction.ts';
import type { Rec } from '../../ingest/lib/types.ts';
import { indexNames, loadNames, type NameIndex } from '../never-shown/names.ts';
import { normalise } from '../normalise.ts';
import { closedRecords, showsClosed, showsWords, type Closed } from './closed.ts';

export type Seen = Pick<Rec, 'id' | 'kind' | 'label' | 'desc' | 'names' | 'facts' | 'flags' | 'rel' | 'img' | 'ext' | 'x'> & Partial<Pick<Rec, 'tie' | 'src' | 'start' | 'end' | 'file' | 'play'>>;
/** The facts and the values of `x` that hold the words of a holder: tags, subject terms, classes. */
const TERMS = /^(?:tags?|keywords?|subjects?|subject terms?|categor(?:y|ies)|class(?:ification)?|genre|theme|themes|iconography|depicts|type|object name)$/i;
/** Every text of a record that a person wrote about it, each with the field it stands in. */
export function wordsOf(rec: Pick<Rec, 'label' | 'desc' | 'names' | 'facts' | 'x'>): { field: string; text: string }[] {
  const out = [{ field: 'title', text: rec.label ?? '' }, { field: 'description', text: rec.desc ?? '' }];
  for (const n of rec.names ?? []) out.push({ field: 'other title', text: n.t });
  for (const f of rec.facts ?? []) if (TERMS.test(f.k)) out.push({ field: f.k, text: String(f.v) });
  for (const [k, v] of Object.entries(rec.x ?? {})) if (TERMS.test(k)) for (const t of Array.isArray(v) ? v : [v]) if (typeof t === 'string') out.push({ field: k, text: t });
  return out.filter((w) => w.text.trim());
}

const HOLY = "(?:the )?(?:(?:holy )?prophets?|muhammad the prophet|mahomet|jesus|christ|(?:virgin|saint|st\\.?) mary|virgin and child|madonna|moses|abraham|noah|jonah|lot and his daughters|adam and eve|king solomon|king david|john the baptist|elijah|ezekiel|the companions? of the prophet)";
/** A building, a street or a feast that bears a holy name is no picture of its bearer. */
const NAMED_AFTER = new RegExp(`\\b(?:mosque|church|cathedral|chapel|monastery|convent|tomb|shrine|mausoleum|school|hospital|street|gate|birthday|order|college) (?:of|dedicated to) ${HOLY}(?:'s)?|\\bprophet's (?:mosque|birthday|chamber|mantle|sayings?|city)\\b|\\b(?:before|after) christ\\b`, 'gi');
/** Plain words that ask for a decision. They are not the words of the ingest rules (flags.ts): a second look has eyes of its own. */
export const CANDIDATES: readonly { flag: 'human-remains' | 'prophet-depiction'; words: RegExp }[] = [
  { flag: 'human-remains', words: /\b(?:mumm(?:y|ies|ified)|skulls?|skeletons?|skeletal|corpses?|cadavers?|crani(?:um|a)|embalmed|severed heads?|(?:shrunken|trophy) heads?|dead bod(?:y|ies)|human (?:remains?|bones?|hair|skin|teeth|tooth|tissue)|momie|squelette|mumie|skelett|relics? of (?:a |the )?saints?)\b|مومياء|مومياوات|هيكل عظمي|جمجمة|رفات/iu },
  { flag: 'prophet-depiction', words: new RegExp(`\\b${HOLY}\\b|\\b(?:mi'?raj|buraq|nativity|crucifixion|crucifix|last supper|annunciation|sacrifice of isaac|joseph and (?:zulaykha|zuleika|potiphar))\\b|النبي|المعراج|البراق|المسيح|العذراء`, 'iu') },
];
/**
 * The words for human remains in the other languages of schema/modern-dead.json: Turkish, Indonesian, Persian and Urdu (English, French, German and
 * Arabic stand above). Each is a whole word in the normal form of tools/safety/normalise.ts; `*` stands for any ending. A short word stands inside
 * harmless ones ("تلاش", search, holds "لاش", corpse), so it counts only by itself; and a word that means something else too counts with "human" beside
 * it: "kerangka" and "ڈھانچہ" are also the frame of a roof or of a building.
 */
export const REMAINS_WORDS: Readonly<Record<string, readonly string[]>> = {
  tr: ['mumya*', 'iskelet*', 'kafatas*', 'kuru kafa*', 'ceset*', 'cesed*', 'naaş*', 'kadavra*', 'kesik baş*', 'ölü beden*', 'insan kemi*', 'insan kalınt*', 'insan saç*', 'insan diş*', 'insan deri*'],
  id: ['mumi', 'mumi mumi', 'mumifikasi', 'tengkorak*', 'kerangka manusia', 'kerangka orang', 'rangka manusia', 'tulang manusia', 'tulang belulang*', 'jenazah*', 'mayat', 'mayatnya', 'mayat mayat', 'jasad*', 'sisa manusia', 'sisa sisa manusia', 'sisa jasad*', 'rambut manusia', 'gigi manusia', 'kulit manusia', 'kepala terpenggal', 'kepala kayau*'],
  fa: ['مومیا*', 'اسکلت*', 'جمجمه*', 'کاسه سر', 'جسد*', 'اجساد', 'نعش*', 'لاشه', 'لاشه ها*', 'جنازه*', 'سر بریده', 'سرهای بریده', 'استخوان انسان*', 'استخوانهای انسان*', 'استخوان های انسان*', 'بقایای انسان*', 'بقایای جسد*', 'موی انسان*', 'دندان انسان*', 'پوست انسان*'],
  ur: ['ممی', 'ممیاں', 'ممیوں', 'کھوپڑی*', 'لاش', 'لاشیں', 'لاشوں', 'میت', 'میتیں', 'انسانی ڈھانچ*', 'انسانی ہڈی*', 'انسانی باقیات', 'انسانی بال', 'انسانی دانت*', 'انسانی کھال', 'انسانی اعضا*', 'حنوط شدہ لاش*', 'حنوط شدہ جسم*', 'حنوط شدہ انسان*'],
};
/** Harmless phrases that hold such a word: a hearse, microbes, rubble stone, a frame of steel, the Great Bear, the Dead Sea. They are taken out first. */
const REMAINS_HARMLESS = ['kereta jenazah', 'mobil jenazah', 'jasad renik', 'سنگ لاشه', 'لاشه سنگ', 'لاشه سنگی', 'اسکلت فلزی', 'اسکلت بتنی', 'اسکلت بتن', 'اسکلت چوبی', 'اسکلت ساختمان', 'اسکلت بنا', 'اسکلت پل', 'بنات نعش', 'بنات النعش', 'بحر میت', 'بحر المیت', 'bukit tengkorak'];
const foldWord = (w: string): string => { const f = (t: string) => normalise(t, { join: true }).text; return w.endsWith('*') ? `${f(w.slice(0, -1))}\\p{L}*` : f(w); };
const wholeWords = (list: readonly string[]) => `(?<![\\p{L}\\p{N}])(?:${list.map(foldWord).join('|')})(?![\\p{L}\\p{N}])`;
const REMAINS_RE = new RegExp(wholeWords(Object.values(REMAINS_WORDS).flat()), 'u');
const HARMLESS_RE = new RegExp(wholeWords(REMAINS_HARMLESS), 'gu');
/** The first word for human remains of these languages in a text, or nothing. Both readings of an apostrophe and of a zero-width character count. Pure. */
export function remainsWord(text: string): string | undefined {
  for (const n of [normalise(text, { join: true }), normalise(text)]) { const m = REMAINS_RE.exec(n.text.replace(HARMLESS_RE, ' ')); if (m) return m[0].trim(); }
  return undefined;
}
/** What the second list finds in a record: the flag, the field and the words. One hit for each flag. */
export function candidates(rec: Pick<Rec, 'label' | 'desc' | 'names' | 'facts' | 'x'>): { flag: string; field: string; said: string }[] {
  const texts = wordsOf(rec).map((w) => ({ ...w, text: w.text.replace(/[\u2018\u2019`]/g, "'").replace(NAMED_AFTER, ' ') }));
  return CANDIDATES.flatMap(({ flag, words }) => {
    for (const { field, text } of texts) { const said = words.exec(text)?.[0] ?? (flag === 'human-remains' ? remainsWord(text) : undefined); if (said) return [{ flag, field, said }]; }
    return [];
  });
}

/**
 * Every record that should carry a protective flag and does not, with the flag. `cleared` holds the pairs "id flag" that a reader has decided; `closed`
 * the records that are never shown (closed.ts), by the flag or by the marks: a record whose flag was lost still protects its pictures, and the record
 * is of any class, not a person only.
 */
export function missingFlags(recs: readonly Seen[], marks: Pick<Marks, 'wikidata' | 'records' | 'entities'> & Partial<Pick<Marks, 'im'>>, cleared: ReadonlySet<string> = new Set(), closed?: ReadonlyMap<string, Closed>): { id: string; flag: string; message: string }[] {
  const out: { id: string; flag: string; message: string }[] = [];
  const byId = new Map(recs.map((r) => [r.id, r]));
  const said = new Set<string>();
  const say = (r: Seen, flag: string, why: string) => {
    if (r.flags?.includes(flag) || cleared.has(`${r.id} ${flag}`) || said.has(`${r.id} ${flag}`)) return;
    said.add(`${r.id} ${flag}`);
    out.push({ id: r.id, flag, message: `${r.id} should carry the flag ${flag}: ${why}` });
  };
  /** Never shown by the flag or by the marks, whatever the class. */
  const never = closed ?? closedRecords(recs, { marks, names: (names ??= indexNames(loadNames())) }, new Set([...cleared].filter((c) => c.endsWith(' no-depiction')).map((c) => c.slice(0, -' no-depiction'.length))));
  /** What shows such a record in its turn: the picture of a painting of a Companion is a picture of the Companion. */
  const shows = showsClosed(recs, never);
  const itShows = (id: string): string | undefined => { const way = never.has(id) ? undefined : shows.get(id)?.never; return way && showsWords(id, way, never); };
  const remains = new Set<string>();
  for (const r of recs) {
    if (r.id.startsWith('person/')) {
      const tag = wordsOf(r).find((w) => TERMS.test(w.field) && /^(?:prophets?|companions?|sahaba|ahl al-bayt|biblical figures?)$/i.test(w.text.trim()));
      const owed = never.get(r.id)?.owes;
      const why = owed?.replace(/^no-depiction: /, '') ?? (cleared.has(`${r.id} no-depiction`) ? undefined : tag && `its ${tag.field} is "${tag.text}"`);
      if (why) say(r, 'no-depiction', why);
      continue;
    }
    const media = r.id.startsWith('media/');
    if (!media && !r.id.startsWith('object/')) continue;
    const text = { title: r.label, desc: r.desc, name: r.kind === 'human-remains' ? 'human remains' : undefined };
    const words = [text, ...(r.names ?? []).map((n) => ({ title: n.t }))];
    if (words.some(isHumanRemains)) { remains.add(r.id); say(r, 'human-remains', `its words say that it is, or shows, the remains of a person ("${r.label}")`); }
    const prophet = words.map(prophetWords).find(Boolean);
    if (prophet) say(r, 'prophet-depiction', `its words name a depiction that the museum does not show ("${prophet.trim()}")`);
    for (const c of candidates(r)) say(r, c.flag, `the word "${c.said}" stands in its ${c.field}; flag it, or clear it by name with a reason under "clear" of schema/media-review/`);
    if (media && !r.flags?.includes('modern-dead')) for (const e of r.rel ?? []) if (e[0] === 'depicts' && never.has(e[1])) say(r, 'prophet-depiction', `it is a picture of ${e[1]}, ${never.get(e[1])!.says}`);
    // The edges of the picture itself, and what the records behind them show.
    const way = media && !r.flags?.includes('modern-dead') ? shows.get(r.id)?.never : undefined;
    if (way) say(r, 'prophet-depiction', `it is a picture of ${way.length > 1 ? showsWords(way[0]!, way.slice(1), never) : `${way[0]}, ${never.get(way[0]!)!.says}`}`);
  }
  // A picture takes after its record: what the record is, its picture shows.
  const picturesOf = new Map<string, string[]>();
  for (const m of recs) if (m.id.startsWith('media/')) for (const e of m.rel ?? []) if (e[0] === 'depicts') picturesOf.set(e[1], [...(picturesOf.get(e[1]) ?? []), m.id]);
  for (const r of recs) {
    if (r.id.startsWith('media/')) continue;
    const pictures = new Set([...(r.img ?? []), ...(picturesOf.get(r.id) ?? [])]);
    // The picture that a record which is never shown names as its own is one of it, as much as the picture that depicts it.
    if (never.has(r.id)) for (const id of pictures) { const m = byId.get(id); if (m && !m.flags?.includes('modern-dead')) say(m, 'prophet-depiction', `it is a picture of ${r.id}, ${never.get(r.id)!.says}`); }
    // So is the picture of a record that shows such a record: of the painting, of the film. A story shows nothing by itself (closed.ts).
    const showing = itShows(r.id);
    if (showing) for (const id of pictures) { const m = byId.get(id); if (m && !m.flags?.includes('modern-dead')) say(m, 'prophet-depiction', `it is a picture of ${showing}`); }
    if (!r.id.startsWith('object/')) continue;
    if (r.kind !== 'human-remains' && !remains.has(r.id) && !r.flags?.includes('human-remains')) continue;
    for (const id of pictures) { const m = byId.get(id); if (m) say(m, 'human-remains', `it is a picture of ${r.id}, the remains of a person`); }
  }
  return out;
}
let names: NameIndex | undefined;
