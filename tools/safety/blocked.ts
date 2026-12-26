// The hard block on terrorist-organisation content (islam.museum, docs/agents/content-safety.md). Pure functions, so that
// the check and its tests share one definition.
//
// This file and its tests are the only ones that may hold a name of the list. Nothing that this file returns holds a name:
// a hit is the NUMBER of the entry in the list, and the place in the text. No tool prints a label or the matched text.
//
// The patterns are written for the normal form of a text (normalise.ts): small letters without accents, one space for
// every hyphen, underscore, slash, apostrophe and line break. A place where an apostrophe may stand is written ` ?`.
import { normalise, readings, type Normal } from './normalise.ts';

type Source = {
  label: string;
  /** Latin letters, for the text in small letters. */
  latin?: string;
  /** Latin letters, for the text with its capitals: acronyms, and names that are common words in small letters. */
  cased?: string;
  /** Arabic script. Any spelling will do: it is folded as the texts are. One-letter words before the name are allowed for. */
  arab?: string;
  /** For the source as it stands: a letter that the folding takes away, or a name that only its hyphens tell from common words. */
  raw?: RegExp;
};
export type Blocked = { label: string; text?: RegExp; cased?: RegExp; raw?: RegExp };

const foldArabic = (s: string) => s.replace(/[\u0600-\u06ff]+/g, (w) => normalise(w).text);
const latin = (s: string) => `(?<!\\p{Script=Latin})(?:${s})(?!\\p{Script=Latin})`;
const arabic = (s: string) => `(?<!\\p{Script=Arabic})(?:[وف]?[بلك]?)(?:${foldArabic(s)})(?!\\p{Script=Arabic})`;
/** An acronym, also with a dot or a space between every two letters. */
const acronym = (...all: string[]) => all.map((a) => `${a}|${[...a].join(' ')}`).join('|');

/**
 * Phrases that look like a blocked name and are not (docs/agents/content-safety.md, section 3). They are taken out before
 * the patterns are tried. Nobody adds one but the founder.
 */
export const NON_MATCHES: { text?: RegExp; cased?: RegExp }[] = [
  { text: new RegExp(latin('marj dabiq'), 'gu') },
  { text: new RegExp(arabic('مرج دابق'), 'gu') },
  { text: new RegExp(latin('tafsir al manar'), 'gu') },
  { text: new RegExp(arabic('تفسير المنار'), 'gu') },
  { text: new RegExp(latin('ibn hamas'), 'gu') },
  { text: new RegExp(arabic('ابن حماس'), 'gu') },
  { cased: /Isis Copia/g },
  { cased: /Islamic State of Afghanistan/g },
  { cased: /Origins of the Islamic State/g },
  { cased: /Islamic States in Java/g },
  { cased: /Public Freedoms in the Islamic State/g },
  { cased: /(?<!\p{L})the Islamic State(?= (?:\(|\[|as a|and its|in the(?! [Ll]evant)|is the|of the (?:Prophet|early)))/gu },
  { cased: /The Islamic State(?= and The Islamic Personality)/g },
  { text: new RegExp(`${latin('taliban ilm')}|${arabic('طالبان علم|طالبا علم')}`, 'gu') },
  { cased: /(?<!\p{L})[Hh]izb Allah(?!\p{L})/gu },
  { text: new RegExp(`${latin('hudayr al kata ?ib')}|${arabic('حضير الكتائب')}`, 'gu') },
  { text: new RegExp(latin('hamasah?'), 'gu') },
  { cased: /Ancar Dine/g },
  { text: new RegExp(arabic('أنصار الإسلام الأرثوذكسي'), 'gu') },
  { text: /\(al qa ?ida\)/g },
];

/**
 * The list. The organisations and media wings are islam.museum's (`scripts/lib/extremism.ts`), which took them from the
 * official designation lists of the EU, the United States, Canada, the United Nations, the United Kingdom, Australia and
 * New Zealand. Each entry has the usual names in English, Arabic, Turkish, Indonesian, French, Urdu and Persian.
 *
 * The number of an entry is its place, counted from 1. A new entry goes to the end, so that a number keeps its meaning.
 *
 * Left out on purpose, because the same letters are something else in a museum: the bare Arabic and Urdu word for
 * "students", the bare Arabic words for "base", "enthusiasm", "youth" and "the party of God", the Arabic name of the
 * Almoravids, the heritage foundation al-Furqan of London, and acronyms that other bodies use (IMU, JAT, HTC, IJU).
 */
const LIST: Source[] = [
  {
    label: 'ISIL',
    cased: `${acronym('ISIS', 'ISIL', 'ISID', 'EIIL', 'NIIS', 'DAIS', 'DEAS', 'DAES')}|Deas|Daes|Islamic State|ISLAMIC STATE|(?<!(?:[Uu]n|[Aa]ucun|[Cc]et|[Cc]haque|[Tt]out|[Pp]remier|[Nn]ouvel|[Ff]utur|[Gg]rand) )Etat islamique|ETAT ISLAMIQUE`,
    latin: 'da ?esh|daech|da ?ish|islamic state (?:in|of) (?:iraq|syria|al sham|the levant|khorasan|khurasan)|islamic state (?:group|militants?|fighters?)|(?:so called|self (?:styled|proclaimed|declared)) islamic state'
      + '|irak ve (?:sam|suriye|levant) islam devleti|islam devleti orgutu|isid'
      + '|negara islam (?:di )?irak|kelompok negara islam|islamic state di (?:irak|suriah)'
      + '|(?:groupe|organisation) (?:de l )?etat islamique|etat islamique (?:en|d|au) (?:irak|iraq|syrie|levant|khorassan)',
    arab: 'داعش|تنظيم الدولة(?: الإسلامية)?|الدولة الإسلامية في (?:العراق|الشام)|تنظیم دولت اسلامیہ|دولت اسلامیہ (?:عراق|خراسان|تنظیم|فی العراق)|(?:گروه |)(?:دولت|حکومت) اسلامی (?:عراق|خراسان)|گروه دولت اسلامی',
    raw: /(?<![a-z])(?<!origins[-_+]of[-_+]the[-_+])islamic(?:[-_+]|%20|%2D|%5F)+state(?![a-z]|[-_+]of[-_+]afghanistan)/,
  },
  {
    label: 'ISIL in West Africa', cased: acronym('ISWAP', 'ISWA', 'EIAO'),
    latin: 'islamic state (?:in |s )?west africa|etat islamique en afrique de l ouest|islam devleti bati afrika\\w*|negara islam (?:di )?afrika barat',
    arab: 'ولاية غرب أفريقيا|الدولة الإسلامية في غرب أفريقيا|دولت اسلامیہ مغربی افریقہ|دولت اسلامی غرب آفریقا',
  },
  {
    label: 'al-Qaida', latin: 'al ?qa ?[ie]dah?|al ?quaida|el ?kaide|al ?kaidah',
    arab: 'تنظيم القاعدة|شبكة القاعدة|القاعدة في (?:بلاد المغرب|جزيرة العرب|شبه القارة|العراق)|القاعدہ (?:نیٹ ورک|تنظیم)|(?:شبکه|گروه|سازمان) القاعده',
    raw: /القاعدہ/,
  },
  { label: 'al-Qaida in the Arabian Peninsula', cased: acronym('AQAP', 'AQPA'), latin: 'qaida in the arabian peninsula|kaide arap yarimadasi|qaida (?:di )?(?:semenanjung|jazirah) arab|qaida dans la peninsule arabique' },
  { label: 'al-Qaida in the Maghreb', cased: acronym('AQIM', 'AQMI'), latin: 'magrip kaide\\w*|islami magrip el ?kaide\\w*|qaida (?:di )?maghrib islam|qaida au maghreb islamique', arab: 'قاعدة المغرب الإسلامي|القاعده مغرب اسلامی' },
  { label: 'al-Qaida in the Indian Subcontinent', cased: acronym('AQIS'), latin: 'hint alt kitasi el ?kaide\\w*|qaida (?:di )?anak benua india|qaida dans le sous continent indien', arab: 'القاعدہ برصغیر|القاعده شبه ?قاره هند' },
  { label: 'TTP', cased: acronym('TTP'), latin: 'tehr(?:i|ee)k (?:i |e |ul )?taliban|gerakan taliban pakistan|pakistan taliban\\w*', arab: 'تحریک طالبان|حركة طالبان باكستان|جنبش طالبان پاکستان' },
  {
    label: 'JNIM', cased: acronym('JNIM', 'GSIM'),
    latin: 'jama ?a(?:t|h) nusrat (?:al|ul) ?islam|jamaah nusrat(?:ul| al) islam|groupe de soutien a l islam|islam(?: i)? ve muslumanlar[ai] destek\\w*|islam ve muslumanlara yardim cemaati',
    arab: 'جماعة نصرة الإسلام|جماعت نصرت الاسلام|گروه نصرت الاسلام|جماعت نصرت اسلام و مسلمین',
  },
  {
    label: 'GIA', cased: `${acronym('GIA')}|Armed Islamic Group`,
    latin: 'groupe islamique arme|armed islamic group of algeria|kelompok islam bersenjata|silahli islam(?:i|cil?)? (?:grup|grubu)',
    arab: 'الجماعة الإسلامية المسلحة|مسلح اسلامی گروپ|مسلح اسلامی گروہ|گروه اسلامی مسلح',
    raw: /(?<![a-z])armed[-_]islamic[-_]group(?![a-z])/,
  },
  { label: 'HASAM', cased: acronym('HASAM', 'HASM'), latin: 'harakat sawa ?id misr|hasm movement|(?:mouvement|gerakan) hasa?m|hasa?m hareketi', arab: 'حركة حسم|حركة سواعد مصر|تحریک حسم|جنبش حسم' },
  {
    label: 'MUJAO', cased: acronym('MUJAO', 'MUJWA'),
    latin: 'movement for (?:oneness|unity) and jihad in west africa|mouvement pour l unicite et le jihad en afrique de l ouest|bati afrika(?: da)? (?:tevhid|birlik) ve cihat hareketi|gerakan (?:untuk )?(?:keesaan|tauhid|persatuan) dan jihad di afrika barat',
    arab: 'حركة التوحيد والجهاد(?: في غرب أفريقيا)?|تحریک توحید و جہاد|جنبش توحید و جهاد',
  },
  { label: 'Boko Haram', latin: 'boko ?haram', arab: 'بوكو ?حرام' },
  { label: 'Abu Sayyaf', latin: 'abu ?sayy?aff?|ebu ?seyyaf|abou ?sayy?af', arab: 'أبو سياف|ابو سیاف' },
  {
    label: 'al-Shabaab', latin: 'al ?shabaab|al ?shabab (?:militants?|group|movement)|harakat (?:al |ash )?shabaa?b|es ?sebab|al ?chabaa?b|chebabs|shebabs|gerakan al ?shabab|kelompok al ?shabab',
    arab: 'حركة الشباب المجاهدين|حركة الشباب الصومالية|تنظیم الشباب|صومالی (?:تنظیم )?الشباب|(?:گروه|جنبش) الشباب',
  },
  { label: 'al-Nusra', latin: 'jabhat (?:al |an |un )?nusrah?|(?:al|an|en|el) ?nusrah?|nusra front|front (?:al |an )?nosra|al ?nosra|nusra cephesi|front (?:al )?nusra', arab: 'جبهة النصرة|جبہۃ النصرہ|النصرہ فرنٹ|جبهه النصره' },
  { label: 'HTS', cased: acronym('HTS'), latin: '(?:hay ?[aei]?t|hey ?et)u?(?: al| ut)? tahrir(?: ?(?:al|as|ash|asy|us|es|u|i|i s|u s|el))? ?(?:sh|ch|sy|s)am', arab: '(?:هيئة|ہیئت|هیئت|ہیئۃ) تحرير الشام' },
  { label: 'Hurras al-Din', latin: '(?:tanzim )?h(?:u|ou)rr?as ?(?:(?:al|ad|ud|ed|el) ?)d(?:i|ee)ne?', arab: 'حراس الدين' },
  { label: 'Hamas', latin: 'hamas', arab: 'حركة حماس|حركة المقاومة الإسلامية|(?:تنظیم|تحریک|جنبش|سازمان) حماس|حماس (?:تنظیم|تحریک)' },
  {
    label: 'Qassam Brigades', latin: '(?:qass?am|kassam) (?:brigades?|tugay\\w*)|brigades? (?:(?:izz?|ezz?) ?(?:al|ad|ed) ?(?:din|dine) |izzeddine? |ezzedine )?(?:al |el )?(?:qass?am|kassam)',
    arab: 'كتائب (?:الشهيد )?(?:عز الدين )?القسام|(?:ال)?قسام بریگیڈز?|گردان ?های (?:عز ?الدین )?(?:ال)?قسام',
  },
  {
    label: 'Hezbollah', latin: 'he[zs]bo(?:l|ll)ah|hizbo(?:l|ll)ah|hizball?ah|hizbull?ah|he[zs]bull?ah',
    arab: 'حزب الله (?:اللبناني|لبنان)|م[يل]+?يشيا حزب الله|لبنانی (?:تنظیم )?حزب اللہ|حزب اللہ (?:تنظیم|ملیشیا)|جنبش حزب ?الله',
  },
  { label: "Kata'ib Hezbollah", latin: 'kata ?ib (?:hezb|hizb)\\w*|(?:brigades?|bataillons?) (?:du )?hezbollah|hizbullah tugay\\w*|brigade hizbullah', arab: 'كتائب حزب الله|حزب اللہ بریگیڈز?|گردان ?های حزب ?الله' },
  { label: 'Harakat al-Nujaba', latin: 'harakat (?:hezbollah |hizbullah |hizballah )?(?:al ?|an ?)?nujaba|nuceba hareketi|(?:mouvement|gerakan) (?:al |an )?nujaba', arab: 'حركة (?:حزب الله )?النجباء|(?:تحریک|حرکت|جنبش) (?:ال)?نجباء?' },
  {
    label: 'Taliban', latin: 'talibans?|talebans?',
    arab: 'حركة طالبان|(?:افغان|پاکستانی|افغانی) طالبان|(?:تنظیم|جنبش|گروه|امارت) طالبان|طالبان (?:حکومت|رہنما|قیادت|حكومة|(?:ال)?أفغانية|أفغانستان|افغانستان|پاکستان|باكستان)|امارت اسلامی افغانستان',
  },
  { label: 'Lashkar-e-Taiba', cased: 'LeT', latin: 'lashkar (?:e |i )?(?:taiba|tayy?[ei]?ba|toiba)|leskeri? ?(?:i )?(?:taybe|tayyibe|tayyiba|taiba)|laskar (?:e )?(?:taiba|tayyiba)|lachkar (?:e )?ta[iy]\\w*ba', arab: 'لشکر طیبہ|لشكر طيبة|عسكر طيبة' },
  { label: 'Lashkar-e-Jhangvi', latin: 'lashkar (?:e |i )?j[ha]*ngvi|leskeri? ?(?:i )?(?:cengvi|jhangvi)|laskar (?:e )?jhangvi|lachkar (?:e )?jhangvi', arab: 'لشکر جھنگوی|لشكر جهن[كغج]وي|لشکر جنگوی' },
  {
    label: 'Jaish-e-Mohammed', latin: 'jaish (?:e|i|ul|al) (?:moham+[ae]d|muham+[ae]d)|ceys ?i muhammed|jaich (?:e )?moham+ed|tentara muhammad pakistan',
    arab: '(?:تنظيم|جماعة|منظمة) جيش محمد|تنظیم جیش محمد|گروه جیش محمد', raw: /جیشِ?[\s\u200c]محمد(?![\s\u200c]*(?:علی|بن|ابن|شاہ|غوری|غزنوی))/,
  },
  { label: 'Haqqani network', latin: 'haqqani network|hakkani (?:agi|sebekesi|orgutu)|jaringan haqqani|reseau haqqani', arab: 'شبكة حقاني|حقانی نیٹ ?ورک|شبکه حقانی' },
  { label: 'Harkat-ul-Mujahideen', latin: 'har[ae]?kat ?(?:ul|al) ?mujahid(?:ee|i)n|hareket ?(?:ul|el) ?mucahidin|harakat (?:ul|al) moudjahidin\\w*', arab: 'حرکت المجاہدین' },
  { label: 'Hizbul Mujahideen', latin: 'hizb ?(?:ul|al) ?mujahid(?:ee|i)n|hizb ?(?:ul|el) ?mucahidin|hizb ?ul ?moudjahidin\\w*', arab: 'حزب المجاهدين' },
  { label: 'Indian Mujahideen', latin: 'indian mujahid(?:ee|i)n|hint mucahi[dt]\\w*|mujahidin india|moudjahidin\\w* indiens', arab: 'انڈین مجاہدین|المجاهد[وي]ن الهنود' },
  { label: 'Jemaah Islamiyah', latin: 'jemaah islamiyy?ah|jemaa?h? islamiya|cemaah? ?i? ?islamiy+e|endonezya cemaat ?i islamiye\\w*', cased: 'Jamaah Islamiyy?ah', arab: 'الجماعة الإسلامية (?:في )?(?:الإندونيسية|إندونيسيا)|جماعہ اسلامیہ انڈونیشیا|جماعت اسلامیه اندونزی' },
  { label: 'Jemaah Anshorut Tauhid', latin: 'jema?a?h an[s]?h?[ao]rut tau?hid|jamaah an[s]?h?[ao]rut tau?hid', arab: 'جماعة أنصار التوحيد|جماعت انصار التوحید' },
  { label: "Jama'at-ul-Mujahideen Bangladesh", cased: acronym('JMB'), latin: 'jam+a ?a?t ?(?:ul|al)? ?mujahid(?:ee|i)n (?:di |du )?bangladesh|banglades cemaat ?ul mucahidin\\w*', arab: 'جماعت المجاہدین بنگلہ ?دیش|جماعة المجاهدين (?:في )?بنغلاديش|جماعت المجاهدین بنگلادش' },
  { label: 'Ansar al-Sharia', latin: 'an(?:s|sh)ar ?(?:al|ash|as|us|ush|u|ul|el|ach)? ?(?:sh|ch|sy)aria[ht]?|ensar ?(?:us|es|u|ul|el)? ?seria[t]?', arab: 'أنصار الشريعة|انصار شریعت|انصار الشریعت' },
  { label: 'Ansarullah Bangla Team', latin: 'ansar ?(?:ullah|allah|ul islam) bangla', arab: 'انصار ?اللہ بنگلہ|أنصار الله (?:البنغالي|بنغلا)|انصار ?الله بنگلا' },
  { label: 'Ansaru', latin: 'ansaru|jama ?atu ansar\\w* muslimin\\w*', arab: 'أنصارو|جماعة أنصار المسلمين في بلاد السودان' },
  { label: 'Ansar Bayt al-Maqdis', latin: 'an(?:s|sh)ar (?:bayt?|bait|beit|beyt) ?(?:al|ul) ?ma[qk]dis|ensar ?u? ?(?:beyt|beyti|beyt u) ?l? ?(?:el |ul )?makdis', arab: 'أنصار بيت المقدس' },
  { label: 'Asbat al-Ansar', latin: '(?:asbat|usbat|osbat|isbat) ?(?:al|ul|el) ?ansh?ar|usbet ?(?:ul|u l|el) ?ensar', arab: 'عصبة الأنصار|عصبت الانصار' },
  {
    label: 'Palestinian Islamic Jihad', cased: acronym('PIJ'),
    latin: 'palestinian islamic jihad|islamic jihad movement in palestine|filistin islam(?:i)? cihad\\w*|jihad islam(?:i)? palestina|jihad islamique palestinien\\w*|jihad islamique en palestine|mouvement du jihad islamique',
    arab: 'حركة الجهاد الإسلامي|الجهاد الإسلامي (?:الفلسطيني|في فلسطين)|سرايا القدس|فلسطینی اسلامی جہاد|(?:جنبش )?جهاد اسلامی فلسطین|تحریک جہاد اسلامی',
  },
  { label: 'Abdullah Azzam Brigades', latin: 'abd(?:a|u)ll?ah azzam (?:brigades?|tugay\\w*)|brigades? (?:d |de )?abd(?:a|u)ll?ah azzam', arab: 'كتائب عبد ?الله عزام|عبد ?اللہ عزام بریگیڈز?|گردان ?های عبد ?الله عزام' },
  { label: 'al-Ashtar Brigades', latin: '(?:al ?|el ?)?(?:ashtar|ester) (?:brigades?|tugay\\w*)|(?:brigades?|saraya) (?:al ?|el ?)?a(?:s|c)htar', arab: 'سرايا الأشتر|(?:ال)?اشتر بریگیڈز?|گردان ?های (?:ال)?اشتر' },
  {
    label: 'al-Aqsa Martyrs Brigades', latin: '(?:al ?|el ?)?aqsa martyrs? (?:s )?brigades?|(?:el |mescid i )?aksa sehitleri tugay\\w*|brigade (?:para )?(?:syuhada|martir) al ?aqsa|brigades? des martyrs d al ?aqsa',
    arab: 'كتائب شهداء الأقصى|شہدائے (?:ال)?اقصیٰ بریگیڈز?|الاقصیٰ شہدا(?:ء)? بریگیڈز?|گردان ?های شهدای (?:ال)?اقصی',
  },
  { label: 'al-Murabitoun', latin: 'al ?murabitoun|al ?mourabitoune?|el ?murabitun orgutu|kelompok al ?murabitun', arab: '(?:تنظيم|جماعة|حركة) المرابط[وي]ن|المرابطون تنظیم|گروه المرابطون' },
  {
    label: "al-Muwaqi'un bil-Dima", latin: '(?:al ?)?muwaqq?i ?[uo]+n bi ?(?:l|d|ad|al)? ?dima ?|signed in blood battalion|signatories in blood|signataires par le sang|kanla imza(?: atanlar)?(?: tugay\\w*)?|batalion (?:bertanda|tanda) tangan (?:dengan )?darah',
    arab: '(?:كتيبة )?الموقع[وي]ن بالدما?ء?|امضاکنندگان با خون',
  },
  {
    label: "al-Gama'a al-Islamiyya", latin: '(?:al ?)?gam[a ]?a ?a?h? ?(?:al ?)?islami(?:yya|ya|yah|ja)|al ?jama ?a al ?islamiyya|(?:el ?)?cemaat ?(?:ul|u l|el) ?islamiyy?e|jamaah islamiyah mesir',
    arab: 'الجماعة الإسلامية (?:في مصر|المصرية|بمصر)|مصری (?:تنظیم )?الجماعہ الاسلامیہ|جماعت اسلامی(?:ه)? مصر',
  },
  { label: 'al-Ittihad al-Islamiya', latin: 'al ?ittihad al ?islami(?:ya|yya|yah)|(?:al |el )?ittihad (?:al |el )?islami (?:somal\\w*|in somalia|en somalie|di somalia)|somali islam birligi', arab: 'الاتحاد الإسلامي (?:الصومالي|في الصومال)|الاتحاد الاسلامی صومال\\p{L}*' },
  { label: 'Caucasus Emirate', latin: 'caucasus emirate|imarat kavkaz|emirat (?:islamique )?du caucase|kafkas(?:ya)? emirligi|(?:ke)?emirat(?:an)? kaukasus', arab: 'إمارة القوقاز(?: الإسلامية)?|امارت (?:اسلامی )?(?:قفقاز|قفقاس)' },
  { label: 'Egyptian Islamic Jihad', cased: acronym('EIJ'), latin: 'egyptian islamic jihad|misir islam(?:i)? cihad\\w*|jihad islam(?:i)? mesir|jihad islamique (?:egyptien\\w*|en egypte)', arab: 'الجهاد الإسلامي المصري|جماعة الجهاد (?:الإسلامي )?(?:المصرية|في مصر)|مصری اسلامی جہاد|جهاد اسلامی مصر' },
  { label: 'Islamic Jihad Group', latin: 'islamic jihad group|islami cihad (?:grubu|orgutu)|(?:grup|kelompok) jihad islam|groupe (?:du )?jihad islamique', arab: 'جماعة الجهاد الإسلامي|اسلامی جہاد گروپ|گروه جهاد اسلامی' },
  { label: 'Islamic Jihad Union', latin: 'islamic jihad union|islami cihad birligi|(?:persatuan|uni) jihad islam|union du jihad islamique', arab: 'اتحاد الجهاد الإسلامي|اسلامی جہاد یونین|اتحادیه جهاد اسلامی' },
  { label: 'Eastern Turkistan Islamic Movement', cased: acronym('ETIM', 'ETIP'), latin: 'east(?:ern)? turk[ie]stan islamic (?:movement|party)|dogu turkistan islam(?:i)? hareketi|gerakan islam turk[ie]stan timur|mouvement islamique du turk[ie]stan oriental', arab: 'الحركة الإسلامية (?:ل|في )تركستان الشرقية|حركة تركستان الشرقية الإسلامية|مشرقی ترکستان (?:کی )?اسلامی تحریک|جنبش اسلامی ترکستان شرقی' },
  { label: 'Turkistan Islamic Party', latin: 'turk[ie]stan islamic party|turkistan islam(?:i)? partisi|partai islam turk[ie]stan|parti islamique (?:du |de )turk[ie]stan', arab: 'الحزب الإسلامي التركستاني|ترکستان اسلامی پارٹی|حزب اسلامی ترکستان' },
  { label: 'Fatemiyoun', latin: 'fatemiyo?un|(?:liwa|brigade|division)(?: des)? fatimiy+o?un|fatimiy+un tugay\\w*', arab: 'لواء (?:ال)?فاطميون|فاطمیون (?:بریگیڈ|ڈویژن)|لشکر فاطمیون' },
  { label: 'Macina Liberation Front', latin: 'macina liberation front|front de liberation du macina|macina kurtulus cephesi|front pembebasan macina|kat[ie]ba(?:t)? (?:du )?macina', arab: 'جبهة تحرير ماسينا|كتيبة ماسينا|ماسینا لبریشن فرنٹ|جبهه (?:آزادی ?بخش|رهایی ?بخش) ماسینا' },
  { label: 'Harakat al-Sabireen', latin: 'harakat (?:al ?|as ?|es ?)?sabir(?:ee|i)n|sabirin hareketi|(?:mouvement|gerakan) (?:al |as |es )?sabir(?:i|ee)n', arab: 'حركة الصابرين|(?:تحریک|جنبش) صابرین' },
  { label: 'Hezb-e Islami Gulbuddin', latin: '(?:he[zs]b|hizb) ?(?:e |i )?islami (?:de )?gulb[ue]dd?in|parti islamique de gulbuddin|partai islam gulbuddin', arab: 'حزب اسلامی (?:گلبدین|حکمتیار)|الحزب الإسلامي (?:قلب الدين|حكمتيار)' },
  { label: 'IRFAN', cased: 'IRFAN Canada', latin: 'international relief fund for the afflicted and needy|fonds international de secours (?:pour les|aux) affliges et (?:les |aux )?necessiteux', arab: 'الصندوق الدولي لإغاثة المنكوبين والمحتاجين' },
  { label: 'Islamic Movement of Uzbekistan', latin: 'islamic movement of uzbekistan|ozbekistan islam(?:i)? hareketi|gerakan islam uzbekistan|mouvement islamique d ouzbekistan', arab: 'الحركة الإسلامية (?:الأوزبكية|في أوزبكستان|لأوزبكستان)|اسلامی تحریک ازبکستان|ازبکستان (?:کی )?اسلامی تحریک|جنبش اسلامی ازبکستان' },
  { label: 'Islamic Army of Aden', latin: 'islamic army of aden|aden(?: abyan)? islam(?:i)? ordusu|tentara islam aden|armee islamique d ?aden', arab: 'جيش عدن(?: أبين)? الإسلامي|عدن اسلامی فوج|ارتش اسلامی عدن' },
  { label: 'Jaysh al-Muhajirin wal-Ansar', latin: 'ja[iy]sh (?:al ?|ul ?)?muhajir(?:i|ee)n wa ?(?:l|al)? ?ansar|muhacir(?:ler|in) ve ensar ordusu|tentara muhajirin (?:dan|wal) ansh?ar|armee des (?:emigrants|mouhadjirin|mouhajirin) et des (?:partisans|ansars?)', arab: 'جيش المهاجرين والأنصار|جیش المہاجرین و ?الانصار|ارتش مهاجرین و انصار' },
  { label: 'Jund al-Aqsa', latin: 'jo?und ?(?:al|ul|el) ?aqsa|cund ?(?:ul|el|u l) ?aksa', arab: 'جند الأقصى' },
  { label: 'Jund al-Khalifa', latin: 'jo?und ?(?:al|ul|el) ?(?:khalifah?|khilafah?)|cund ?(?:ul|el|u l) ?hilafe', arab: '(?:تنظيم|جماعة) جند الخلافة|جند الخلیفہ|گروه جند الخلافه' },
  { label: 'Ummah Tameer-e-Nau', latin: 'umm?ah? ta ?m(?:ee|i)r (?:e|i) (?:nau|naw|nev)', arab: 'امہ تعمیر نو|امت تعمیر نو|أمة تعمير(?: إي)? نو' },
  { label: 'Lebanese Muslim Brotherhood', latin: 'lebanese muslim brotherhood|muslim brotherhood (?:in|of) lebanon|lubnan musluman kardesler\\w*|ikhwanul muslimin (?:di )?lebanon|freres musulmans (?:libanais|du liban|au liban)', arab: 'الإخوان المسلم[وي]ن (?:في لبنان|اللبناني[وي]ن)|لبنانی اخوان المسلمین|اخوان ?المسلمین لبنان' },
  { label: 'Houthis', latin: 'ansar ?allah|houthis?|al houthi|houthistes?|husiler\\w*|husi (?:hareketi|milisleri)|huthis|huthi movement', arab: '(?:ال|ل)?حوثي(?:ون|ين|ة|ا|وں|ان| ها)?|(?:جماعة|حركة|جنبش|تنظیم) أنصار ?الله' },
  {
    label: 'IRGC', cased: acronym('IRGC', 'CGRI'),
    latin: 'irgc|(?:islamic )?revolutionary guards?(?: corps)?|pasdarans?|sepah|devrim muhafizlari|garda revolusi|(?:corps des )?gardiens de la revolution|gardes revolutionnaires',
    arab: 'الحرس الثوري|سپاه پاسداران|پاسداران|سپاہ پاسداران',
  },
  { label: 'Hizb ut-Tahrir', latin: 'hizb ?(?:ut|al|at|ul|u t|et|et t)? ?tahrir|hizbut ?tahrir|he[zs]b ?(?:ut|al|et) ?tahrir', arab: 'حزب التحرير' },
  { label: 'Ansar al-Islam', latin: 'an(?:s|sh)ar ?(?:al|ul|el|oul) ?islam|ensar ?(?:ul|el|u l) ?islam', arab: 'أنصار الإسلام' },
  { label: 'Ansar Dine', latin: 'an(?:s|sh)ar (?:al |ad |ed |ud )?dine|ansar ?eddine|ansar (?:ad|ed) din|ensar ?(?:ud|ed) ?din', arab: 'أنصار الدين' },
  {
    label: 'Sudanese Muslim Brotherhood', latin: 'sudanese muslim brotherhood|muslim brotherhood (?:in|of) sudan|sudanese islamic movement|sudan musluman kardesler\\w*|ikhwanul muslimin (?:di )?sudan|freres musulmans (?:soudanais|du soudan|au soudan)|mouvement islamique soudanais',
    arab: 'الإخوان المسلم[وي]ن (?:في السودان|بالسودان|السوداني[وي]ن)|الحركة الإسلامية السودانية|سوڈانی اخوان المسلمین|اخوان ?المسلمین سودان',
  },
  { label: 'Amaq', latin: 'amaq|amak (?:ajansi|haber)', arab: '(?:وكالة|شبكة) أعماق|اعماق (?:نیوز|خبر رساں)|خبرگزاری اعماق' },
  { label: 'Rumiyah', latin: 'rumiyah|rumiyye dergisi|(?:magazine|revue) roumiy+ah?|roumiyah', arab: 'مجلة رومية|رسالہ رومیہ|رومیہ میگزین' },
  { label: 'Dabiq (magazine)', latin: 'dabiq,? (?:magazine|issue|dergisi)|magazine,? dabiq|issues? of dabiq|majalah dabiq|(?:revue|numeros?) (?:de )?dabiq', arab: 'مجلة دابق|رسالہ دابق|دابق میگزین', raw: /\*Dabiq\*/i },
  { label: 'as-Sahab', latin: 'as ?sahab|es ?sehab medya\\w*|al ?sahab media', arab: '(?:مؤسسة|موسسه) السحاب|السحاب (?:میڈیا|للإنتاج)' },
  { label: 'al-Malahem', latin: 'al ?malahem|al ?malahim media|el ?melahim medya\\w*|media al ?malahim', arab: '(?:مؤسسة|موسسه) الملاحم|الملاحم میڈیا' },
  { label: 'az-Zallaqa', latin: 'az ?zallaqa|ez ?zellaka medya\\w*|fondation (?:az ?|al ?)?zallaqa|media (?:az ?)?zallaqa', arab: '(?:مؤسسة|موسسه) الزلاقة|الزلاقہ میڈیا' },
  { label: 'al-Kataib media', latin: 'al ?kata ?ib (?:media|foundation)|el ?ketaib medya\\w*|media al ?kata ?ib|fondation al ?kata ?ib', arab: 'مؤسسة الكتائب للإنتاج|الکتائب میڈیا|موسسه الکتائب' },
  { label: 'al-Furqan media', latin: 'al ?furqan media|el ?furkan medya\\w*|medias? al ?fo?urqan', arab: 'مؤسسة الفرقان للإ(?:نتاج|علام)|الفرقان میڈیا|موسسه رسانه ای الفرقان' },
  { label: 'al-Hayat media', latin: 'al ?hayat media|el ?hayat medya\\w*|media al ?hayat|centre (?:mediatique |media )al ?hayat', arab: 'مركز الحياة للإعلام|الحیات? میڈیا|الحیاۃ میڈیا|مرکز رسانه ای الحیات' },
  { label: "I'tisam media", latin: '(?:al ?)?i ?tisam media|itisam medya\\w*|media (?:al ?)?i ?tisam', arab: 'مؤسسة الاعتصام للإ(?:نتاج|علام)|الاعتصام میڈیا|موسسه رسانه ای الاعتصام' },
  { label: 'al-Aqsa TV', latin: 'al ?aqsa (?:tv|television|channel)|el ?aksa (?:tv|televizyonu)|(?:tv|televisi|television|chaine) al ?aqsa', arab: 'قناة الأقصى|الاقصیٰ ٹی ?وی|(?:شبکه|تلویزیون) الاقصی' },
  { label: 'al-Manar TV', latin: 'almanar com|al ?manar (?:tv|television|channel)|el ?menar (?:tv|televizyonu)|(?:tv|televisi|television|chaine) al ?manar', arab: 'قناة المنار|المنار ٹی ?وی|(?:شبکه|تلویزیون) المنار' },
];

export const BLOCKED: Blocked[] = LIST.map((s) => {
  const small = [s.latin && latin(s.latin), s.arab && arabic(s.arab)].filter(Boolean).join('|');
  return { label: s.label, ...(small ? { text: new RegExp(small, 'u') } : {}), ...(s.cased ? { cased: new RegExp(latin(s.cased), 'u') } : {}), ...(s.raw ? { raw: s.raw } : {}) };
});
/** Every pattern of one kind at once. Nearly every text has no hit, and three questions say so. */
const all = (kind: 'latin' | 'arab' | 'cased') => LIST.flatMap((s) => s[kind] ?? []).join('|');
const ANY = { latin: new RegExp(latin(all('latin')), 'u'), arab: new RegExp(arabic(all('arab')), 'u'), cased: new RegExp(latin(all('cased')), 'u') };
const ARABIC = /[\u0600-\u06ff]/;
const mayHit = (n: Normal): boolean => ANY.latin.test(n.text) || ANY.cased.test(n.cased) || (ARABIC.test(n.text) && ANY.arab.test(n.text));

/** A hit: the number of the entry in the list, counted from 1, and the place in the source where the match starts. */
export interface Hit { entry: number; at: number }

/** A text without its non-matches; every place stays where it is. */
function withoutNonMatches(n: Normal): Normal {
  let { text, cased } = n;
  const blank = (m: RegExpMatchArray) => {
    const fill = '\ufffc'.repeat(m[0].length);
    text = text.slice(0, m.index) + fill + text.slice(m.index! + m[0].length);
    cased = cased.slice(0, m.index) + fill + cased.slice(m.index! + m[0].length);
  };
  for (const nm of NON_MATCHES) {
    if (nm.text) for (const m of [...text.matchAll(nm.text)]) blank(m);
    if (nm.cased) for (const m of [...cased.matchAll(nm.cased)]) blank(m);
  }
  return { text, cased, at: n.at };
}

/** Every entry of the list that `source` names, once each, in the order of the list. */
export function findBlocked(source: string): Hit[] {
  const first = new Map<number, number>();
  const add = (entry: number, at: number) => { if (at < (first.get(entry) ?? Infinity)) first.set(entry, at); };
  BLOCKED.forEach((b, i) => { const m = b.raw?.exec(source); if (m) add(i + 1, m.index); });
  for (const reading of readings(source)) {
    if (!mayHit(reading)) continue;
    const n = withoutNonMatches(reading);
    BLOCKED.forEach((b, i) => {
      for (const m of [b.text?.exec(n.text), b.cased?.exec(n.cased)]) if (m) add(i + 1, n.at[m.index] ?? 0);
    });
  }
  return [...first].map(([entry, at]) => ({ entry, at })).sort((a, b) => a.entry - b.entry);
}

/** Entity ids ("class/slug") listed in backticks in the exceptions document. */
export function parseExceptions(md: string): Set<string> {
  const ids = new Set<string>();
  for (const m of md.matchAll(/^- `([a-z_]+\/[^`]+)`/gm)) ids.add(m[1]!);
  return ids;
}

/** "class/slug" for a data or content path, or null for files that are not entities. */
export function entityOfPath(p: string): string | null {
  const m = /^(?:data|content)\/(?:[a-z]{2}\/)?([a-z_]+)\/([^/]+)\.(?:yaml|md)$/.exec(p.replace(/\\/g, '/'));
  return m && !m[2]!.startsWith('_') ? `${m[1]}/${m[2]}` : null;
}
