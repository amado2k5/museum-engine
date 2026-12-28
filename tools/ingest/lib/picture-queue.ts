// The queue of the pictures that a person must see before the museum makes a record of them (contracts/commons.md, section 8). Pure functions: which of the seven groups a picture
// of Wikimedia Commons or of another holder stands in, by the words of its title, its description and every one of its categories, and which readers' lines let it out again.
//
//   A  modern dead, wounded or detained people     B  human remains     C  a prophet or a Companion     D  a religious subject that can hold a figure, and every leaf of a manuscript
//   E  people, from 1900 or undated     F  a sign of an armed group: whose is it, and why is it in the museum?     G  nudity, in a photograph from 1900 or undated
//
// The words find too much on purpose: a wrong word costs one look, a missing one costs a published picture. HOLY and PEOPLE are the two lists of the contract, word for word. The further
// lists hold the same things in the other languages in which Commons describes the pictures of these countries: the second reader of the order E-13 found that flags read in English
// alone miss most of them. No word is a verdict: it asks for a look.
import { createHash } from 'node:crypto';
import { modernDeadWord } from '../../check/depiction-modern.ts';
import { isAuthor, twoReaders, type Look } from '../../safety/pictures/lines.ts';
import { categoriesOf, clip, commonsFlagWords, fileTitle, plain, rawCategories, type Sidecar } from './commons-media.ts';
import { holderWords } from './holder-words.ts';
import { foldStatement } from './licence-class.ts';
import type { MediaReview } from './media-review.ts';
import { foldedWords } from './word-pattern.ts';

export const GROUPS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
export type Group = (typeof GROUPS)[number];
export const GROUP_NAMES: Record<Group, string> = { A: 'modern dead, wounded or detained people', B: 'human remains', C: 'a prophet or a Companion', D: 'a religious subject that can hold a figure', E: 'people, from 1900 or without a year', F: 'a sign of an armed group', G: 'nudity, from 1900 or without a year' };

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
  // From the second reader of E-14. "Balkankrieg" stands on whole albums of a war that have no caption.
  'deceased', 'lying in state', 'survivors', 'suicide', 'assassinat*', 'deaths', 'reprisal*', 'in chains', 'darağac*', 'ölen', 'göçmen*', 'yetim*', 'نازح', 'نازحون', 'نازحين', 'آواره', 'آوارگان', 'مہاجرین', 'anak yatim', 'penjara', 'վիրավոր*', 'գերի*', 'նահատակ*', 'կախաղան*', 'թաղում*', 'повешен*', 'расстрел*', 'резн*', 'тела', 'κρεμασμ*', 'πτωμα*', 'κηδει*', 'φυλακισμ*', 'εκτελεσ*', 'ορφαν*', 'balkankrieg*',
];
const ALSO_REMAINS = [
  'skull', 'skulls', 'skeleton*', 'mummy', 'mummies', 'mummified', 'human bones', 'ossuary', 'ossuaries', 'charnel*', 'relics of', 'catacomb*',
  'iskelet*', 'kafatas*', 'mumya*', 'insan kemik*', 'kemikleri', 'مومياء', 'مومياوات', 'جمجمة', 'جماجم', 'هيكل عظمي', 'هياكل عظمية', 'رفات', 'عظام بشرية', 'اسکلت', 'جمجمه', 'مومیایی', 'ڈھانچہ', 'کھوپڑی', 'ممی', 'حنوط شده',
  'череп', 'черепа', 'черепов', 'скелет*', 'мумия', 'мумии', 'останки', 'մումիա*', 'կմախք*', 'գանգ', 'σκελετ*', 'κρανι*', 'μουμια*', 'οστα',
  'calavera*', 'esqueleto*', 'cráneo*', 'momia*', 'restos humanos', 'scheletr*', 'teschio', 'teschi', 'mummia', 'resti umani', 'caveira*', 'múmia*', 'tengkorak*', 'kerangka manusia', 'mumi', 'skelett*', 'schädel*', 'crâne*',
  'insan kalıntı*', 'tulang manusia', 'kerangka', 'استخوان انسان', 'ہڈیاں', 'кости', 'мощи', 'ոսկոր*', 'աճյուն*', 'λειψαν*', 'reliques', 'ossuaire*',
];
const ALSO_PROPHET = [
  // A name that many people bear counts here only with a word of honour or of rank: the name alone stands in the group D.
  'peygamber*', 'resulullah', 'hz.', 'hazreti*', 'hazret-i', 'mesih', 'isa mesih', 'meryem ana', 'bakire meryem', 'mevlid-i nebi', 'siyer-i nebi*', 'miraç', 'miraçname*', 'miraj*', "mi'rac*", "mi'raj*", 'buraq', 'burak', 'ascension of muhammad',
  'companions of', 'sahabe*', 'ehl-i beyt', 'kerbela*', 'karbala*', 'prophet*', 'pantocrator*', 'pantokrator*', 'virgin and child', 'maryam', 'messiah',
  'النبي', 'نبي', 'أنبياء', 'الأنبياء', 'الرسول', 'رسول الله', 'المسيح', 'يسوع', 'السيدة العذراء', 'مريم العذراء', 'العذراء', 'الصحابة', 'صحابي', 'الإمام علي', 'الإمام الحسين', 'البراق', 'المعراج', 'كربلاء', 'پیامبر*', 'پیغمبر*', 'پيغمبر*', 'حضرت', 'امام علی', 'امام حسین', 'کربلا', 'معراج', 'نبی', 'رسول',
  'пророк*', 'христос', 'христа', 'христу', 'иисус*', 'богородиц*', 'богоматер*', 'дева мария', 'девы марии', 'распяти*', 'мухаммед*', 'մարգարե*', 'քրիստոս*', 'հիսուս*', 'աստվածածին*', 'աստուածածին*',
  'χριστ*', 'ιησου*', 'παναγια*', 'θεοτοκ*', 'προφητ*', 'παντοκρατ*', 'σταυρωση*', 'cristo', 'jesús', 'gesù', 'virgen', 'vergine', 'virgem', 'madonna*', 'profeta*', 'crucifixi*', 'crocifissi*', 'crucifica*', 'nabi', 'rasul*', 'rasulullah', 'maryam*',
  'ქრისტ*', 'ღვთისმშობელ*', 'ישו', 'הנביא', 'נביא*',
  'عيسى', 'أبو بكر', 'عمر بن الخطاب', 'عثمان بن عفان', 'الخلفاء الراشدون', 'موسى', 'إبراهيم', 'صحابہ', 'ابوالفضل', 'meryem', 'isa', 'yesus', 'մարիամ*', 'моисей', 'shuaib', 'shu\'ayb', 'lot', 'job', 'hud', 'yahya', 'ömer', 'ebubekir', 'ayşe', 'hatice', 'hüseyin', 'selman',
];
const ALSO_HOLY = [
  'mosaic', 'mosaics', 'mural', 'murals', 'last judg*', 'altarpiece*', 'wall painting*', 'duvar resim*', 'duvar resmi*', 'wandmalerei*', 'peinture murale', 'peintures murales', 'illuminated manuscript*', 'manuscript illumination*', 'iconostasis', 'evangeliary', 'sibyl', 'martyrdom', 'archangel*', 'evangelist*', 'patriarch*', 'halo', 'nimbus', 'imam', 'imams', 'caliph', 'caliphs', 'umar', 'omar', 'uthman', 'osman', 'abu bakr', 'khadija', 'aisha', 'bilal', 'hamza', 'zaynab',
  'husain', 'hassan', 'muhammed', 'mehmed the prophet', 'ibrahim', 'musa', 'isa', 'yusuf', 'nuh', 'süleyman', 'sulayman', 'davud', 'dawud', 'yunus', 'david', 'isaac', 'jacob', 'daniel', 'elijah', 'john the baptist',
  'fresk*', 'ikona*', 'ikonlar*', 'mozaik*', 'mozaiğ*', 'minyatür*', 'melek*', 'havari*', 'azize', 'azizler', 'derviş*', 'أيقونة', 'أيقونات', 'فسيفساء', 'منمنمة', 'منمنمات', 'جدارية', 'قديس', 'قديسين', 'القديس', 'ملاك', 'الملاك', 'درويش', 'دراويش', 'علي', 'فاطمة', 'الحسين', 'الحسن', 'محمد', 'نگارگری', 'مینیاتور', 'شمایل', 'فرشته', 'درویش', 'موزاییک', 'علی', 'فاطمه', 'حسین', 'حسن',
  'икон*', 'фреск*', 'мозаик*', 'миниатюр*', 'святой', 'святая', 'святые', 'святого', 'ангел*', 'архангел*', 'апостол*', 'дервиш*', 'սուրբ', 'սբ', 'հրեշտակ*', 'մանրանկար*', 'որմնանկար*', 'սրբապատկեր*', 'առաքյալ*', 'αγιος', 'αγια', 'αγιου', 'αγιοι', 'αγγελ*', 'αρχαγγελ*', 'αποστολ*', 'εικονα', 'εικονες', 'ψηφιδωτ*', 'τοιχογραφι*',
  'icono*', 'icona', 'icone', 'icône*', 'ikone*', 'ikonen*', 'fresque*', 'fresken', 'freske', 'freskomalerei', 'affresc*', 'mosaique*', 'mosaïque*', 'mosaik*', 'mosaico*', 'mosaici', 'miniatur*', 'miniaturen', 'enluminure*', 'miniatura*', 'miniaturas', 'san', 'santa', 'santo', 'santi', 'santos', 'derviche*', 'derwisch*', 'derwish*', 'malaikat', 'wali', 'whirling',
  // A leaf, a folio, a miniature or an illustration of a manuscript waits whatever its year: many are named by the book alone, and the book holds prophets.
  'folio', 'folios', 'fol.', 'leaf from', 'leaf of', 'manuscript*', 'iskendername*', 'iskender name*', 'iskender-name*', 'zubdat*', 'zübdet*', 'hunername*', 'hünername*', 'silsilename*', 'falname*', 'kisas*', 'qisas*', 'surname-i*', 'shahnam*', 'şehname*', 'transfiguration', 'baptism', 'bible', 'our lady', 'преображен*', 'крещени*', 'codex', 'codices', 'el yazma*', 'yazma eser*', 'manuscrit*', 'handschrift*', 'buchmalerei*', 'manoscritto miniato', 'manoscritti miniati', 'codice miniato', 'manuscrito*', 'naskah*', 'مخطوط', 'مخطوطة', 'مخطوطات', 'نسخه خطی', 'рукопис*', 'ձեռագ*', 'χειρογραφ*', 'khamsa*', 'hamse*', 'zafarnama*', 'zafername*', 'kalila*', 'jami al-tawarikh*', 'menazilname*', 'acaib*', 'aja\'ib*', 'paintings in the topkap*', 'mawlid', 'mevlid*',
];
const ALSO_PEOPLE = [
  'emperor*', 'empress*', 'prince', 'princes', 'princess*', 'bey', 'padişah*', 'vizier*', 'politician*', 'actor*', 'actress*', 'singer*', 'musician*', 'dancer*', 'player*', 'footballer*', 'athlete*', 'tourist*', 'visitor*', 'pilgrim*', 'worshipper*', 'vendor*', 'seller*', 'farmer*', 'villager*', 'peasant*', 'nomad*', 'bride*', 'wedding*',
  'parade*', 'protest*', 'demonstration*', 'rally', 'crew', 'army', 'regiment*', 'nurse*', 'patient*', 'teacher*', 'pupil*', 'schoolchild*', 'baby', 'babies', 'infant*', 'youth*', 'teenager*', 'passenger*', 'fisherm*', 'shepherd*', 'porter*', 'servant*', 'slave*', 'pilot*', 'astronaut*', 'cosmonaut*', 'self-portrait*', 'selfie*', 'costume*', 'imam*',
  'kız*', 'erkek*', 'adam*', 'aile*', 'öğrenci*', 'işçi*', 'halk*', 'portre*', 'yetim*', 'gelin*', 'düğün*', 'paşa*', 'başkan*', 'subay*', 'رجل', 'رجال', 'امرأة', 'نساء', 'طفل', 'أطفال', 'جندي', 'جنود', 'بنات', 'ناس', 'عائلة', 'بورتريه', 'صورة شخصية', 'رئيس', 'ملك', 'سلطان', 'زن', 'زنان', 'مرد', 'مردان', 'مردم', 'کودک', 'کودکان', 'سرباز', 'سربازان', 'پرتره', 'لوگ', 'عورت', 'بچے',
  'люди', 'людей', 'женщин*', 'мужчин*', 'дети', 'детей', 'ребенок', 'солдат*', 'портрет*', 'семья', 'офицер*', 'մարդ', 'մարդիկ', 'կին', 'կանայք', 'երեխա*', 'զինվոր*', 'դիմանկար*', 'ընտանիք*', 'ανθρωπ*', 'γυναικ*', 'ανδρ*', 'παιδι*', 'στρατιωτ*', 'πορτραιτ*', 'οικογενει*',
  'mann', 'frau', 'kind', 'mädchen', 'junge', 'jungen', 'leute', 'menschen', 'familie*', 'porträt*', 'portrait*', 'bildnis*', 'soldat*', 'famille*', 'fille', 'filles', 'garçon*', 'gens', 'personnes', 'paysan*', 'ouvrier*', 'mujer*', 'hombre*', 'niño*', 'niña*', 'retrato*', 'soldado*', 'personas', 'uomo', 'uomini', 'donna', 'donne', 'bambin*', 'ritratto', 'ritratti', 'soldati', 'mensen', 'vrouw*', 'mannen', 'kinderen', 'portret*',
  'orang', 'laki-laki', 'perempuan', 'wanita', 'anak-anak', 'potret', 'tentara', 'keluarga',
  'صبي', 'فتاة', 'عمال', 'عائلات', 'پسر', 'دختر', 'خانواده', 'بچہ', 'خواتین', 'لڑکی', 'سپاہی', 'bebek*', 'oğlan*', 'atatürk*', 'bayi', 'anak', 'pria', 'prajurit*', 'տղա*', 'աղջիկ*', 'мальчик*', 'девочк*', 'крестьян*', 'αγορι*', 'κοριτσι*', 'bébé*', 'élève', 'élèves', 'kid', 'kids', 'human', 'barber*', 'weaver*', 'flechter', 'korbflechter*', 'guard', 'guards', 'rider*', 'riding', 'janissar*', 'bust', 'busts', 'migrant*', 'fighter*',
];
/** Signs of armed groups. Whose sign it is, and why it is in the museum, two readers say; a sign of an entry of the hard block never comes here, because the gate refuses its line. */
export const SIGNS = [
  'flag of', 'emblem', 'emblems', 'logo', 'logos', 'insignia', 'militia*', 'guerrilla*', 'militant*',
];
/** Nudity in a photograph of the modern time, and what is erotic in a picture of any year. The contract asks for one reader. */
export const EROTIC = ['upskirt*', 'erotic*', 'erotik*', 'pornograph*'];
export const NUDITY = [
  'nude', 'nudes', 'naked', 'nudity', 'nudist*', 'topless', 'striptease*', 'genital*', 'breasts', 'buttocks', 'lingerie', 'çıplak*', 'عارية', 'عاري', 'برهنه', 'обнажен*', 'обнажён*', 'голые', 'голая', 'nackt*', 'nu féminin', 'nu masculin', 'nue', 'nues', 'desnud*', 'nudo', 'nudi', 'γυμν*', 'telanjang',
];

const P = { holy: foldedWords(HOLY), people: foldedWords(PEOPLE), dead: foldedWords(ALSO_DEAD), remains: foldedWords(ALSO_REMAINS), prophet: foldedWords(ALSO_PROPHET), alsoHoly: foldedWords(ALSO_HOLY), alsoPeople: foldedWords(ALSO_PEOPLE), signs: foldedWords(SIGNS), nudity: foldedWords(NUDITY), erotic: foldedWords(EROTIC) };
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
  /** The museum put the whole set into the group A, or into the group D. */
  wholeSetInA?: string;
  wholeSetInD?: string;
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
  // A map drawn by hand is a map: it shows no scene.
  const pages = all.replace(/\bmanuscript (?=(?:\w+ )?maps?\b)/g, '');
  const modern = isModern(w);
  const own = holderWords(...texts);
  const flags = new Map(commonsFlagWords({ title: w.title, description: w.description, categories: (w.categories ?? []).join('|') }).map((f) => [f.flag, f.why]));
  const found: Record<Group, string | undefined> = {
    A: marks.wholeSetInA ?? marks.dead ?? (modern ? modernDeadWord(texts.join(' | ')) ?? own.dead ?? word(P.dead, all) : undefined),
    B: marks.remains ?? flags.get('human-remains') ?? own.remains ?? word(P.remains, all),
    C: marks.holy ?? flags.get('prophet-depiction') ?? own.prophet ?? word(P.prophet, all),
    D: marks.wholeSetInD ?? word(P.holy, all) ?? own.holy ?? word(P.alsoHoly, pages) ?? marks.figure,
    E: marks.people ?? (modern ? word(P.people, all) ?? word(P.alsoPeople, all) : undefined),
    F: word(P.signs, all),
    G: word(P.erotic, all) ?? (modern ? word(P.nudity, all) : undefined),
  };
  return GROUPS.flatMap((group) => (found[group] === undefined ? [] : [{ group, word: found[group] }]));
}

/** The lists of the readers, as an importer has them. `by`: the importer, which is never a reader. */
export type Readers = { review: Pick<MediaReview, 'seen' | 'entries'>; looks: ReadonlyMap<string, Look>; by: string };
/**
 * Whether a group has the decision that the contract asks for: A two readers (nobody is there, or nobody is dead, wounded or detained); B a review mark, or the date of the remains, by two readers; C a cleared
 * word by two readers, or the flag, which keeps the record and gives no file; D two readers who saw no prophet and no Companion; E one reader; F two readers who say whose sign it is and why it is
 * here; G one reader who saw nobody naked.
 *
 * `saw` is the hash of the looking copy of the picture as it is today (tools/media/look.ts). A line answers only for the picture that its reader saw: with another hash, and as long as
 * no looking copy was made, nothing is decided. The flag alone needs none: it opens no file.
 */
export function decided(group: Group, id: string, { review, looks, by }: Readers, saw?: string): boolean {
  const same = (of: string | readonly string[] | undefined): boolean => saw !== undefined && of !== undefined && [of].flat().includes(saw);
  const look = looks.get(id);
  const says = (two: boolean, ...answers: Look['answer']): boolean => Boolean(look && !look.closesOnly && same(look.saw) && !isAuthor(look.reader, { prov: { by } }) && (!two || twoReaders(look)) && look.answer.some((a) => answers.includes(a)));
  const listed = (list: 'flag' | 'clear') => review.entries.find((e) => e.list === list && e.id === id && e.flag === 'prophet-depiction');
  if (group === 'A') return says(true, 'no-people', 'people-alive-and-free');
  if (group === 'B') { const seen = review.seen.get(id); return Boolean(seen?.saw && seen.second && same(seen.saw)) || says(true, 'remains-before-1900'); }
  if (group === 'C') { const clear = listed('clear'); return Boolean(listed('flag') || (clear?.reader && clear.second && same(clear.saw))); }
  if (group === 'D') return Boolean(listed('flag')) || says(true, 'no-figure');
  if (group === 'F') return says(true, 'sign-explained');
  if (group === 'G') return says(false, 'no-nudity', 'no-people');
  return says(false, 'no-people', 'people-alive-and-free');
}
/** The groups that still wait for a reader. */
export const waitingGroups = (groups: readonly Queued[], id: string, readers: Readers, saw?: string): Queued[] => groups.filter((g) => !decided(g.group, id, readers, saw));

// ── What was released, and by which words. ────────────────────────────────────────────────────────────────

const hash = (of: unknown): string => createHash('sha256').update(JSON.stringify(of)).digest('hex');
/** So many letters of a description stand in a row of the queue. */
export const SHOWN = 600;
/** The hash of the words that a reader sees beside the picture. The housekeeping categories of Commons are left out: they change every month and say nothing of the picture. */
export const textOf = (w: Words): string => hash([w.title, clip(w.description ?? '', SHOWN), w.date ?? '', categoriesOf({ categories: (w.categories ?? []).join('|') }).sort()]);
/** The hash of all that the readers wrote about a picture; nothing when they wrote nothing. Another line, another day or another answer is another hash. */
export function linesAbout(id: string, { review, looks }: Readers): string | undefined {
  const all = [looks.get(id), review.seen.get(id), ...review.entries.filter((e) => e.id === id && e.list !== 'drop')].filter((x) => x !== undefined);
  return all.length ? hash(all) : undefined;
}
/** One picture that the readers let out of the queue: the original, its looking copy, the words that stood beside it, and the lines that let it out. */
export type Released = { id: string; sha256: string; saw: string; text: string; lines: string };
/** True when the words beside a picture have changed since the lines of the readers were written: the same lines do not answer for the new words. */
export const textChanged = (was: Pick<Released, 'text' | 'lines'> | undefined, text: string, lines: string | undefined): boolean => was !== undefined && was.text !== text && was.lines === lines;
