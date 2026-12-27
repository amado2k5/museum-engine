// The words that keep a picture back, in the languages that the twelve holders write: English, French, Dutch and German
// (contracts/objects.md, section 8). The engine's own lists (flags.ts, schema/modern-dead.json) are read as well; these fill what they do not
// read: Dutch and German, and short titles and tags ("Christ", "Muhammad", "Bones"). They over-count on purpose: a wrong flag costs one look,
// a missing flag costs a published picture. Whole words, any capitals; `*` stands for further letters. Pure.
import { wordPattern } from './commons-places.ts';

const REMAINS = wordPattern([
  // Dutch and German.
  'schedel', 'schedels', 'skelet', 'skeletten', 'mummie', 'mummies', 'lijk', 'lijken', 'menselijke resten', 'menselijk bot', 'beenderen', 'gebeente', 'doodshoofd*', 'dodenmasker*',
  'schädel*', 'skelett*', 'mumie*', 'menschliche überreste', 'totenkopf*', 'totenköpfe*', 'totenschädel*', 'gebeine', 'menschliche knochen', 'menschenknochen', 'totenmaske*', 'leichnam*', 'kopftrophäe*',
  // French and English.
  'squelette*', 'crâne humain', 'crânes humains', 'ossements', 'momie*', 'masque mortuaire', 'masques mortuaires', 'tête trophée', 'têtes trophées', 'restes humains',
  'death mask*', 'trophy head*', 'trophy skull*', 'shrunken head*', 'human remains', 'human bone*', 'scalp', 'scalps', 'cremated', 'cremains',
]);
/** "Bones" as a whole title or tag. In a longer text it is often the material ("bone") or an animal. */
const REMAINS_ALONE = /^(?:human |skeletal |old )?(?:bones|ossements|knochen|botten|beenderen|skeletal remains|ashes)$/i;

const PROPHETS = wordPattern([
  'profeet', 'profeten', 'mohammed', 'mohamed', 'mozes', 'abraham', 'izaäk', 'isaak', 'noach', 'jona', 'jonas', 'jozef', 'josef', 'david', 'salomo', 'salomon', 'christus*', 'christi', 'christo', 'christuskind*', 'jezus*',
  'johannes de doper', 'heilige maagd', 'maagd maria', 'moeder gods', 'kruisiging*', 'kruisafneming', 'geboorte van christus', 'heilige familie', 'adam en eva', 'verlosser',
  'prophet', 'propheten', 'moses', 'noah', 'jesus*', 'pantokrator*', 'heiland*', 'erlöser', 'gottesmutter*', 'muttergottes*', 'jungfrau maria', 'heilige jungfrau', 'maria mit kind', 'maria mit dem kind', 'maria orans', 'thronende maria',
  'johannes der täufer', 'kreuzigung*', 'geburt christi', 'adam und eva', 'hodegetria', 'emmanuel',
  'prophète', 'prophètes', 'jésus*', 'christ', 'christs', 'moïse', 'noé', 'sainte vierge', 'vierge marie', 'vierge à l\'enfant', 'mère de dieu', 'sainte famille', 'saint jean baptiste', 'jean baptiste', 'adam et ève',
  'virgin mary', 'madonna', 'theotokos', 'mahomet', 'mohomet', 'mahomed', 'mahound', 'holy rider',
]);
/** Names that many people bear. They count where they stand alone, or where the words after them tell a deed ("Ali receives …", "Muhammad's call to prophecy"). */
const NAMES = '(?:m[uo]ham+[ae]d|abu bakr|abou bakr|[ou]mar|[ou]thman|osman|ali|fatima|hasan|hassan|hus[ae]yn|hussein|husain|khadija|a[iy]i?sha|bilal|hamza|ibrahim|musa|isa|yusuf|nuh|sulayman|dawud|maryam|mary)';
const DEED = '(?:receiv\\w*|preach\\w*|ascend\\w*|enter\\w*|pray\\w*|speak\\w*|visit\\w*|slay\\w*|kill\\w*|fight\\w*|ride?s?|riding|meet\\w*|kneel\\w*|bless\\w*|greet\\w*|teach\\w*|lead\\w*|before|and (?:the|his|her)|on (?:buraq|the)|at (?:the|badr|uhud|mecca|medina)|in (?:the|a) (?:cave|garden|mosque)|with (?:the|his|her))';
const NAME_ALONE = new RegExp(`^(?:the |prophet |the prophet |imam |caliph |hazrat |saint |st\\.? )*${NAMES}(?: \\((?:prophet|c?a?\\.? ?\\d[^)]*)\\))?[.!]?$`, 'i');
const NAME_IN_DEED = new RegExp(`(?:^|[.;:,(]\\s*|\\b(?:showing|depicting|representing|of|when|how)\\s+)(?:the |prophet |the prophet |imam |caliph |hazrat )*${NAMES}(?:['’]s (?:call|mission|revelation|vision|ascen\\w+|night|birth|death|flight|farewell|family|companions?|sermon|birthday)|,? ${DEED})(?![\\p{L}])`, 'iu');

/** Figures with a halo, saints and angels: whom they show, the words seldom say, and a prophet may be meant. The picture waits for two readers. */
const HOLY = wordPattern([
  'saint', 'saints', 'nimbed', 'nimbate', 'haloed', 'halo', 'nimbus', 'angel', 'angels', 'archangel*', 'apostle*', 'evangelist*', 'patriarch*', 'holy man', 'holy men', 'holy figure*', 'disciple*',
  'heilige', 'heiliger', 'heiligen', 'heiliges', 'nimbiert*', 'nimbierte*', 'heiligenschein', 'engel', 'erzengel', 'apostel*', 'jünger', 'aartsengel*', 'discipel*',
  'sainte', 'saintes', 'ange', 'anges', 'archange*', 'apôtre*', 'évangéliste*', 'nimbé*',
]);

const DEAD = wordPattern([
  // Dutch and German.
  'gesneuveld*', 'gewond*', 'gevangene*', 'krijgsgevangene*', 'dode soldaten', 'dode soldaat', 'dode man', 'dode vrouw', 'doden', 'dode lichamen', 'lijk', 'lijken', 'slachtoffer*', 'terechtstelling*', 'terechtgesteld*', 'geëxecuteerd*', 'gearresteerd*', 'vluchteling*', 'gedetineerd*',
  'gefallene*', 'verwundet*', 'gefangen*', 'kriegsgefangen*', 'leiche*', 'tote', 'toter', 'toten', 'erschossen*', 'hinrichtung*', 'hingerichtet*', 'häftling*', 'flüchtling*', 'verhaftet*', 'ermordet*', 'opfer des', 'opfer der',
  // English and French, beside the engine's own list.
  'refugee', 'refugees', 'wounds', 'war casualt*', 'réfugié*', 'détenu*', 'blessé*', 'fusillé*', 'exécuté*', 'tué', 'tués',
]);
/** The Dead Sea, in Dutch, German and French. */
const NOT_THE_DEAD = /(?<!\p{L})(?:dode zee|tote[ns]? meer(?:es)?)(?!\p{L})/giu;

/** The first word of each list that stands in one of the texts. */
export type Hits = { remains?: string; prophet?: string; dead?: string; holy?: string };
/** `of`: the texts, each on its own: a title, a kind, a tag, a description. */
export function holderWords(...of: (string | undefined)[]): Hits {
  const out: Hits = {};
  for (const raw of of) {
    const t = raw?.normalize('NFC').trim();
    if (!t) continue;
    out.remains ??= REMAINS.exec(t)?.[0] ?? REMAINS_ALONE.exec(t)?.[0];
    out.prophet ??= PROPHETS.exec(t)?.[0] ?? NAME_ALONE.exec(t)?.[0] ?? NAME_IN_DEED.exec(t)?.[0].trim();
    out.dead ??= DEAD.exec(t.replace(NOT_THE_DEAD, ' '))?.[0];
    out.holy ??= HOLY.exec(t)?.[0];
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as Hits;
}

/** Words that say that a thing was looted, taken or claimed back. They change nothing: the report names the record, so that a person reads it. */
const CLAIMED = wordPattern([
  'loot*', 'plunder*', 'stolen', 'theft', 'confiscat*', 'seized', 'seizure', 'spoliat*', 'restitut*', 'repatriat*', 'nazi', 'nazis', 'nazi-era', 'is_nazi_era_provenance', 'einsatzstab', 'forced sale', 'illegal*', 'illicit*', 'smuggl*', 'claimant*', 'claim', 'claims', 'returned to',
  'raubkunst', 'raubgut', 'geraubt*', 'beschlagnahm*', 'enteignet*', 'zwangsverkauf', 'restituier*', 'roofkunst', 'geroofd*', 'gestolen', 'in beslag genomen', 'teruggave', 'pillé*', 'pillage*', 'volé', 'volés', 'saisi', 'saisie', 'spolié*', 'restitué*',
]);
export const claimWord = (...of: (string | undefined)[]): string | undefined => of.map((t) => (t ? CLAIMED.exec(t.normalize('NFC'))?.[0] : undefined)).find(Boolean);
