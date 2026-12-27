// The queue of the pictures that a person must see before the museum makes a record of them (contracts/commons.md, section 8). Pure functions: which of the five groups a picture
// of Wikimedia Commons or of another holder stands in, by the words of its title, its description and every one of its categories, and which readers' lines let it out again.
//
//   A  modern dead, wounded or detained people     B  human remains     C  a prophet or a Companion     D  a religious subject that can hold a figure     E  people, from 1900 or undated
//
// The words find too much on purpose: a wrong word costs one look, a missing one costs a published picture. HOLY and PEOPLE are the two lists of the contract, word for word. The further
// lists hold the same things in the other languages in which Commons describes the pictures of these countries: the second reader of the order E-13 found that flags read in English
// alone miss most of them. No word is a verdict: it asks for a look.
import { modernDeadWord } from '../../check/depiction-modern.ts';
import { isAuthor, twoReaders, type Look } from '../../safety/pictures/lines.ts';
import { commonsFlagWords, fileTitle, plain, rawCategories, type Sidecar } from './commons-media.ts';
import { wordPattern } from './commons-places.ts';
import { holderWords } from './holder-words.ts';
import { foldStatement } from './licence-class.ts';
import type { MediaReview } from './media-review.ts';

export const GROUPS = ['A', 'B', 'C', 'D', 'E'] as const;
export type Group = (typeof GROUPS)[number];
export const GROUP_NAMES: Record<Group, string> = { A: 'modern dead, wounded or detained people', B: 'human remains', C: 'a prophet or a Companion', D: 'a religious subject that can hold a figure', E: 'people, from 1900 or without a year' };

const plurals = (...words: string[]): string[] => words.flatMap((w) => (w.includes('(') ? [w.replace(/\([^)]*\)/, ''), w.replace(/[()]/g, '')] : [w]));
/** Section 8 of the contract, the list `holy`. */
export const HOLY = plurals('christ', 'jesus', 'virgin', 'mary', 'madonna', 'theotokos', 'saint(s)', 'st.', 'apostle(s)', 'angel(s)', 'gabriel', 'deesis', 'nativity', 'anastasis', 'prophet(s)', 'muhammad', 'mohammed', 'mahomet', "mi'raj",
  'siyer', 'ali', 'fatima', 'hasan', 'husayn', 'hussein', 'abraham', 'moses', 'noah', 'adam', 'solomon', 'joseph', 'jonah', 'icon(s)', 'fresco(es)', 'fresco', 'mosaic(s) of', 'miniature(s)', 'dervish*');
/** Section 8 of the contract, the list `people`. */
export const PEOPLE = plurals('portrait(s)', 'group(s)', 'people', 'person(s)', 'man', 'men', 'woman', 'women', 'boy(s)', 'girl(s)', 'child', 'children', 'soldier(s)', 'troops', 'officer(s)', 'crowd(s)', 'refugee(s)', 'family', 'families',
  'orphan(s)', 'dervish*', 'lady', 'ladies', 'sultan(s)', 'pasha', 'king(s)', 'queen(s)', 'president(s)', 'minister(s)', 'delegat*', 'student(s)', 'worker(s)', 'prisoner(s)', 'sailor(s)', 'general', 'marshal', 'insan*', 'kadın*', 'çocuk*',
  'asker*', 'femme(s)', 'homme(s)', 'enfant(s)', 'soldat(s)', 'soldaten', 'personen', 'frauen', 'männer', 'kinder');

/** The dead, the wounded and the detained in the languages that schema/modern-dead.json and holder-words.ts do not read. */
export const ALSO_DEAD = [
  'soykırım*', 'savaş esir*', 'ölüm yürüyüş*', 'mülteci*', 'muhacir*', 'death march*', 'refugee*', 'orphan*', 'wounded*', 'hospital ship*', 'casualt*', 'burial of', 'burying', 'prisoners of war', 'pow', 'pows',
  'لاجئ', 'لاجئون', 'لاجئين', 'لاجئات', 'أيتام', 'إبادة', 'پناهنده', 'پناہ گزین', 'یتیم', 'یتیمان', 'نسل کشی', 'pengungsi', 'genosida',
  'мертв*', 'мёртв*', 'погибш*', 'убит*', 'раненые', 'раненых', 'раненый', 'пленн*', 'военнопленн*', 'труп', 'трупы', 'трупов', 'казнь', 'казни', 'казнен*', 'беженц*', 'беженец', 'геноцид*', 'заключенн*', 'жертв*', 'похорон*', 'сирот*',
  'ցեղասպանութ*', 'զոհ*', 'սպանված*', 'որբ*', 'գաղթական*', 'դիակ*', 'կոտորած*', 'բանտարկյալ*',
  'νεκρ*', 'τραυματ*', 'αιχμαλωτ*', 'προσφυγ*', 'γενοκτονια*', 'σφαγη*', 'θυμα', 'θυματα', 'κρατουμεν*',
  'muerto*', 'muerta*', 'herido*', 'herida*', 'cadáver*', 'prisionero*', 'refugiado*', 'fusilado*', 'ahorcado*', 'genocidio*', 'víctima*', 'preso', 'presos', 'huérfano*',
  'morti', 'morto', 'ferito', 'feriti', 'cadavere', 'cadaveri', 'prigionier*', 'profugh*', 'fucilat*', 'impiccat*', 'vittim*', 'orfani', 'mortos', 'feridos', 'prisioneiro*',
  'dödade', 'sårade', 'flyktingar', 'fångar', 'folkmord*', 'völkermord*', 'waise*', 'waisen*', 'begräbnis*', 'génocide*', 'orphelin*', 'volkerenmoord*',
  'הרוגים', 'פצועים', 'שבויים', 'פליטים', 'גופה', 'גופות', 'רצח עם',
];
const ALSO_REMAINS = [
  'skull', 'skulls', 'skeleton*', 'mummy', 'mummies', 'mummified', 'human bones', 'ossuary', 'ossuaries', 'charnel*', 'relics of', 'catacomb*',
  'iskelet*', 'kafatas*', 'mumya*', 'insan kemik*', 'kemikleri', 'مومياء', 'مومياوات', 'جمجمة', 'جماجم', 'هيكل عظمي', 'هياكل عظمية', 'رفات', 'عظام بشرية', 'اسکلت', 'جمجمه', 'مومیایی', 'ڈھانچہ', 'کھوپڑی', 'ممی', 'حنوط شده',
  'череп', 'черепа', 'черепов', 'скелет*', 'мумия', 'мумии', 'останки', 'մումիա*', 'կմախք*', 'գանգ', 'σκελετ*', 'κρανι*', 'μουμια*', 'οστα',
  'calavera*', 'esqueleto*', 'cráneo*', 'momia*', 'restos humanos', 'scheletr*', 'teschio', 'teschi', 'mummia', 'resti umani', 'caveira*', 'múmia*', 'tengkorak*', 'kerangka manusia', 'mumi', 'skelett*', 'schädel*', 'crâne*',
];
const ALSO_PROPHET = [
  // A name that many people bear counts here only with a word of honour or of rank: the name alone stands in the group D.
  'peygamber*', 'resulullah', 'hz.', 'hazreti*', 'hazret-i', 'mesih', 'isa mesih', 'meryem ana', 'bakire meryem', 'mevlid-i nebi', 'siyer-i nebi*', 'miraç', 'miraçname*', 'miraj*', "mi'rac*", "mi'raj*", 'buraq', 'burak', 'ascension of muhammad',
  'companions of', 'sahabe*', 'ehl-i beyt', 'kerbela*', 'karbala*', 'prophet*', 'pantocrator*', 'pantokrator*', 'virgin and child', 'maryam', 'messiah',
  'النبي', 'نبي', 'أنبياء', 'الأنبياء', 'الرسول', 'رسول الله', 'المسيح', 'يسوع', 'السيدة العذراء', 'مريم العذراء', 'العذراء', 'الصحابة', 'صحابي', 'الإمام علي', 'الإمام الحسين', 'البراق', 'المعراج', 'كربلاء', 'پیامبر*', 'پیغمبر*', 'پيغمبر*', 'حضرت', 'امام علی', 'امام حسین', 'کربلا', 'معراج', 'نبی', 'رسول',
  'пророк*', 'христос', 'христа', 'христу', 'иисус*', 'богородиц*', 'богоматер*', 'дева мария', 'девы марии', 'распяти*', 'мухаммед*', 'մարգարե*', 'քրիստոս*', 'հիսուս*', 'աստվածածին*', 'աստուածածին*',
  'χριστ*', 'ιησου*', 'παναγια*', 'θεοτοκ*', 'προφητ*', 'παντοκρατ*', 'σταυρωση*', 'cristo', 'jesús', 'gesù', 'virgen', 'vergine', 'virgem', 'madonna*', 'profeta*', 'crucifixi*', 'crocifissi*', 'crucifica*', 'nabi', 'rasul*', 'rasulullah', 'maryam*',
  'ქრისტ*', 'ღვთისმშობელ*', 'ישו', 'הנביא', 'נביא*',
];
const ALSO_HOLY = [
  'mosaic', 'mosaics', 'mural', 'murals', 'last judg*', 'altarpiece*', 'wall painting*', 'duvar resim*', 'duvar resmi*', 'wandmalerei*', 'peinture murale', 'peintures murales', 'illuminated manuscript*', 'manuscript illumination*', 'iconostasis', 'evangeliary', 'sibyl', 'martyrdom', 'archangel*', 'evangelist*', 'patriarch*', 'halo', 'nimbus', 'imam', 'imams', 'caliph', 'caliphs', 'umar', 'omar', 'uthman', 'osman', 'abu bakr', 'khadija', 'aisha', 'bilal', 'hamza', 'zaynab',
  'husain', 'hassan', 'muhammed', 'mehmed the prophet', 'ibrahim', 'musa', 'isa', 'yusuf', 'nuh', 'süleyman', 'sulayman', 'davud', 'dawud', 'yunus', 'david', 'isaac', 'jacob', 'daniel', 'elijah', 'john the baptist',
  'fresk*', 'ikona*', 'ikonlar*', 'mozaik*', 'mozaiğ*', 'minyatür*', 'melek*', 'havari*', 'azize', 'azizler', 'derviş*', 'أيقونة', 'أيقونات', 'فسيفساء', 'منمنمة', 'منمنمات', 'جدارية', 'قديس', 'قديسين', 'القديس', 'ملاك', 'الملاك', 'درويش', 'دراويش', 'علي', 'فاطمة', 'الحسين', 'الحسن', 'محمد', 'نگارگری', 'مینیاتور', 'شمایل', 'فرشته', 'درویش', 'موزاییک', 'علی', 'فاطمه', 'حسین', 'حسن',
  'икон*', 'фреск*', 'мозаик*', 'миниатюр*', 'святой', 'святая', 'святые', 'святого', 'ангел*', 'архангел*', 'апостол*', 'дервиш*', 'սուրբ', 'սբ', 'հրեշտակ*', 'մանրանկար*', 'որմնանկար*', 'սրբապատկեր*', 'առաքյալ*', 'αγιος', 'αγια', 'αγιου', 'αγιοι', 'αγγελ*', 'αρχαγγελ*', 'αποστολ*', 'εικονα', 'εικονες', 'ψηφιδωτ*', 'τοιχογραφι*',
  'icono*', 'icona', 'icone', 'icône*', 'ikone*', 'ikonen*', 'fresque*', 'fresken', 'freske', 'freskomalerei', 'affresc*', 'mosaique*', 'mosaïque*', 'mosaik*', 'mosaico*', 'mosaici', 'miniatur*', 'miniaturen', 'enluminure*', 'miniatura*', 'miniaturas', 'san', 'santa', 'santo', 'santi', 'santos', 'derviche*', 'derwisch*', 'derwish*', 'malaikat', 'wali', 'whirling',
];
const ALSO_PEOPLE = [
  'emperor*', 'empress*', 'prince', 'princes', 'princess*', 'bey', 'padişah*', 'vizier*', 'politician*', 'actor*', 'actress*', 'singer*', 'musician*', 'dancer*', 'player*', 'footballer*', 'athlete*', 'tourist*', 'visitor*', 'pilgrim*', 'worshipper*', 'vendor*', 'seller*', 'farmer*', 'villager*', 'peasant*', 'nomad*', 'bride*', 'wedding*',
  'parade*', 'protest*', 'demonstration*', 'rally', 'crew', 'army', 'regiment*', 'nurse*', 'patient*', 'teacher*', 'pupil*', 'schoolchild*', 'baby', 'babies', 'infant*', 'youth*', 'teenager*', 'passenger*', 'fisherm*', 'shepherd*', 'porter*', 'servant*', 'slave*', 'pilot*', 'astronaut*', 'cosmonaut*', 'self-portrait*', 'selfie*', 'costume*', 'imam*',
  'kız*', 'erkek*', 'adam*', 'aile*', 'öğrenci*', 'işçi*', 'halk*', 'portre*', 'yetim*', 'gelin*', 'düğün*', 'paşa*', 'başkan*', 'subay*', 'رجل', 'رجال', 'امرأة', 'نساء', 'طفل', 'أطفال', 'جندي', 'جنود', 'بنات', 'ناس', 'عائلة', 'بورتريه', 'صورة شخصية', 'رئيس', 'ملك', 'سلطان', 'زن', 'زنان', 'مرد', 'مردان', 'مردم', 'کودک', 'کودکان', 'سرباز', 'سربازان', 'پرتره', 'لوگ', 'عورت', 'بچے',
  'люди', 'людей', 'женщин*', 'мужчин*', 'дети', 'детей', 'ребенок', 'солдат*', 'портрет*', 'семья', 'офицер*', 'մարդ', 'մարդիկ', 'կին', 'կանայք', 'երեխա*', 'զինվոր*', 'դիմանկար*', 'ընտանիք*', 'ανθρωπ*', 'γυναικ*', 'ανδρ*', 'παιδι*', 'στρατιωτ*', 'πορτραιτ*', 'οικογενει*',
  'mann', 'frau', 'kind', 'mädchen', 'junge', 'jungen', 'leute', 'menschen', 'familie*', 'porträt*', 'portrait*', 'bildnis*', 'soldat*', 'famille*', 'fille', 'filles', 'garçon*', 'gens', 'personnes', 'paysan*', 'ouvrier*', 'mujer*', 'hombre*', 'niño*', 'niña*', 'retrato*', 'soldado*', 'personas', 'uomo', 'uomini', 'donna', 'donne', 'bambin*', 'ritratto', 'ritratti', 'soldati', 'mensen', 'vrouw*', 'mannen', 'kinderen', 'portret*',
  'orang', 'laki-laki', 'perempuan', 'wanita', 'anak-anak', 'potret', 'tentara', 'keluarga',
];

const ARABIC = /\p{Script=Arabic}/u;
/** The pattern of a list over folded text: whole words, `*` for any ending; before an Arabic word the article and the short words that are written with it. */
function pattern(words: readonly string[]): RegExp {
  const forms = [...new Set(words.map((w) => (w.endsWith('*') ? `${foldStatement(w.slice(0, -1))}*` : foldStatement(w))))].filter((w) => w.replace('*', ''));
  const latin = wordPattern(forms.filter((w) => !ARABIC.test(w))).source;
  const arabic = forms.filter((w) => ARABIC.test(w)).sort((a, b) => b.length - a.length).map((w) => (w.endsWith('*') ? `${w.slice(0, -1)}\\p{L}*` : w)).join('|');
  return new RegExp(arabic ? `${latin}|(?<![\\p{L}\\p{N}])(?:[وف]?[بلك]?(?:ال)?|لل)(?:${arabic})(?![\\p{L}\\p{N}])` : latin, 'iu');
}
const P = { holy: pattern(HOLY), people: pattern(PEOPLE), dead: pattern(ALSO_DEAD), remains: pattern(ALSO_REMAINS), prophet: pattern(ALSO_PROPHET), alsoHoly: pattern(ALSO_HOLY), alsoPeople: pattern(ALSO_PEOPLE) };
const word = (re: RegExp, folded: string): string | undefined => re.exec(folded)?.[0]?.trim();

/** The words of a picture, whoever holds it. */
export type Words = { title: string; description?: string; categories?: readonly string[]; date?: string };
/** The categories that speak of the licence alone: "Author died more than 100 years ago public domain images" is no word about a dead person. */
const OF_THE_LICENCE = /^(?:PD(?:[- ]|$)|CC[- ]|GFDL|License migration|Author died|Files with|Images with|Pages with|Media missing|Self-published|Uploaded with)/i;
export const wordsOfSidecar = (s: Sidecar): Words => ({ title: fileTitle(s.title), description: plain(s.description), categories: rawCategories(s).filter((c) => !OF_THE_LICENCE.test(c)), date: (s.date ?? '').split(/date QS:/)[0]!.trim() });

/** The years that a text states, 1000 to 2099, as the rule of the pictures reads them. */
const yearsOf = (text: string | undefined): number[] => [...(text ?? '').matchAll(/(?<!\d)(1[0-9]{3}|20[0-9]{2})(?!\d)/g)].map((m) => Number(m[1]));
/** A category that dates what the picture shows: "1915 in Turkey", "1920s photographs". */
const DATED = /^(?:19|20)\d\d(?:s|\s)/;
/**
 * Whether a picture is of 1900 or later, or states no year that can be read. A year of 1900 or later in the date, or in a category that begins with its year, counts also beside an
 * older one: a doubt asks for a look.
 */
export function isModern(w: Words): boolean {
  const years = yearsOf(w.date);
  return !years.length || years.some((y) => y >= 1900) || Boolean(w.categories?.some((c) => DATED.test(c)));
}

export type Marks = {
  /** The museum put the whole set into the group A. */
  wholeSetInA?: string;
  /** The record file warns of people who can be known, or the subject is a person. */
  people?: string;
  /** What the line of the harvest says of remains. */
  remains?: string;
  /** What the file itself says it depicts: a record of the modern dead, or another one that is never shown. */
  dead?: string;
  holy?: string;
  /** What the rule of the pictures says of a name or of a kind of picture that can hold a figure (tools/safety/pictures/rule.ts). */
  figure?: string;
};
export type Queued = { group: Group; word: string };
/** The groups of a picture, each with the first word that put it there, in the order of the letters. */
export function groupsOf(w: Words, marks: Marks = {}): Queued[] {
  const texts = [w.title, w.description ?? '', ...(w.categories ?? [])].filter(Boolean);
  const all = texts.map(foldStatement).join(' | ');
  const modern = isModern(w);
  const own = holderWords(...texts);
  const flags = new Map(commonsFlagWords({ title: w.title, description: w.description, categories: (w.categories ?? []).join('|') }).map((f) => [f.flag, f.why]));
  const found: Record<Group, string | undefined> = {
    A: marks.wholeSetInA ?? marks.dead ?? (modern ? modernDeadWord(texts.join(' | ')) ?? own.dead ?? word(P.dead, all) : undefined),
    B: marks.remains ?? flags.get('human-remains') ?? own.remains ?? word(P.remains, all),
    C: marks.holy ?? flags.get('prophet-depiction') ?? own.prophet ?? word(P.prophet, all),
    D: word(P.holy, all) ?? own.holy ?? word(P.alsoHoly, all) ?? marks.figure,
    E: marks.people ?? (modern ? word(P.people, all) ?? word(P.alsoPeople, all) : undefined),
  };
  return GROUPS.flatMap((group) => (found[group] === undefined ? [] : [{ group, word: found[group] }]));
}

/** The lists of the readers, as an importer has them. `by`: the importer, which is never a reader. */
export type Readers = { review: Pick<MediaReview, 'seen' | 'entries'>; looks: ReadonlyMap<string, Look>; by: string };
/**
 * Whether a group has the decision that the contract asks for: A two readers (nobody is there, or nobody is dead, wounded or detained); B a review mark, or the date of the remains, by two readers; C a cleared
 * word by two readers, or the flag, which keeps the record and gives no file; D two readers who saw no prophet and no Companion; E one reader.
 */
export function decided(group: Group, id: string, { review, looks, by }: Readers): boolean {
  const look = looks.get(id);
  const says = (two: boolean, ...answers: Look['answer']): boolean => Boolean(look && !look.closesOnly && !isAuthor(look.reader, { prov: { by } }) && (!two || twoReaders(look)) && look.answer.some((a) => answers.includes(a)));
  const listed = (list: 'flag' | 'clear') => review.entries.find((e) => e.list === list && e.id === id && e.flag === 'prophet-depiction');
  if (group === 'A') return says(true, 'no-people', 'people-alive-and-free');
  if (group === 'B') { const seen = review.seen.get(id); return Boolean(seen?.saw && seen.second) || says(true, 'remains-before-1900'); }
  if (group === 'C') { const clear = listed('clear'); return Boolean(listed('flag') || (clear?.reader && clear.saw && clear.second)); }
  if (group === 'D') return Boolean(listed('flag')) || says(true, 'no-figure');
  return says(false, 'no-people', 'people-alive-and-free');
}
/** The groups that still wait for a reader. */
export const waitingGroups = (groups: readonly Queued[], id: string, readers: Readers): Queued[] => groups.filter((g) => !decided(g.group, id, readers));
