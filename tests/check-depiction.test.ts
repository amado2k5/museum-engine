// The second look of the check `depiction`: words in seven languages, and no flag's own data. Every person here is invented.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { holyWords, PROPHETS } from '../tools/check/depiction-words.ts';
import { parseReviews, unreviewed } from '../tools/check/depiction.ts';
import { reviewProblems } from '../tools/check/media-review.ts';
import { MediaReview } from '../tools/ingest/lib/media-review.ts';
import type { Rec } from '../tools/ingest/lib/types.ts';
import { cardKey } from '../tools/media/lib/published.ts';
import { schema } from '../tools/lib/schema.ts';

const person = (more: Partial<Rec>): Rec => ({ id: 'person/zorbal', kind: 'person', label: 'Zorbal of Aldham', img: ['media/test-1'], src: [{ id: 'source/test' }], prov: { by: 'test', v: 1 }, ...more });
const media = (more: Partial<Rec>): Rec => ({ id: 'media/test-1', kind: 'image', label: 'A picture', src: [{ id: 'source/test' }], prov: { by: 'test', v: 1 }, ...more });
const caught = (r: Rec, cleared: string[] = [], reviewed: string[] = []) => unreviewed([r], new Set(cleared), new Set(reviewed)).length === 1;
const occupation = (v: string): Partial<Rec> => ({ facts: [{ k: 'occupation', v, s: 0 }] });

test('a person with a picture and a wording in any of the languages fails without the flag', () => {
  const cases: Partial<Rec>[] = [
    { desc: 'Sahabi' }, occupation('Sahabi'), occupation('companion'), { desc: 'companion of Prophet Muhammad' }, { desc: 'wife of the Prophet Muhammad' }, { desc: 'wife of Muhammad' }, { desc: 'a grandson of Muhammad, born in Aldham' },
    { desc: 'one of the Companions' }, { desc: 'Messenger of God' }, { desc: 'Mother of the Believers' }, { desc: 'of the Ahl al-Bayt' }, { desc: 'a son of Jacob and Leah' },
    // Turkish, Indonesian, Urdu, Persian, French, Arabic.
    { desc: "Hz. Muhammed'in sahabesi" }, { desc: 'Peygamberin eşi' }, { desc: 'müminlerin annesi' }, { desc: 'Ehl-i Beyt' }, { desc: 'sahabat Nabi' }, { desc: 'istri Nabi Muhammad' }, { desc: 'Ahlul Bait' },
    { desc: 'صحابیِ رسول' }, { desc: 'نبی کریم کی زوجہ' }, { desc: 'اُمّ المؤمنین' }, { desc: 'اہلِ بیت' }, { desc: 'همسر پیامبر' }, { desc: 'از صحابه' },
    { desc: 'compagnon du Prophète' }, { desc: "l'épouse du Prophète" }, { desc: 'Mère des croyants' }, { desc: 'صَحَابِيّ' }, { desc: 'زوجة النبي' }, { desc: 'رسول الله' },
    // In any field: another name, a fact, a value of x.
    { names: [{ t: 'Zorbal al-Sahabi', lang: 'en', s: 0 }] as Rec['names'] }, { facts: [{ k: 'known for', v: 'being a companion of the Prophet', s: 0 }] }, { x: { notes: ['the Prophet’s cousin'] } }, { tie: 'a Companion who came to Aldham' },
  ];
  for (const c of cases) {
    assert.ok(caught(person(c)), JSON.stringify(c));
    assert.ok(!caught(person({ ...c, flags: ['no-depiction'] })), `flagged: ${JSON.stringify(c)}`);
    // Without a picture there is nothing to hide.
    assert.ok(!caught(person({ ...c, img: [] })), `no picture: ${JSON.stringify(c)}`);
  }
  assert.ok(!caught(person({ desc: 'companion of the Prophet' }), ['person/zorbal']), 'cleared by name with a reason');
  // A picture that depicts the person counts, whether or not the person names it.
  const both = unreviewed([person({ img: [], desc: 'Sahabi' }), media({ rel: [['depicts', 'person/zorbal', { s: 0 }]] })]);
  assert.deepEqual(both.map((p) => p.id), ['person/zorbal']);
  assert.match(both[0]!.message, /has a picture, and "sahabi" stands in its description: it needs the flag no-depiction/);
});

test('the bare name of every prophet is caught, in Latin letters and in Arabic script', () => {
  assert.equal(PROPHETS.length, 25);
  for (const label of ['Adam', 'Idris', 'Enoch', 'Noah', 'Nuh', 'Hud', 'Salih', 'Abraham', 'İbrahim', 'Lot', 'Lut', 'Ishmael', "Isma'il", 'Isaac', 'Ishaq', 'Jacob', "Ya'qub", 'Joseph', 'Yusuf', 'Job', 'Ayyub', "Shu'ayb", 'Jethro', 'Moses', 'Musa', 'Aaron',
    'Harun', 'Dhu al-Kifl', 'Dhul-Kifl', 'David', 'Dawud', 'Solomon', 'Süleyman', 'Elijah', 'Ilyas', 'Elisha', "al-Yasa'", 'Jonah', 'Yunus', 'Zechariah', 'Zakariyya', 'John the Baptist', 'Yahya', 'Jesus', 'Isa', 'Muhammad',
    'Isa ibn Maryam', 'Joseph in Islam', 'Prophet Yusuf', 'Hz. Yusuf', 'Nabi Musa', 'Ibrahim al-Khalil', 'Jesus of Nazareth', 'Hazrat Yunus', 'يُوسُف', 'موسى', 'إبراهيم الخليل', 'عيسى بن مريم', 'محمد', 'حضرت یوسف']) assert.ok(caught(person({ label })), label);
});

test('a person who only bears such a name is not caught', () => {
  for (const c of [{ label: 'Yusuf Agha of Aldham' }, { label: 'Muhammad ibn Zorbal al-Aldhami' }, { label: 'Ibrahim Pasha' }, { label: 'محمد بن زربل' }, { label: 'Ghulam Nabi Zorbal' }, { label: 'عبد النبي زربل' }, { desc: 'son of Ibrahim Pasha' }, { desc: 'brother of Sultan Muhammad' }, { desc: 'Companion of the Order of the Bath' }, { desc: 'a job at the mint, a lot of coins' }]) {
    assert.ok(!caught(person(c as Partial<Rec>)), JSON.stringify(c));
  }
});

test('a picture with such words fails unless it is withheld or in the review list', () => {
  for (const c of [
    { label: 'Joseph enthroned with angels' }, { label: 'Joseph Enthroned with Angels' }, { label: 'Muhammad enthroned with angels' }, { label: 'Muhammad Enthroned With Angels' }, { label: 'Moses Receives the Tablets' }, { label: 'Yusuf ile Züleyha' }, { label: 'يوسف وزليخا' },
    { desc: 'The Prophet on a mount' }, { x: { categories: ['Depictions of Jonah'] } }, { facts: [{ k: 'category', v: 'Companions of the Prophet', s: 0 }] }, { src: [{ id: 'source/commons', loc: 'File:Süleyman peygamber.jpg' }] },
    // A building and a street are the usual innocent case, and a person says so.
    { label: 'Mosque of Yusuf, a Companion of the Prophet, in Aldham' }, { label: 'Nabi Yunus Street' },
  ] as Partial<Rec>[]) {
    const m = media(c);
    assert.ok(caught(m), JSON.stringify(c));
    for (const flag of ['prophet-depiction', 'image-withheld']) assert.ok(!caught({ ...m, flags: [flag] }), flag);
    assert.ok(caught({ ...m, flags: ['human-remains'] }), 'another flag does not hide it');
    assert.ok(!caught(m, [], ['media/test-1']));
    assert.ok(caught(m, ['media/test-1'], ['media/test-2']), 'the list for persons does not clear a picture');
  }
  for (const label of ['A street of Aldham', 'Portrait of Muhammad Ali Zorbal', 'A bronze lute', 'Oasis at dawn']) assert.ok(!caught(media({ label })), label);
  assert.match(unreviewed([media({ label: 'Joseph enthroned with angels' })])[0]!.message, /"joseph" stands in its name\. Withhold it .* content\/reviews\/media\.json/);
});

test('the review list: who looked, the day and the reason; an entry with a mistake clears nothing', () => {
  const good = { id: 'media/test-1', reviewer: 'A reviewer', date: '2026-12-26', reason: 'a photograph of the mosque, not a depiction' };
  const read = (value: unknown) => parseReviews(JSON.stringify(value));
  assert.deepEqual(read({ v: 1, reviewed: [good] }), { entries: [good], problems: [] });
  assert.deepEqual(parseReviews(undefined), { entries: [], problems: [] });
  for (const [change, says] of [[{ id: 'person/a' }, /id of a media record/], [{ reviewer: ' ' }, /who looked/], [{ date: 'last week' }, /must be a day/], [{ date: '2026-02-31' }, /must be a day/], [{ reason: '' }, /what the picture shows/], [{ reason: undefined }, /what the picture shows/]] as const) {
    const r = read({ v: 1, reviewed: [{ ...good, ...change }] });
    assert.equal(r.entries.length, 0);
    assert.match(r.problems.join(), says);
  }
  assert.match(read({ v: 1, reviewed: [good, good] }).problems.join(), /twice/);
  for (const text of ['{', 'null', '[]', '{"v":2,"reviewed":[]}', '{"v":1}']) assert.equal(parseReviews(text).problems.length, 1, text);
});

test('one look is written down once: the check `reviewed` takes the same list', () => {
  const list = new MediaReview({ 'test.json': { about: 'A test.', looked: [{ set: 'test', pictures: 1, how: 'every picture', at: '2026-12-26' }], flag: [], clear: [], drop: [] } });
  const m = { file: 'data/media/test-00.jsonl', line: 1, rec: media({ label: 'Yaqub embraces Yusuf square', file: { base: 'test/1', w: [400], fmt: 'avif' } }) };
  assert.equal(reviewProblems(list, [m], new Map(), []).length, 1);
  assert.equal(reviewProblems(list, [m], new Map(), [], undefined, new Set(['media/test-1'])).length, 0);
});

test('a record or a picture under a caution has no preview card: a protective flag, a contested subject, an editorial frame', () => {
  const file = { base: 'test/1', w: [400], fmt: 'avif' };
  const flags = Object.keys(schema('flags').flags as Record<string, unknown>);
  const protective = ['human-remains', 'prophet-depiction', 'no-depiction', 'image-withheld', 'contested'];
  for (const f of protective) {
    assert.ok(flags.includes(f), f);
    assert.equal(cardKey({ id: 'topic/a', flags: [f] }, { file }), undefined, f);
    assert.equal(cardKey({ id: 'topic/a' }, { file, flags: [f] }), undefined, f);
  }
  assert.equal(cardKey({ id: 'topic/a', x: { frame: 'a-test-frame' } }, { file }), undefined);
  assert.equal(cardKey({ id: 'topic/a', flags: ['doubtful-position'], x: { set: 'test' } }, { file }), 'cards/topic/a.jpg');
  assert.equal(cardKey({ id: 'topic/a' }, { file }), 'cards/topic/a.jpg');
});

test('the three readings of a text', () => {
  assert.equal(holyWords('Yusuf Karim', 'name'), undefined);
  assert.equal(holyWords('Yusuf Karim', 'text'), undefined);
  assert.equal(holyWords('Yusuf Karim', 'picture'), 'yusuf');
  assert.equal(holyWords('Muhammad Karim', 'picture'), undefined);
});
