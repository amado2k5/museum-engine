// The words that say "a prophet, a Companion or a member of the Prophet's household", for the second look of the check
// `depiction`. They are not the marks of the ingest tools and do not come from schema/no-depiction.json: a look with the same
// eyes would miss the same things. They find too much on purpose; a person decides each hit by name, with a reason.
//
// The list of the prophets that the Qur'an names is written here, because no file of the engine had it: their names only, in
// their Arabic forms and in the forms of the Bible and of the languages of the museums. No text of the Qur'an is here.
//
// Texts are compared in the normal form of tools/safety/normalise.ts: no accents, no vowel marks, one form of each letter.
import { normalise } from '../safety/normalise.ts';

const fold = (s: string) => normalise(s, { join: true }).text;
const foldArabic = (s: string) => s.replace(/[\u0600-\u06ff]+/g, fold);
const latin = (s: string) => `(?<!\\p{Script=Latin})(?:${s})(?!\\p{Script=Latin})`;
const arabic = (s: string) => `(?<!\\p{Script=Arabic})(?:[وف]?[بلك]?)(?:${foldArabic(s)})(?!\\p{Script=Arabic})`;

/** The prophets that the Qur'an names: Latin forms, then Arabic script. A form that is an English word stands under `cased`. */
export const PROPHETS: readonly { latin: string; arab: string; cased?: string }[] = [
  { latin: 'adam|adem', arab: 'آدم' },
  { latin: 'idris|enoch|henoch|hanokh', arab: 'إدريس' },
  { latin: 'nuh|nooh|noah|noe', arab: 'نوح' },
  { latin: 'hud', arab: 'هود' },
  { latin: 'salih|saleh', arab: 'صالح' },
  { latin: 'ibrahim|ebrahim|abraham', arab: 'إبراهيم' },
  { latin: 'loth', cased: 'Lot(?! (?:\\d|no|of))|Lut', arab: 'لوط' },
  { latin: 'ismail|ismaeel|ismael|ishmael', arab: 'إسماعيل' },
  { latin: 'ishaq|ishak|isaac', arab: 'إسحاق|إسحق' },
  { latin: 'yaqub|yaqoub|yaqoob|yakub|yakup|jacob', arab: 'يعقوب' },
  { latin: 'yusuf|yusof|yousef|youssef|joseph', arab: 'يوسف' },
  { latin: 'ayyub|ayub|ayoub|eyyub|eyup', cased: 'Job', arab: 'أيوب' },
  { latin: 'shuayb|shuaib|syuaib|suayb|chouaib|jethro', arab: 'شعيب' },
  { latin: 'musa|moussa|moses|moise', arab: 'موسى' },
  { latin: 'harun|haroun|haroon|aaron', arab: 'هارون' },
  { latin: '(?:dhu ?a?l|zu ?l|zul) ?kifl[i]?|ezekiel', arab: 'ذو الكفل|ذا الكفل|ذوالکفل' },
  { latin: 'dawud|dawood|daoud|daud|davud|davut|david', arab: 'داود|داوود' },
  { latin: 'sulayman|sulaiman|suleiman|suleyman|soliman|solomon|salomon', arab: 'سليمان' },
  { latin: 'ilyas|elijah|elias|elie', arab: 'إلياس' },
  { latin: 'al ?yasa|elyesa|ilyasa|elisha|elisee', arab: 'اليسع' },
  { latin: 'yunus|younes|younous|jonah|jonas', arab: 'يونس' },
  { latin: 'zakari?y+ah?|zakaria|zekeriya|zechariah|zachariah?|zacharie', arab: 'زكريا|زكرياء' },
  { latin: 'yahya|yahia|john the baptist|jean baptiste', arab: 'يحيى' },
  { latin: 'isa|issa|jesus', arab: 'عيسى' },
  { latin: 'muhamm[ae]d|moham+[ae]d|mahomet', arab: 'محمد' },
];
const LAST = PROPHETS.length - 1;
const names = (list: typeof PROPHETS) => ({
  latin: list.map((p) => p.latin).join('|'),
  cased: list.flatMap((p) => p.cased ?? []).join('|'),
  arab: list.map((p) => p.arab).join('|'),
});
const ALL = names(PROPHETS);

/** Wordings, in English, French, Turkish, Indonesian, Arabic, Urdu and Persian. */
const OF_THE_PROPHET = 'wife|wives|widow|daughters?|sons?|grandsons?|granddaughters?|grandchild(?:ren)?|uncle|aunt|cousin|family|household|descendants?';
const WORDING = new RegExp([
  latin([
    'prophets?|prophetess(?:es)?|(?:messenger|apostle)s? of (?:god|allah)|companions? of (?:the )?(?:holy )?(?:messenger|muhamm[ae]d|moham+[ae]d)',
    `(?:${OF_THE_PROPHET}) of (?:muhamm[ae]d|moham+[ae]d)(?= *(?:$|[^\\p{L} ]|(?:and|the|who|from|in|by|to|at) ))`,
    'sahaba[ht]?s?|sahabi(?:yya|yyat|yah|at)?|mothers? of (?:the )?believers|(?:ahl|ehl|al|people) ?(?:al|ul|el|i|e|of the)? ?(?:bayt|bait|beyt|beit)|ehlibeyt',
    'prophet(?:e|es|esse|esses)|compagnons? du prophete|(?:envoye|messager|apotre) (?:de dieu|d allah)|meres? des croyants|gens de la maison',
    'peygamber\\w*|resulullah\\w*|sahab[ei]\\w*|(?:muminlerin|inananlarin) anne\\w*|ummu ?l ?mu ?minin',
    '(?<!(?:ghulam|gulam|abd al|abd an|abd un|abd el|abdul|abdel|abdun|abdunn|nur|noor|nour) )nabi|nabiyullah|rasulullah|rasul allah|para rasul|sahabat|ummul muk?minin|ibu(?:nda)? (?:orang(?: orang)? (?:yang )?beriman|kaum mu ?kminin)|istri nabi|putri nabi|cucu nabi',
  ].join('|')),
  arabic('(?<!(?:عبد|غلام) )(?:ال|لل)?نبي|النبوية|(?:ال)?أنبياء|رسول الله|رسولِ خدا|(?:ال|لل)?صحابي(?:ة|ات)?|(?:ال|لل)?صحابة|أصحاب (?:النبي|الرسول)|أم(?:هات)? المؤمنين|(?:أهل|آل) ?(?:ال)?بيت|(?:ال)?پیغمبر(?:وں|ان)?|پیامبر(?:ان)?|صحابہ|صحابیہ|اہل ?بیت'),
].join('|'), 'u');
/** "a Companion", with its capital; not a Companion of an order of knighthood. */
const COMPANION = /(?<!\p{L})Companions?(?!\p{L}| of (?:the )?(?:Most |Order|Bath|Honou?r|Distinguished|Indian|Star|Imperial))/u;

const HONOUR = '(?:prophet|prophete|nabi|nebi|hazrat|hazreti|hadrat|hz|sayyidina|sayyiduna|sidna|saint|st|imam|patriarch|king)';
/** A title of honour in front of the name of a prophet, or the salutation behind it. */
const HONOURED = new RegExp(`${latin(`(?:hazrat|hazreti|hadrat|hz\\.?|nebi|nabi|sayyidina|sidna|nabiyullah) (?:${ALL.latin}|lut|lot)`)}|${latin(`(?:${ALL.latin}) (?:alayhi ?s ?salam|aleyhisselam|alaihis ?salam|a\\. ?s\\.|pbuh|\\(as\\)|\\(a\\. ?s\\.\\)|saw)`)}|${arabic(`(?:حضرت|سيدنا|نبي الله) (?:${ALL.arab})`)}|${arabic(`(?:${ALL.arab}) (?:عليه|علیہ|صلى الله)`)}`, 'u');
/** The whole of a name is that of a prophet, with nothing beside it but what tells which one. */
const WHOLE = new RegExp(`^(?:${HONOUR}\\.? )*(?:${ALL.latin}|lut|lot|job)(?:,? \\(?(?:in islam|(?:the |le |der )?(?:prophet|prophete|patriarch|baptist)|peygamber|(?:al |el )?khalil(?: ?ullah| allah)?|al masih|christ|(?:ibn|bin|b\\.|son of) (?:maryam|mary|imran|amram|ishaq|isaac|yaqub|jacob|ibrahim|abraham|dawud|david|zakariyya|zakariya|matta|amittai|abd ?allah|abdullah)|of nazareth|biblical figure)\\)?)*$`, 'u');
const WHOLE_ARABIC = new RegExp(`^(?:(?:النبي|نبي الله|حضرت|سيدنا|پیامبر|پیغمبر) )*(?:${ALL.arab})(?: (?:عليه السلام|علیہ السلام|الخليل|خليل الله|المسيح|(?:بن|ابن) (?:مريم|عمران|إسحاق|يعقوب|إبراهيم|داود|زكريا|متى|عبد ?الله)))*$`.replace(/[\u0600-\u06ff]+/g, fold), 'u');

/** Capitalised words that stand beside a holy name in the title of a picture and are no part of a person's name. */
const SCENE = /^(?:(?:Enthron|Seat|Stand|Rid|Pray|Preach|Receiv|Ascen|Flee|Leav|Enter|Speak|Address|Meet|Lead|Bless|Destroy|Cleans|Visit|Surround|Split|Plac|Lift|Solv|Rebuild|Call|Advanc|Exhort|Heal|Cur|Rais|Feed)(?:s|es|ed|d|ing|ting|ning|ding|ion)?|With|And|In|On|At|The|A|An|As|Before|After|Among|Amid|From|To|By|Being|Is|Are|Has|His|Surah?|Angels?|Buraq|Birth|Death|Vision|Night|Page|Folio|Miniature|Painting|Portrait|Scene|Of|Le|La|Les|Et|Sur|Dan|Di|Ve|Christ|Islam)$/;
const PARTICLE = /^(?:ibn|bin|bint|b|al|el|ul|ud|ad|as|ash|an|bey|pasha|pasa|aga|agha|khan|han|efendi|effendi)$/i;

/** True when a name found at [from, to) stands by itself, and is not one part of the longer name of somebody else. */
function alone(cased: string, from: number, to: number): boolean {
  const before = /([\p{L}\p{N}.]+) $/u.exec(cased.slice(Math.max(0, from - 40), from))?.[1];
  const after = /^ ([\p{L}\p{N}.]+)/u.exec(cased.slice(to, to + 40))?.[1];
  const partOfName = (w: string | undefined) => w !== undefined && (PARTICLE.test(w) || (/^\p{Lu}/u.test(w) && !SCENE.test(w)));
  return !partOfName(before) && !partOfName(after);
}

const NAME = new RegExp(latin(ALL.latin), 'gu');
const NAME_CASED = new RegExp(latin(ALL.cased), 'gu');
const NAME_ARABIC = new RegExp(arabic(ALL.arab), 'gu');
const MUHAMMAD = new RegExp(`^(?:${PROPHETS[LAST]!.latin})$`, 'u');
const MUHAMMAD_ARABIC = new RegExp(`${fold(PROPHETS[LAST]!.arab)}$`, 'u');

/** What kind of text it is: the name of a person, a text about a person, or a text about a picture. */
export type Reading = 'name' | 'text' | 'picture';

/**
 * The first words of a text that say "a prophet, a Companion or the household", or nothing.
 *
 * The names of the prophets are among the commonest given names there are, so a name alone is read by what the text is:
 * - `name`, the name of a person: when it is the whole name ("Yusuf", "Isa ibn Maryam"), not when it is a part ("Yusuf Agha");
 * - `text`, a line about a person: when the name stands by itself ("a son of Jacob"), or with a title of honour;
 * - `picture`, the words of a picture: always. Muhammad alone is read as in `text`: every second name has it.
 */
export function holyWords(source: string, reading: Reading): string | undefined {
  // Both readings of an apostrophe: "Shu'ayb" is one word, "l'épouse" is two.
  for (const n of [normalise(source, { join: true }), normalise(source)]) {
    const text = n.text.trim();
    const m = WORDING.exec(n.text) ?? COMPANION.exec(n.cased) ?? HONOURED.exec(n.text);
    if (m) return m[0].trim();
    if (WHOLE.test(text) || WHOLE_ARABIC.test(text)) return text;
    if (reading === 'name') continue;
    const found = [...[...n.text.matchAll(NAME)], ...[...n.cased.matchAll(NAME_CASED)]];
    for (const f of found) {
      const common = MUHAMMAD.test(f[0]);
      if ((reading === 'picture' && !common) || alone(n.cased, f.index, f.index + f[0].length)) return f[0];
    }
    if (reading === 'picture') for (const f of n.text.matchAll(NAME_ARABIC)) if (!MUHAMMAD_ARABIC.test(f[0])) return f[0];
  }
  return undefined;
}
