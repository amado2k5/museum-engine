// What Wikimedia Commons says of the PHOTOGRAPH, beside what it says of the thing in it (contracts/commons.md, section 4, rules 5 to 8). A picture of an old coin has two rights: the
// coin is free because its maker died long ago, and the photograph belongs to whoever took it. The line of the harvest gives one of the two. This file finds the other one in the names
// of the categories and of the templates, and the marks that say that somebody disputes the file. Every doubt holds the picture; nothing here opens one. Pure functions.
import { categoriesOf, creditOf, fileTitle, makerName, plain, sourceHost, type Sidecar } from './commons-media.ts';
import { normaliseLicence } from './licence.ts';
import { foldStatement } from './statement.ts';
import { foldedWords } from './word-pattern.ts';

// ── The licence of the photograph. ────────────────────────────────────────────────────────────────────────

export type PhotographLicence = { cls: 'cc-by' | 'cc-by-sa' | 'cc0'; version: string; name: string; url: string; /** The names that say it. */ words: string[] };
/** `Cc-by-sa-3.0`, `CC-BY-SA-3.0-IGO`, `Cc-by-sa-3.0,2.5,2.0,1.0`, `Cc-by-sa-3.0-migrated`, `Cc-by-2.0-fr`. Of several versions the first is the newest, and it is taken. */
const CC = /^cc[- ]by(-sa)?-(\d\.\d)(?:,\d\.\d)*(?:-(?:migrated|([a-z]{2,3})))?$/i;
const ZERO = /^cc[- ]?(?:zero|0)$/i;
/** Another name of such a licence: one without a version, or one that forbids a use. Only a helper of the layout says nothing. */
const CC_ANY = /^cc[- ]by(?![\p{L}\d])/iu;
const HELPER = /(?:^|[- ])(?:layout|footer|text)$/i;
/** Licences for the photograph that the museum does not copy: the text of the GFDL would have to stand beside each picture. */
const OTHER = /^(?:GFDL(?!-disclaimers)|FAL$|Free Art License|Attribution$|Attribution only license$|Licence Ouverte)/i;

/**
 * The licence that the names of a file give for the photograph. Of several the strictest that can be copied counts, because it asks for the most: BY-SA, BY, CC0. `hold`: they name a
 * licence, and none of them can be copied. Nothing when no name speaks of a licence.
 */
export function photographLicence(names: readonly string[]): PhotographLicence | { hold: string } | undefined {
  const found: PhotographLicence[] = [];
  let other: string | undefined;
  for (const n of names) {
    if (HELPER.test(n)) continue;
    const m = CC.exec(n);
    if (m) {
      const [sa, version, where] = [Boolean(m[1]), m[2]!, m[3]?.toLowerCase()];
      const name = `CC BY${sa ? '-SA' : ''} ${version}${where ? ` ${where === 'igo' ? 'IGO' : where}` : ''}`;
      const read = normaliseLicence(name);
      const cls = sa ? 'cc-by-sa' : 'cc-by';
      if (read.cls === cls && read.version === version) { found.push({ cls, version, name, url: `https://creativecommons.org/licenses/by${sa ? '-sa' : ''}/${version}/${where ? `${where}/` : ''}`, words: [n] }); continue; }
    }
    if (ZERO.test(n)) found.push({ cls: 'cc0', version: '1.0', name: 'CC0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', words: [n] });
    else if (CC_ANY.test(n) || OTHER.test(n)) other ??= n;
  }
  const rank = (l: PhotographLicence): number => ['cc0', 'cc-by', 'cc-by-sa'].indexOf(l.cls) * 10 + Number(l.version);
  const best = found.sort((a, b) => rank(b) - rank(a))[0];
  if (best) return { ...best, words: [...new Set(found.filter((l) => l.name === best.name).flatMap((l) => l.words))] };
  return other === undefined ? undefined : { hold: other };
}

/**
 * The file with the licence of its photograph in the place of "Public domain", for the reader of the sidecar and for the record; or nothing, when nobody can be named as its maker.
 * The field `artist` often names the painter, so the line of the photographer is read too: "Scanned by …", "photo by …", the holder, the place where the file comes from.
 */
export function photographSidecar(s: Sidecar, lic: PhotographLicence, names: readonly string[]): (Sidecar & { photographer?: string }) | undefined {
  const own = { ...s, license: lic.name, license_url: lic.url };
  const credit = plain((s.credit ?? '').split('\n')[0]);
  const artist = makerName(s.artist);
  const by = /\b(?:scanned|scan|photo|photograph|photographed|foto|picture|image)\s*(?:by|:|von|par)\s*:?\s*(.+?)(?=\s+from\b|\s+of\b|[,;:(]|$)/i.exec(credit)?.[1]?.trim();
  const maker = makerName(by) ?? (/^(?:own work|self-photographed|self-made|photograph)\b/i.test(credit) ? undefined : makerName(creditOf(s.credit)) ?? sourceHost(s.credit));
  if (maker) return maker === artist ? own : { ...own, photographer: maker };
  // Without another name the field "artist" names the maker of the photograph only where the uploader says that the work is their own.
  const self = /^(?:own work|self-photographed|self-made|photograph)\b/i.test(credit) || names.some((n) => /^Self(?:-published work|-photographed)?$/i.test(n));
  return lic.cls === 'cc0' || (artist !== undefined && self) ? own : undefined;
}

// ── A reason that speaks of the object alone. ─────────────────────────────────────────────────────────────

/** A picture of a flat work is no work of its own where Commons says so. "PD-art-70-3d" says the opposite. */
const FLAT = /^(?:Licensed-)?PD-(?:art|scan)(?!.*3d)/i;
/** Things with a front and a back: whoever photographs one makes a photograph with rights of its own. */
const THINGS = foldedWords([
  'coin', 'coins', 'coinage', 'dirham', 'dirhams', 'dinar', 'dinars', 'drachm*', 'tetradrachm*', 'denarius', 'follis', 'solidus', 'medal', 'medals', 'medallion', 'medallions', 'statue', 'statues', 'statuette', 'statuettes', 'sculpture', 'sculptures', 'figurine', 'figurines',
  'bust', 'busts', 'reliefs', 'stele', 'steles', 'stela', 'stelae', 'sarcophagus', 'sarcophagi', 'tombstone*', 'gravestone*', 'headstone*', 'plate', 'plates', 'dish', 'dishes', 'bowl', 'bowls', 'vase', 'vases', 'jug', 'jugs', 'ewer', 'ewers', 'tankard*', 'jar', 'jars', 'tile', 'tiles',
  'ceramic', 'ceramics', 'pottery', 'fritware', 'glassware', 'metalwork', 'carpet', 'carpets', 'rug', 'rugs', 'kilim', 'kilims', 'textile', 'textiles', 'kaftan', 'kaftans', 'caftan', 'caftans', 'saddle', 'saddles', 'armour', 'armor', 'helmet', 'helmets', 'sword', 'swords', 'dagger', 'daggers', 'yatagan*',
  'jewellery', 'jewelry', 'necklace*', 'amulet*', 'cuneiform', 'candlestick*', 'incense burner*', 'astrolabe*', 'figural capital*', 'cannon', 'cannons', 'pistol', 'pistols', 'rifle', 'rifles',
  'monnaie', 'monnaies', 'médaille*', 'assiette*', 'tapis', 'münze', 'münzen', 'skulptur*', 'büste*', 'teppich*', 'teller', 'schale', 'sikke', 'sikkeler*', 'heykel*', 'halı', 'halılar*', 'çini', 'çiniler*', 'vazo*', 'miğfer*', 'kılıç*',
  'عملة', 'عملات', 'مسكوكات', 'تمثال', 'تماثيل', 'سجادة', 'خزف', 'سکه', 'مجسمه', 'فرش', 'монета', 'монеты', 'статуя', 'статуи', 'скульптур*', 'ковер', 'ковры', 'νομισμα*', 'αγαλμα*',
]);
const BUILDINGS = foldedWords(['building', 'buildings', 'mosque', 'mosques', 'church', 'churches', 'tower', 'towers', 'palace', 'palaces', 'castle', 'castles', 'fountain', 'fountains', 'monument', 'monuments', 'tomb', 'tombs', 'mausoleum*', 'temple', 'temples', 'fortress*', 'bridge', 'bridges', 'gate', 'gates', 'ruins', 'cami', 'camii', 'saray*', 'kale*', 'köprü*', 'mosquée*', 'église*', 'moschee*', 'kirche*', 'مسجد', 'جامع', 'قصر', 'قلعة']);
/** Words that say that the file is a drawing, a print, a page, or itself an old photograph: then the reason of the public domain is that of the picture. */
const PICTURES = foldedWords([
  'map', 'maps', 'chart', 'charts', 'atlas*', 'engraving*', 'etching*', 'drawing*', 'sketch*', 'painting', 'paintings', 'watercolour*', 'watercolor*', 'lithograph*', 'woodcut*', 'illustration', 'illustrations', 'illustrated', 'print', 'prints', 'postcard*', 'post card*', 'manuscript*', 'miniature', 'miniatures', 'fol', 'folio', 'folios', 'stamp', 'stamps', 'postmark*',
  'poster*', 'book', 'books', 'tour du monde', 'newspaper*', 'magazine*', 'album*', 'photograph', 'photographs', 'photographer*', 'photographs by', 'photographe*', 'negative*', 'albumen*', 'lccn', 'loc matpc', 'plan', 'plans', 'karte', 'karten', 'carte', 'cartes', 'harita*', 'gravure*', 'stich', 'gemälde*', 'zeichnung*', 'خريطة', 'карта', 'карты', 'in art', 'in engravings',
]);
const LCCN = /\b(?:lccn ?\d|loc matpc)/;
/** A year in which a photograph of today's museums cannot have been taken, and an old one can: 1839 to 1929. */
const OLD_PHOTOGRAPH = /(?<!\d)(?:1839|18[4-9]\d|19[0-2]\d)(?!\d)/;

/**
 * The word by which a file shows a thing that is not flat, when its reason speaks of that thing alone: no template says that the work is flat, and no word that the picture is a
 * drawing, a print, a page or an old photograph. Call it for the reasons of age only: a release and a government speak of the photograph itself. The title, the maker and the categories
 * are read, and not the description, which tells of the thing.
 */
export function thingAlone(s: Sidecar, names: readonly string[]): string | undefined {
  if (names.some((n) => FLAT.test(n))) return undefined;
  const text = foldStatement([fileTitle(s.title), plain(s.artist), ...categoriesOf(s)].join(' | '));
  if (PICTURES.test(text) || LCCN.test(text)) return undefined;
  // "1575" on a dish dates the dish. Only for a building does an old year say when the photograph was taken.
  const thing = THINGS.exec(text)?.[0] ?? (OLD_PHOTOGRAPH.test((s.date ?? '').split(/date QS:/)[0]!) ? undefined : BUILDINGS.exec(text)?.[0]);
  return thing?.trim();
}

// ── Marks that dispute a file, and the freedom of panorama. ───────────────────────────────────────────────

/** The marks of a running deletion request and of a licence that somebody disputes or cannot find. */
const DISPUTED_CATEGORY = /^(?:Deletion requests\b|Items with disputed copyright\b|Media without a (?:source|license)\b|Copyright violations\b)/i;
const DISPUTED_TEMPLATE = /^(?:Delete|Wrong license|Source missing|No permission(?: since)?|No source(?: since)?|No license(?: since)?|Copyvio|Copyright violation|Speedy ?delete)$/i;
const NO_FOP = /^(?:No[- ]?FoP|FoP[- ]?missing|Missing[- ]FoP)(?![\p{L}])/iu;
export type Mark = { group: 'disputed' | 'panorama'; word: string };
/** The mark for which a file is held, with its name. */
export function heldMark(categories: readonly string[], templates: readonly string[]): Mark | undefined {
  const disputed = categories.find((c) => DISPUTED_CATEGORY.test(c)) ?? templates.find((t) => DISPUTED_TEMPLATE.test(t));
  if (disputed) return { group: 'disputed', word: disputed };
  const panorama = [...templates, ...categories].find((n) => NO_FOP.test(n));
  return panorama ? { group: 'panorama', word: panorama } : undefined;
}
/** The countries whose freedom of panorama a file names: "FoP-Turkey" gives "Turkey". They hold nothing; the report counts them. */
export const panoramaOf = (templates: readonly string[]): string[] => [...new Set(templates.flatMap((t) => { const m = /^FoP-(?!Layout\b|missing\b)(.+)$/i.exec(t); return m ? [m[1]!] : []; }))];

/** The groups of the list of held files that this file adds to those of the public domain (pd-reason.ts). */
export const PHOTOGRAPH_GROUPS = ['photograph', 'other-licence', 'maker', 'disputed', 'panorama'] as const;
export type PhotographGroup = (typeof PHOTOGRAPH_GROUPS)[number];
export const PHOTOGRAPH_GROUP_NAMES: Record<PhotographGroup, string> = {
  photograph: 'licence of the photograph not stated', 'other-licence': 'the photograph has a licence that the museum does not copy', maker: 'the licence asks for the name of the maker, and the file names nobody',
  disputed: 'a deletion request, or a disputed licence', panorama: 'no freedom of panorama for what it shows',
};
