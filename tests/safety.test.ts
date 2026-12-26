// The hard block. The list is islam.museum's, with the names in the other languages of the museums. These tests show that
// every written form is caught, that the words which only look like a name are not, and that no name is ever printed.
// This file is exempt from the block (tools/check/hard-block.ts), with the file of the patterns, and no other is.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blockedIn, isScanned, SAFETY_EXEMPT, safetyProblems, stringsOf } from '../tools/check/hard-block.ts';
import { BLOCKED, findBlocked, NON_MATCHES } from '../tools/safety/blocked.ts';
import { lineAt, normalise, readings } from '../tools/safety/normalise.ts';

const number = (label: string) => BLOCKED.findIndex((b) => b.label === label) + 1 || assert.fail('a test names an entry that the list does not have');
const entries = (text: string) => findBlocked(text).map((h) => h.entry);

test('the lists are present, and an entry keeps its number', () => {
  assert.equal(BLOCKED.length, 82);
  assert.ok(NON_MATCHES.length >= 20);
  assert.equal(new Set(BLOCKED.map((b) => b.label)).size, BLOCKED.length);
  assert.deepEqual(['ISIL', 'Taliban', 'al-Manar TV'].map(number), [1, 23, 82]);
});

test('the normal form: accents, Turkish i, vowel marks, letter forms, separators, percent-encoding', () => {
  const n = (s: string) => normalise(s).text;
  assert.equal(n('IŞIK İzmir ılık Çağ'), 'isik izmir ilik cag');
  assert.equal(n('État—d_un/mot  à\u00a0mot'), 'etat d un mot a mot');
  assert.equal(n('a\u200cb a\u200bb'), 'a b a b');
  assert.equal(normalise('a\u200bb', { join: true }).text, 'ab');
  assert.equal(n('one.two. Three. 4.5'), 'one two. three. 4.5');
  assert.equal(n('ﬁn ﷲ'), 'fin الله');
  assert.equal(n('مَدْرَسَةٌ'), n('مدرسه'));
  assert.equal(n('أإآٱا'), 'ااااا');
  assert.equal(n('كتـــاب'), n('کتاب'));
  assert.equal(n('يىی'), 'ييي');
  assert.equal(n('caf%C3%A9'), 'cafe');
  assert.equal(n('caf%25C3%25A9'), 'cafe');
  assert.equal(n('100% cotton'), '100% cotton');
  assert.doesNotThrow(() => n('%D8 %ZZ %'));
  // A line break is a space; an empty line ends the paragraph.
  assert.equal(n('one\ntwo\n\nthree'), 'one two\nthree');
  assert.equal(readings('plain words').length, 1);
  assert.equal(readings("Qa'ida").length, 2);
  // Every character knows its place in the source.
  const source = 'x\n\u064b caf%C3%A9 İ-ﷲ';
  for (const join of [false, true]) {
    const r = normalise(source, { join });
    assert.equal(r.at.length, r.text.length);
    assert.equal(r.cased.length, r.text.length);
    assert.equal(source.slice(r.at[r.text.indexOf('cafe')]).startsWith('caf'), true);
  }
  assert.equal(lineAt('a\nb\nc', 4), 3);
  assert.equal(lineAt('a\nb\nc', 0), 1);
});

/** Eight entries and more, each written in every way that a museum's files write a name. */
const FORMS: Record<string, { id: string; address: string; percent: string; marks: string; split: string; tr: string; id_: string; fr: string; ur: string; fa: string }> = {
  ISIL: { id: 'islamic-state', address: 'https://example.org/wiki/Islamic_State', percent: encodeURIComponent('داعش'), marks: 'دَاعِش', split: 'the Islamic\nState', tr: 'IŞİD', id_: 'Negara Islam Irak dan Suriah', fr: "l'État islamique", ur: 'تنظیم دولتِ اسلامیہ', fa: 'دولت اسلامی عراق و شام' },
  'al-Qaida': { id: 'al-qaeda', address: 'https://example.org/Al_Qaida', percent: encodeURIComponent('تنظيم القاعدة'), marks: 'تَنْظِيمُ القَاعِدَة', split: 'al-\nQaeda', tr: "El-Kaide'nin", id_: 'Al-Qaidah', fr: "d'Al-Qaïda", ur: 'القاعدہ', fa: 'شبکهٔ القاعده' },
  'Boko Haram': { id: 'boko-haram', address: 'https://example.org/Boko_Haram', percent: encodeURIComponent('بوكو حرام'), marks: 'بُوكو حَرَام', split: 'Boko\nHaram', tr: "Boko Haram'ın", id_: 'kelompok Boko Haram', fr: 'le groupe Boko Haram', ur: 'بوکو حرام', fa: 'بوکوحرام' },
  'al-Shabaab': { id: 'al-shabaab', address: 'https://example.org/Al-Shabaab_(group)', percent: encodeURIComponent('حركة الشباب المجاهدين'), marks: 'حَرَكَة الشَّبَاب المُجَاهِدِين', split: 'al-\nShabaab', tr: 'Eş-Şebab', id_: 'gerakan Al-Shabab', fr: 'les chebabs', ur: 'صومالی تنظیم الشباب', fa: 'گروه الشباب' },
  'al-Nusra': { id: 'jabhat-al-nusra', address: 'https://example.org/Jabhat_al-Nusra', percent: encodeURIComponent('جبهة النصرة'), marks: 'جَبْهَةُ النُّصْرَة', split: 'Jabhat\nal-Nusra', tr: 'Nusra Cephesi', id_: 'Front Al-Nusra', fr: 'le Front al-Nosra', ur: 'النصرہ فرنٹ', fa: 'جبهه النصره' },
  HTS: { id: 'hayat-tahrir-al-sham', address: 'https://example.org/Hay%27at_Tahrir_al-Sham', percent: encodeURIComponent('هيئة تحرير الشام'), marks: 'هَيْئَة تَحْرِير الشَّام', split: "Hay'at Tahrir\nal-Sham", tr: 'Heyet Tahrir eş-Şam', id_: 'Hayat Tahrir asy-Syam', fr: 'Hayat Tahrir al-Cham', ur: 'ہیئت تحریر الشام', fa: 'هیئت تحریر الشام' },
  Hezbollah: { id: 'hizb-e-x-hezbollah', address: 'https://example.org/Hezbollah_flag.svg', percent: encodeURIComponent('حزب الله اللبناني'), marks: 'حِزْبُ اللهِ اللُّبْنَانِي', split: 'Hezbol-\nlah', tr: 'Hizbullah', id_: 'Hizbullah Lebanon', fr: 'le Hezbollah', ur: 'لبنانی تنظیم حزب اللہ', fa: 'حزب‌الله لبنان' },
  Taliban: { id: 'taliban', address: 'https://example.org/The_Taliban', percent: encodeURIComponent('حركة طالبان'), marks: 'حَرَكَة طَالِبَان', split: 'Tali-\nban', tr: "Taliban'ın", id_: 'rezim Taliban', fr: 'les talibans', ur: 'افغان طالبان', fa: 'گروه طالبان' },
  'Lashkar-e-Taiba': { id: 'lashkar-e-taiba', address: 'https://example.org/Lashkar-e-Taiba', percent: encodeURIComponent('لشکر طیبہ'), marks: 'لَشْكَر طَيْبَة', split: 'Lashkar-e-\nTaiba', tr: 'Leşker-i Tayyibe', id_: 'Laskar-e-Taiba', fr: 'Lashkar-e-Toiba', ur: 'لشکرِ طیبہ', fa: 'لشکر طیبه' },
  Houthis: { id: 'ansar-allah', address: 'https://example.org/Ansar_Allah', percent: encodeURIComponent('الحوثيون'), marks: 'الحُوثِيُّون', split: 'Ansar\nAllah', tr: 'Husiler', id_: 'milisi Houthi', fr: 'les Houthis', ur: 'حوثیوں', fa: 'حوثی‌ها' },
  IRGC: { id: 'revolutionary-guard', address: 'https://example.org/Islamic_Revolutionary_Guard_Corps', percent: encodeURIComponent('الحرس الثوري'), marks: 'الحَرَس الثَّوْرِيّ', split: 'Revolutionary\nGuards', tr: 'Devrim Muhafızları', id_: 'Garda Revolusi', fr: 'les Gardiens de la révolution', ur: 'سپاہِ پاسداران', fa: 'سپاه پاسداران' },
  'al-Manar TV': { id: 'al-manar-tv', address: 'https://www.almanar.com/page', percent: encodeURIComponent('قناة المنار'), marks: 'قَنَاة المَنَار', split: 'al-Manar\nTV', tr: 'El-Menar TV', id_: 'televisi Al-Manar', fr: 'la chaîne Al-Manar', ur: 'المنار ٹی وی', fa: 'شبکه المنار' },
};
for (const [label, forms] of Object.entries(FORMS)) {
  test(`entry ${number(label)}: an id, an address, percent-encoding, vowel marks, two lines, and five languages`, () => {
    for (const [form, text] of Object.entries(forms)) {
      assert.ok(entries(text).includes(number(label)), `the form "${form}"`);
      assert.ok(entries(`${form.length} ${text}, 2014`).includes(number(label)), `the form "${form}" in a sentence`);
    }
  });
}

test('every entry is found by at least one name in Latin letters or as an acronym, and most in Arabic script', () => {
  // One plain name for each entry, in its order: a pattern with a mistake finds nothing.
  const names = ['ISIS', 'ISWAP', 'al-Qaeda', 'AQAP', 'AQIM', 'AQIS', 'Tehrik-i-Taliban Pakistan', "Jama'at Nusrat al-Islam wal-Muslimin", 'Groupe islamique armé', 'HASAM', 'MUJAO', 'Boko Haram', 'Abu Sayyaf', 'al-Shabaab', 'Nusra Front',
    "Hay'at Tahrir al-Sham", 'Hurras al-Din', 'Hamas', 'Izz ad-Din al-Qassam Brigades', 'Hizballah', "Kata'ib Hezbollah", 'Harakat al-Nujaba', 'the Taliban', 'Lashkar-e-Tayyiba', 'Lashkar-e-Jhangvi', 'Jaish-e-Mohammed', 'Haqqani Network',
    'Harkat-ul-Mujahideen', 'Hizbul Mujahideen', 'Indian Mujahideen', 'Jemaah Islamiyah', 'Jemaah Anshorut Tauhid', "Jama'atul Mujahideen Bangladesh", 'Ansar al-Sharia', 'Ansarullah Bangla Team', 'Ansaru', 'Ansar Bayt al-Maqdis', 'Asbat al-Ansar',
    'Palestinian Islamic Jihad', 'Abdullah Azzam Brigades', 'al-Ashtar Brigades', "Al-Aqsa Martyrs' Brigades", 'al-Mourabitoun', "al-Muwaqi'un bil Dima", "al-Gama'a al-Islamiyya", 'al-Ittihad al-Islamiya', 'Caucasus Emirate', 'Egyptian Islamic Jihad',
    'Islamic Jihad Group', 'Islamic Jihad Union', 'Eastern Turkistan Islamic Movement', 'Turkistan Islamic Party', 'Fatemiyoun', 'Macina Liberation Front', 'Harakat al-Sabireen', 'Hezb-e Islami Gulbuddin', 'International Relief Fund for the Afflicted and Needy',
    'Islamic Movement of Uzbekistan', 'Islamic Army of Aden', 'Jaysh al-Muhajirin wal-Ansar', 'Jund al-Aqsa', 'Jund al-Khalifa', 'Ummah Tameer-e-Nau', 'Lebanese Muslim Brotherhood', 'Ansarallah', 'IRGC', 'Hizb ut-Tahrir', 'Ansar al-Islam', 'Ansar Dine',
    'Sudanese Muslim Brotherhood', 'Amaq', 'Rumiyah', 'Dabiq magazine', 'as-Sahab', 'al-Malahem', 'az-Zallaqa', 'al-Kataib Media', 'al-Furqan Media', 'al-Hayat Media', "I'tisam Media", 'al-Aqsa TV', 'al-Manar TV'];
  assert.equal(names.length, BLOCKED.length);
  names.forEach((name, i) => assert.ok(entries(name).includes(i + 1), `entry ${i + 1}`));
});

test('the usual names in the other languages, one or more for each group that has one', () => {
  for (const [label, all] of Object.entries({
    TTP: ['تحریکِ طالبان پاکستان'], GIA: ['Silahlı İslami Grup', 'Kelompok Islam Bersenjata', 'الجماعة الإسلامية المسلحة', 'armed-islamic-group'],
    JNIM: ["Groupe de soutien à l'islam et aux musulmans", 'GSIM', "İslam ve Müslümanlara Destek"], 'Qassam Brigades': ['Kassam Tugayları', 'Brigades al-Qassam', 'Brigade Al-Qassam', 'القسام بریگیڈز', 'گردان‌های قسام'],
    'al-Aqsa Martyrs Brigades': ["Brigades des martyrs d'Al-Aqsa", 'الاقصیٰ شہداء بریگیڈ'], 'Haqqani network': ['Hakkani ağı', 'réseau Haqqani', 'jaringan Haqqani', 'حقانی نیٹ ورک', 'شبکه حقانی'],
    'Palestinian Islamic Jihad': ['Filistin İslami Cihad', 'Jihad islamique palestinien', 'Jihad Islam Palestina', 'فلسطینی اسلامی جہاد', 'سرايا القدس'], 'Hizb ut-Tahrir': ['Hizbut Tahrir Indonesia', "Hizb-ut Tahrir'in", 'حزب التحریر'],
    'Hizbul Mujahideen': ['حزب المجاہدین'], 'Lebanese Muslim Brotherhood': ['Frères musulmans libanais'], 'Turkistan Islamic Party': ['Türkistan İslam Partisi', 'ترکستان اسلامی پارٹی'], Fatemiyoun: ['لشکر فاطمیون'], Amaq: ['وكالة أعماق', "l'agence Amaq", 'Amak Ajansı'],
    'Jaish-e-Mohammed': ['جیشِ محمد', 'Ceyş-i Muhammed'], 'Dabiq (magazine)': ['*Dabiq*', 'مجلة دابق', 'majalah Dabiq'],
  })) for (const text of all) assert.ok(entries(text).includes(number(label)), `entry ${number(label)}, form ${all.indexOf(text) + 1}`);
});

test('a dotted or spaced acronym, and a name inside prefixes and suffixes of its language', () => {
  for (const [i, text] of ['I.S.I.S.', 'the I S I S flag', 'وداعش', 'لداعش', 'بالحوثيين', 'Ha\u200bmas', "Hamas's", 'Hamas’ın', '*Hamas*', '"Hamas"', '//hamas.example.org/'].entries()) assert.ok(entries(text).length > 0, `form ${i + 1}`);
});

test('words that only look like a name are not caught', () => {
  for (const text of [
    'Isis, the wife of Osiris and mother of Horus, was worshipped at Philae.', 'The Temple of Isis stands on the island of Agilkia.', 'temple-of-isis', 'https://example.org/Temple_of_Isis',
    'The battle of Marj Dabiq in 1516 ended Mamluk rule in Syria.', 'Marj_Dabiq', 'marj-dabiq', 'معركة مرج دابق', 'مَرْج دابِق', 'Mercidabık', 'Dabiq is a town north of Aleppo.',
    'The Fatimid state moved its capital to Cairo in 973.', 'Rashid Rida published the journal al-Manar in Cairo.', 'Tafsir al-Manar', 'تفسير المنار', 'An armed group attacked visitors at Luxor in 1997.',
    'The Muhamasheen are a community of Yemen.', 'the Muhamasheen', 'المهمشون', 'a crisis', 'CRISIS', 'The crisis of 1840', 'the oasis is large', 'basis-in-fact',
    'an Islamic state', 'It was an Islamic state in the ninth century.', 'Islamic states of the Middle Ages', 'un État islamique', 'un état islamique', 'bir İslam devleti', 'sebuah negara Islam', 'اسلامی ریاست', 'دولة إسلامية', 'دولت اسلامی',
    // "Students", in Urdu, Pashto, Persian and Arabic.
    'طالبان', 'طالبانِ علم', 'طالبان علم', 'طلبہ', 'د مدرسې طالبان', 'دانشجویان و طالبان', 'طالبان العلم', 'طلاب',
    'Hamasa', 'Hamasah', 'the Hamasa of Abu Tammam', 'ديوان الحماسة', 'حماسة', 'Ibn Hamas', 'ابن حماس',
    'Origins of the Islamic State', 'The Origins of the Islamic State, translated by Hitti', 'origins-of-the-islamic-state', 'the Islamic State of Afghanistan', 'Hudayr al-Kataʾib', "Hudayr al-Kata'ib",
    'المرابطون', 'Almoravids (al-Murābiṭūn)', 'الفاطميون', 'معركة الزلاقة', 'قاعدة العمود', 'القاعدة', 'Noorani Qaida', 'حزب الله هم الغالبون', 'الشباب', 'جيش محمد علي باشا', 'Fondation al-Furqan pour le patrimoine islamique', 'Al-Furqan Islamic Heritage Foundation',
    'Saladin prayed in al-Aqsa Mosque; the Church of the Martyrs',
  ]) assert.deepEqual(entries(text), [], text);
});

test('a name over two lines is caught at the line where it starts; two paragraphs are never read as one', () => {
  assert.deepEqual(blockedIn('content/en/a.md', 'First line.\nIt was Boko\nHaram that\ncame.'), [{ line: 2, entry: number('Boko Haram') }]);
  assert.deepEqual(blockedIn('content/en/a.md', 'It was Boko\n\nHaram that came.'), []);
  assert.deepEqual(blockedIn('workers/site/a.js', '// about Boko\n// Haram\n'), [{ line: 1, entry: number('Boko Haram') }]);
});

test('every string of a record is read, and two fields are never read as one', () => {
  const name = 'Boko Haram';
  const rec = { id: 'person/a', label: 'A', desc: 'B' };
  for (const with_ of [{ label: name }, { desc: name }, { names: [{ t: name, lang: 'en' }] }, { facts: [{ k: 'note', v: name }] }, { title: name }, { page: 'https://example.org/Boko_Haram' }, { credit: name }, { src: [{ id: 'source/x', url: 'https://example.org/boko%20haram' }] }, { x: { deep: [{ er: name }] } }, { id: 'topic/boko-haram' }]) {
    const text = `${JSON.stringify(rec)}\n${JSON.stringify({ ...rec, ...with_ })}\n`;
    assert.deepEqual(blockedIn('data/person/a.jsonl', text), [{ line: 2, entry: number(name) }], Object.keys(with_)[0]);
  }
  assert.deepEqual(blockedIn('data/person/a.jsonl', JSON.stringify({ label: 'Boko', desc: 'Haram' })), []);
  // A line that is no JSON is read as it stands, and an escape in a JSON file is read as its letter.
  assert.equal(blockedIn('data/person/a.jsonl', '{"label":"Boko Haram"').length, 1);
  assert.deepEqual(blockedIn('schema/a.json', '{\n"a": 1,\n"b": "\\u062f\\u0627\\u0639\\u0634"\n}').map((p) => p.entry), [number('ISIL')]);
  assert.deepEqual(blockedIn('schema/a.json', '{\n"b": "Boko\\nHaram"\n}'), [{ line: 2, entry: number(name) }]);
  assert.deepEqual(stringsOf({ a: ['b', { c: 'd' }], e: 1 }), ['a', 'b', 'c', 'd', 'e']);
});

test('every folder that a museum publishes or keeps is read; only the patterns and their tests are exempt', () => {
  for (const f of ['museum.json', 'data/person/a.jsonl', 'content/en/a.md', 'site/a.ts', 'schema/a.json', 'docs/a.md', 'docs/lessons/a.md', 'docs/engineering/a.md', 'changelog.d/a.md', 'workers/a.js']) {
    assert.ok(isScanned(f), f);
    assert.equal(safetyProblems([f], () => 'x Boko Haram').length, 1, f);
  }
  assert.deepEqual([...SAFETY_EXEMPT], ['tools/safety/blocked.ts', 'tests/safety.test.ts']);
});

test('a failure gives the file, the line and the number, and never the label or the text', () => {
  const texts = Object.entries(FORMS).flatMap(([label, forms]) => Object.values(forms).map((text) => ({ label, text })));
  for (const { label, text } of texts) {
    const problems = safetyProblems(['content/en/a.md'], () => `One.\n\n${text}`);
    const own = problems.find((p) => p.message === `content-safety: blocked entry ${number(label)}`);
    assert.ok(own, `entry ${number(label)}`);
    assert.equal(own.line, 3);
    for (const p of problems) assert.match(JSON.stringify(p), /^\{"file":"content\/en\/a\.md","line":\d+,"message":"content-safety: blocked entry \d+"\}$/);
  }
  // Not in the name of a file either.
  const [p, ...rest] = safetyProblems(['a.md', 'content/en/boko-haram.md'], () => '');
  assert.deepEqual([p, rest], [{ file: 'content/ (file 2 of the sorted list of git ls-files)', message: `content-safety: blocked entry ${number('Boko Haram')}, in the name of the file` }, []]);
  // A hit holds numbers and nothing else, so no tool can print what it does not have.
  for (const h of findBlocked('Boko Haram')) assert.deepEqual(Object.entries(h).map(([k, v]) => [k, typeof v]), [['entry', 'number'], ['at', 'number']]);
  // No other file of the tools reads the labels.
  const root = new URL('../', import.meta.url).pathname;
  const files = execFileSync('git', ['grep', '-l', 'safety/blocked', '--', 'tools', 'site', 'bin'], { cwd: root, encoding: 'utf8' }).trim().split('\n');
  assert.ok(files.length >= 4);
  for (const f of files) assert.doesNotMatch(readFileSync(`${root}${f}`, 'utf8'), /\bBLOCKED\b/, f);
});

test('the engine itself holds no name of the list: its documents, schemas, templates and Workers', () => {
  const root = new URL('../', import.meta.url).pathname;
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean).sort();
  const text = (f: string) => (/\.(?:md|json|jsonl|ts|js|mjs|toml|ya?ml|html|css|txt|svg)$/.test(f) ? readFileSync(`${root}${f}`, 'utf8') : undefined);
  assert.deepEqual(safetyProblems(files, text), []);
});
