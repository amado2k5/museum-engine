// The importer of Wikimedia Commons and of the other holders of free pictures (contracts/commons.md, work order E-14). Every picture, name and number here is made up.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { linesOf, otherMediaRecord, readHolder, readSettings, reasonWords } from '../tools/ingest/commons.ts';
import { commonsMediaRecord, type Sidecar } from '../tools/ingest/lib/commons-media.ts';
import type { Look } from '../tools/safety/pictures/lines.ts';
import { decided, groupsOf, HOLY, isModern, PEOPLE, waitingGroups, wordsOfSidecar, type Group, type Readers, type Words } from '../tools/ingest/lib/picture-queue.ts';
import { linkPictures, type Picture, type Target } from '../tools/ingest/lib/pictures.ts';
import { pictureRule } from '../tools/safety/pictures/rule.ts';
import { commonsMuseum, json, picture, rowsOf, STARTED, type Bench } from './lib/commons-museum.ts';
import { ENGINE } from './lib/ingest-museum.ts';

// ── The queue: section 8. ─────────────────────────────────────────────────────────────────────────────────
const groups = (w: Partial<Words> & { title: string }, marks = {}): string => groupsOf(w, marks).map((g) => g.group).join('');
const contract = readFileSync(join(ENGINE, 'contracts', 'commons.md'), 'utf8');
test('the queue: the two word lists of the contract are there, each word', () => {
  const listed = (name: string): string[] => new RegExp(`^- \`${name}\`: (.*)\\.$`, 'm').exec(contract)![1]!.replace(/’/g, "'").split(', ')
    .flatMap((w) => (w.includes('(') ? [w.replace(/\([^)]*\)/, ''), w.replace(/[()]/g, '')] : [w]));
  assert.deepEqual([...new Set(HOLY)].sort(), [...new Set(listed('holy'))].sort());
  assert.deepEqual([...new Set(PEOPLE)].sort(), [...new Set(listed('people'))].sort());
});
test('the queue: "Dead soldiers", 1915, is A; the same words of 1780 are not', () => {
  assert.match(groups({ title: 'Dead soldiers', date: '1915' }), /A/);
  assert.doesNotMatch(groups({ title: 'Dead soldiers', date: '1780' }), /A/);
});
test('the queue: a portrait without a year is E, one of 1780 is not', () => {
  assert.equal(groups({ title: 'A portrait' }), 'E');
  assert.equal(groups({ title: 'A portrait', date: '1780' }), '');
});
test('the queue: a building of 1890 is in no group', () => assert.equal(groups({ title: 'The old tower', date: '1890', categories: ['Towers in Testland'] }), ''));
test('the queue: a tag alone puts a picture into its group', () => {
  assert.match(groups({ title: 'IMG 1', date: '1915', categories: ['Casualties of World War I'] }), /A/);
  assert.match(groups({ title: 'IMG 2', date: '2015', categories: ['Human skulls in museums'] }), /B/);
  assert.match(groups({ title: 'IMG 3', date: '1500', categories: ['Miniatures of Muhammad'] }), /[CD]/);
  assert.match(groups({ title: 'IMG 4', date: '1500', categories: ['Icons of angels'] }), /D/);
});
for (const [language, title, group] of [
  ['Turkish', 'Savaş esirleri', 'A'], ['Arabic', 'لاجئون في المدينة', 'A'], ['Russian', 'Беженцы у города', 'A'], ['Armenian', 'Հայոց ցեղասպանություն', 'A'], ['Greek', 'Πρόσφυγες στην πόλη', 'A'], ['Spanish', 'Prisioneros de guerra', 'A'], ['French', 'Orphelins de la ville', 'A'], ['Hebrew', 'פליטים בעיר', 'A'],
  ['Turkish', 'Müzedeki iskelet', 'B'], ['Arabic', 'مومياء في المتحف', 'B'], ['Russian', 'Скелет в музее', 'B'], ['Italian', 'Uno scheletro', 'B'], ['Persian', 'اسکلت در موزه', 'B'],
  ['Turkish', 'Hz. Muhammed tasviri', 'C'], ['Arabic', 'صورة النبي', 'C'], ['Persian', 'پیامبر در معراج', 'C'], ['Russian', 'Пророк на коне', 'C'], ['Greek', 'Ο Χριστός Παντοκράτωρ', 'C'], ['Armenian', 'Քրիստոսի պատկեր', 'C'], ['Turkish', 'Kerbela sahnesi', 'C'],
  ['Turkish', 'Kilisedeki fresk', 'D'], ['Arabic', 'أيقونة قديمة', 'D'], ['German', 'Mosaik in der Kirche', 'D'], ['English', 'Monastery murals', 'D'], ['Russian', 'Икона', 'D'], ['Persian', 'مینیاتور کهن', 'D'], ['Greek', 'Ο Άγιος', 'D'],
  ['Turkish', 'Köyde kadınlar', 'E'], ['Arabic', 'نساء في السوق', 'E'], ['Persian', 'زنان در بازار', 'E'], ['Russian', 'Солдаты в городе', 'E'], ['German', 'Zwei Männer', 'E'], ['Indonesian', 'Dua orang perempuan', 'E'], ['Urdu', 'عورت اور بچے', 'E'],
] as const) test(`the queue in ${language}: "${title}" is ${group}`, () => assert.ok(groups({ title, date: '1915' }).includes(group), groups({ title, date: '1915' })));
test('the queue: a word counts as a whole word', () => assert.equal(groups({ title: 'Manual of the Alibey dam', date: '1980' }), ''));
test('the queue: the ground of the licence is no word about a dead person', () => {
  const s = { ...json('sidecar.json'), categories: 'Author died more than 100 years ago public domain images|Towers', title: 'File:Tower.jpg', description: 'A tower' } as Sidecar;
  assert.deepEqual(groupsOf(wordsOfSidecar(s)), []);
  assert.deepEqual(wordsOfSidecar(s).categories, ['Towers']);
});
test('modern: no year, a year of 1900 or later beside an older one, and a category of the year', () => {
  assert.deepEqual([{ date: '' }, { date: '1899' }, { date: 'between 1890 and 1910' }, { date: '1890', categories: ['1915 in Testland'] }, { date: 'between circa 1860 and circa 1880' }].map((w) => isModern({ title: '', ...w })), [true, false, true, true, false]);
});
test('the queue: a set that the museum names, the caution of a holder and the mark of the harvest', () => {
  assert.equal(groups({ title: 'x', date: '1890' }, { wholeSetInA: 'the set y' }), 'A');
  assert.equal(groups({ title: 'x', date: '1890' }, { people: 'the caution' }), 'E');
  assert.equal(groups({ title: 'x', date: '1890' }, { remains: 'the mark' }), 'B');
});

const BY = 'ingest/commons-wikimedia-commons';
const readers = (looks: Partial<Look>[] = [], more: object = {}): Readers => ({ by: BY, looks: new Map(looks.map((l) => [l.id!, l as Look])), review: { seen: new Map(), entries: [], ...more } });
const SAW = 'a'.repeat(64);
const look = (answer: string, second?: boolean, reader = 'First Reader, reader A'): Partial<Look> => ({ id: 'media/commons-1', reader, date: '2026-12-26', answer: [answer] as Look['answer'], saw: [SAW], reason: 'It shows a wall.', ...(second ? { second: { reader: 'Second Reader, reader B', date: '2026-12-26' } as Look['second'] } : {}) });
const lets = (g: Group, r: Readers, saw: string | undefined = SAW): boolean => decided(g, 'media/commons-1', r, saw);
test('leaving the queue: nobody looked, so every group waits', () => { for (const g of ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const) assert.equal(lets(g, readers()), false, g); });
test('leaving the queue: A needs two readers, E one', () => {
  assert.deepEqual([lets('A', readers([look('no-people')])), lets('A', readers([look('no-people', true)])), lets('E', readers([look('people-alive-and-free')]))], [false, true, true]);
});
test('leaving the queue: D needs two readers who saw no figure; another answer does not do', () => {
  assert.deepEqual([lets('D', readers([look('no-figure')])), lets('D', readers([look('no-figure', true)])), lets('D', readers([look('no-people', true)]))], [false, true, false]);
});
test('leaving the queue: C needs a cleared word with two readers, or the flag, which hides the file', () => {
  const entry = (list: string, more = {}) => readers([], { entries: [{ file: 'x', list, id: 'media/commons-1', flag: 'prophet-depiction', why: 'x', ...more }] });
  assert.deepEqual([lets('C', entry('clear')), lets('C', entry('clear', { reader: 'A', saw: SAW, second: { reader: 'B' } })), lets('C', entry('flag')), lets('C', readers([look('no-figure', true)]))], [false, true, true, false]);
});
test('leaving the queue: a line answers only for the looking copy that its reader saw', () => {
  assert.equal(decided('E', 'media/commons-1', readers([look('no-people')]), undefined), false, 'no looking copy');
  assert.equal(lets('E', readers([look('no-people')]), 'b'.repeat(64)), false, 'another copy');
  assert.equal(lets('E', readers([look('no-people')]), SAW), true, 'the same copy');
});
test('leaving the queue: the importer is no reader', () => assert.equal(lets('E', readers([look('no-people', false, BY)])), false));
test('leaving the queue: only the decided groups go', () => assert.deepEqual(waitingGroups([{ group: 'D', word: 'icon' }, { group: 'E', word: 'man' }], 'media/commons-1', readers([look('no-people')]), SAW).map((g) => g.group), ['D']));

// ── The rule of the pictures on the records of the importer. ──────────────────────────────────────────────
for (const [date, state] of [[undefined, 'waiting'], ['2019-03-24 13:43:34', 'waiting'], ['1220s', 'shown']] as const) test(`the rule of the pictures: a record dated ${date ?? 'by nothing'} is ${state}`, () => {
  const made = commonsMediaRecord({ ...json('sidecar.json'), pageid: 7, set: 'a', date } as never, { base: 'commons/7', w: [400], ow: 900, oh: 700, fmt: 'avif' }, '2026-12-26');
  assert.ok('rec' in made);
  assert.equal(pictureRule([{ ...made.rec, prov: { by: BY, v: 1 } }]).of('media/commons-7').state, state);
});

// ── The settings and the lines. ───────────────────────────────────────────────────────────────────────────
test('the settings: DVIDS is off until a museum names it', () => assert.ok(!readSettings('{"v":1}').sources.includes('dvids') && readSettings('{"v":1}').sources.length === 5));
for (const [what, value] of [['no file', ''], ['another version', { v: 2 }], ['a key that is none', { v: 1, set: [] }], ['a source that is none', { v: 1, sources: ['flickr'] }], ['a row of depicts without a reason', { v: 1, depicts: [{ id: 'media/bell-1', to: 'place/x' }] }], ['depicts for a picture of Commons', { v: 1, depicts: [{ id: 'media/commons-1', to: 'place/x', why: 'x' }] }], ['a label without a path', { v: 1, labels: [{ label: 'x' }] }]] as const)
  test(`the settings: ${what} stops the step`, () => assert.throws(() => readSettings(value === '' ? '' : JSON.stringify(value)), /ingest\/commons\.json/));
const lineOf = (path: string, more = {}): [string, any] => [path, { source: 'wikimedia-commons', source_id: '1', kind: 'image', license: 'CC0', license_class: 'cc0', local_path: path, sha256: 'a'.repeat(64), ...more }];
test('the lines: one file in two sets is one item, of the first path in the alphabet', () => {
  const of = linesOf([lineOf('images/commons/b/1.jpg'), lineOf('images/commons/a/1.jpg')], readSettings('{"v":1}')).get('wikimedia-commons')!;
  assert.deepEqual(of.items.map((i) => [i.path, i.beside, i.lines.length]), [['images/commons/a/1.jpg', 'images/commons/a/1.json', 2]]);
});
test('the lines: two sets that state different licences for one file are held', () => {
  const of = linesOf([lineOf('images/commons/b/1.jpg'), lineOf('images/commons/a/1.jpg', { license: 'CC BY 4.0', license_class: 'cc-by' })], readSettings('{"v":1}')).get('wikimedia-commons')!;
  assert.deepEqual([of.items.length, of.apart.length], [0, 1]);
});
test('the lines: a set that the settings leave out, and a file that is no picture', () => {
  const of = linesOf([lineOf('images/commons/b/1.jpg'), lineOf('images/commons/a/2.svg', { source_id: '2' })], readSettings('{"v":1,"leave_out_sets":["b"]}')).get('wikimedia-commons')!;
  assert.deepEqual([of.items.length, of.counts.get('no picture'), of.counts.get('lines of a set that the settings leave out')], [0, 1, 1]);
});
test('the fact of the licence: the reason word for word, and where it stands', () => {
  assert.equal(reasonWords(['PD-old-100-expired', 'PD-Art (PD-old-100-expired)'], ['PD-old-100-expired', 'PD-Art (PD-old-100-expired)']), 'Public domain; Commons category: PD-old-100-expired; PD-Art (PD-old-100-expired)');
  assert.equal(reasonWords(['PD-old-100-expired'], ['PD Old']), 'Public domain; Commons template: PD-old-100-expired');
});

// ── The other holders: section 3. ─────────────────────────────────────────────────────────────────────────
const LINE = { source_url: 'https://example.org/x.jpg', credit: undefined };
const FILE = { base: '', w: [400], ow: 900, oh: 700, fmt: 'avif' };
const recordOf = (source: 'nasa' | 'esa' | 'dvids' | 'gertrude-bell' | 'awm', path: string, file: any, more: object = {}, line: object = LINE) =>
  otherMediaRecord(source, readHolder(source, path, line as never, file), { path, line: line as never, file: FILE, at: '2026-12-26', licence: { k: 'licence', v: 'x', s: 0 }, by: `ingest/commons-${source}`, ...more });
test('ESA, NASA, DVIDS and Bell: the id, the credit, the date in the holder\'s form, the origin', () => {
  const esa = recordOf('esa', 'images/esa/900001-testland.jpg', json('esa.json')), nasa = recordOf('nasa', 'images/nasa/library/TEST-1/TEST-1~orig.jpg', json('nasa.json'));
  const dvids = recordOf('dvids', 'images/dvids/700001.jpg', json('dvids.json')), bell = recordOf('gertrude-bell', 'images/gertrude-bell/11754/11590.jpg', json('bell.json'));
  assert.ok('rec' in esa && 'rec' in nasa && 'rec' in dvids && 'rec' in bell);
  assert.deepEqual([esa, nasa, dvids, bell].map((x) => 'rec' in x && x.rec.id), ['media/esa-900001', 'media/nasa-test-1', 'media/dvids-700001', 'media/bell-11590']);
  assert.deepEqual([esa.rec.credit, bell.rec.credit, bell.rec.kind], ['ESA', 'Gertrude Bell Archive, Newcastle University', 'photograph']);
  assert.equal(dvids.rec.facts!.find((f) => f.k === 'date')!.v, '05.18.2010');
  assert.equal(bell.rec.facts!.find((f) => f.k === 'origin')!.v, 'Album T, 1909');
  assert.ok([esa, nasa, dvids, bell].every((x) => 'rec' in x && !x.rec.start && !('alt' in x.rec.x!)));
});
test('Bell without a record file, and the War Memorial: no title and no credit without a person\'s row', () => {
  assert.ok('why' in recordOf('gertrude-bell', 'images/gertrude-bell/1/2.jpg', undefined));
  assert.ok('why' in recordOf('awm', 'images/awm/P1.jpg', undefined, { row: { label: 'A camp' } }));
  assert.ok('rec' in recordOf('awm', 'images/awm/P1.jpg', undefined, { row: { label: 'A camp', credit: 'Australian War Memorial P1' } }));
});

// ── The links: section 6. ─────────────────────────────────────────────────────────────────────────────────
const pic = (id: string, more: Partial<Picture> = {}): Picture => ({ id: `media/commons-${id}`, titles: [`Tower ${id}.jpg`], categories: [], flags: [], pixels: 1000, ...more });
const target = (more: Partial<Target> = {}): Target => ({ id: 'monument/tower', cls: 'monument', label: 'The tower', flags: [], p18: [], ...more });
const linked = (p: Picture[], x: Target[], added: { id: string; img: string; why: string }[] = []) => linkPictures(p, x, [], [], [], added).links.map((l) => [l.id, l.img, l.by]);
test('the links: P18, with an underscore for a space', () => assert.deepEqual(linked([pic('1')], [target({ p18: ['tower_1.jpg'] })]), [['monument/tower', ['media/commons-1'], ['p18']]]));
test('the links: the file\'s own statement "depicts"', () => {
  assert.deepEqual(linked([pic('1', { depicts: ['Q5', 'Q90000009'] })], [target({ wikidata: 'Q90000009' })]), [['monument/tower', ['media/commons-1'], ['depicts']]]);
  assert.deepEqual(linked([pic('1', { depicts: ['Q9000000'] })], [target({ wikidata: 'Q90000009' })]), []);
});
test('the links: the image statement leads, and "depicts" stands behind it', () => assert.deepEqual(linked([pic('1', { depicts: ['Q9'], pixels: 9999 }), pic('2')], [target({ wikidata: 'Q9', p18: ['Tower 2.jpg'] })])[0]!.slice(1), [['media/commons-2', 'media/commons-1'], ['p18', 'depicts']]));
test('the links: a file name that only looks like the subject links nothing', () => assert.deepEqual(linked([pic('1', { titles: ['The tower.jpg'] })], [target({ p18: ['The tower 2.jpg'] })]), []));
test('the links: a class that gets pictures only by hand gets none by "depicts"', () => {
  assert.deepEqual(linked([pic('1', { depicts: ['Q9'] })], [target({ id: 'object/cup', cls: 'object', wikidata: 'Q9' })]), []);
  assert.deepEqual(linked([pic('1')], [target({ id: 'object/cup', cls: 'object' })], [{ id: 'object/cup', img: 'media/commons-1', why: 'x' }])[0]![2], ['hand']);
  assert.deepEqual(linked([pic('1'), pic('2', { depicts: ['Q9'] })], [target({ id: 'object/cup', cls: 'object', wikidata: 'Q9' })], [{ id: 'object/cup', img: 'media/commons-1', why: 'x' }])[0]![1], ['media/commons-1']);
});
test('the links: a picture whose "depicts" names a record that is never shown goes to no page', () => {
  assert.deepEqual(linked([pic('1', { depicts: ['Q7', 'Q9'] })], [target({ wikidata: 'Q9' }), target({ id: 'person/one', cls: 'person', flags: ['no-depiction'], wikidata: 'Q7' })]), []);
});
test('the links: a flagged picture is linked by nothing, and by hand neither', () => assert.deepEqual(linked([pic('1', { flags: ['prophet-depiction'] })], [target({ p18: ['Tower 1.jpg'] })], [{ id: 'monument/tower', img: 'media/commons-1', why: 'x' }]), []));

// ── The whole step, in a scratch museum. ──────────────────────────────────────────────────────────────────
const PD = { license: 'Public domain', license_url: '' };
const FLICKR = { license: 'No restrictions', license_url: 'https://www.flickr.com/commons/usage/' };
const PROGRAMME = "Files from Flickr's 'The Commons'";
const whole = async (b: Bench) => {
  b.commons(1001, { sets: ['b-set', 'a-set'] });
  b.commons(1002, { sidecar: { ...PD, categories: 'PD Old' } });
  b.commons(1003, { sidecar: { ...PD, categories: 'Towers|PD-old-100-expired' } });
  b.commons(1004, { sidecar: { ...FLICKR, artist: 'The Library of Congress', date: '1890', categories: PROGRAMME } });
  b.commons(1020, { sidecar: { ...FLICKR, artist: 'The Library of Congress', date: '1891', categories: PROGRAMME }, line: { license_class: 'nkcr' } });
  b.commons(1005, { sidecar: { ...FLICKR, artist: 'The Library of Congress', date: '2014-02-25 10:00:54', categories: PROGRAMME } });
  b.commons(1006, { sidecar: { ...FLICKR, artist: 'SALTOnline', date: '1903', categories: PROGRAMME } });
  // A class that closes the work stays closed, whoever makes the statement.
  b.commons(1010, { sidecar: { ...FLICKR, artist: 'The Library of Congress', date: '1890', categories: PROGRAMME }, line: { license_class: 'read-only' } });
  b.commons(1007, { sidecar: { license: 'Licence Ouverte' } });
  b.commons(1008, { sidecar: { categories: 'AI-generated images' } });
  b.commons(1009, { ending: 'svg', bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  b.commons(1011, { sidecar: { title: 'File:Dead soldiers.jpg', date: '1915' } });
  b.commons(1012, { sidecar: { title: 'File:A skull.jpg', date: '1890' } });
  b.commons(1013, { sidecar: { title: 'File:Peygamber.jpg', date: '1500' } });
  b.commons(1014, { sidecar: { title: 'File:An icon.jpg', date: '1500' } });
  b.commons(1015, { sidecar: { title: 'File:A family.jpg', date: '1950' } });
  b.commons(1016, { bytes: await picture(150, 100) });
  b.put('esa', 'images/esa/900001-testland.jpg', await picture(900, 700, 10), { license: 'CC BY-SA 3.0 IGO', license_class: 'cc-by-sa', page: 'https://www.esa.int/x' });
  b.put('esa', 'images/esa/900001-testland.json', JSON.stringify(json('esa.json')), { kind: 'metadata', license: 'CC BY-SA 3.0 IGO', license_class: 'cc-by-sa' });
};
const media = (b: Bench): string[] => readdirSync(join(b.m.root, 'data/media')).filter((f) => f.startsWith('commons-')).flatMap((f) => b.m.read(`data/media/${f}`).split('\n').filter(Boolean).map((l) => JSON.parse(l).id as string)).sort();
const last = (text: string) => text.split('\n').filter((l) => !/^FAIL|^ {6}|checks failed/.test(l)).join('\n');

test('the whole step: records for the five that may stand, a list for the rest, and a second run writes nothing', async (t) => {
  const b = await commonsMuseum(t, whole);
  const first = b.ingest();
  assert.deepEqual(media(b), ['media/commons-1001', 'media/commons-1003', 'media/commons-1004', 'media/commons-1020', 'media/esa-900001'], first.text);
  assert.equal(b.m.record('media/commons-1001')!.x!.original, 'images/commons/a-set/1001.jpg');
  assert.equal(b.m.record('media/commons-1003')!.facts!.find((f) => f.k === 'licence')!.v, 'Public domain; Commons category: PD-old-100-expired');
  assert.match(b.m.record('media/commons-1004')!.credit!, /by the statement of the Library of Congress/);
  assert.equal(b.m.record('media/commons-1004')!.lic, 'pd');
  assert.equal(b.m.record('media/esa-900001')!.facts!.find((f) => f.k === 'licence')!.v, 'CC BY-SA 3.0 IGO');
  assert.deepEqual(rowsOf(b.m, 'commons-licence.jsonl').map((r) => [r.id, r.group]), [['media/commons-1002', 'old']]);
  const queue = rowsOf(b.m, 'commons-queue.jsonl');
  assert.deepEqual(queue.map((r) => [r.id, r.group[0]]), [['media/commons-1011', 'A'], ['media/commons-1012', 'B'], ['media/commons-1013', 'C'], ['media/commons-1014', 'D'], ['media/commons-1015', 'E']]);
  assert.deepEqual(Object.keys(queue[0]), ['id', 'group', 'word', 'title', 'date', 'description', 'categories', 'page', 'original', 'sha256', 'class', 'set', 'licence']);
  const report = b.m.read('ingest/reports/commons.md');
  for (const row of ['no picture: svg: 1', 'made or changed by artificial intelligence: 1', '"No restrictions", held: a private institution: the founder may widen the rule: 1', '"No restrictions", held: a public institution, and no date before 1930: 1', 'pictures too small or unreadable: 1', 'files in two sets or more: 1'])
    assert.ok(report.includes(`- ${row}\n`), row);
  assert.match(report, /"Licence Ouverte", which waits for the founder \(1\)/);
  assert.match(b.m.read('ingest/reports/held.md'), /set `testville`.*5 pictures wait for the picture review of the museum/);
  const before = b.m.snapshot();
  assert.match(b.ingest().text, /commons: nothing new/);
  assert.deepEqual(b.m.snapshot(), before);
});
test('a sidecar without a line stops the step, names the request, and nothing is written', async (t) => {
  const b = await commonsMuseum(t, (b) => { b.commons(1001); b.commons(1002, { beside: false }); });
  const before = b.m.snapshot();
  const r = b.ingest();
  assert.notEqual(r.code, 0);
  assert.match(r.text, /commons: 1 sidecars of Wikimedia Commons have no manifest line, for example images\/commons\/testville\/1002\.json\. They were asked of the ground work on 26 December 2026: "manifest lines for the Commons sidecars"/);
  const after = b.m.snapshot();
  assert.deepEqual(Object.keys(after).filter((f) => /^data\/media\/commons/.test(f) || f.includes('commons-queue')), []);
  assert.deepEqual(Object.keys(before).filter((f) => f.startsWith('data/media')), Object.keys(after).filter((f) => f.startsWith('data/media')));
});
test('a plan names what it would write, prints the counts and writes nothing but the report on the manifests', async (t) => {
  const b = await commonsMuseum(t, whole);
  const before = b.m.snapshot();
  const { text } = b.ingest('--plan');
  assert.match(text, /write {2}media\/commons-1001/);
  assert.match(text, /count, wikimedia-commons.*records given to the gate: 4/);
  assert.match(last(text).trim(), /This was a plan: nothing was written but ingest\/reports\/manifest\.md\.$/);
  const after = b.m.snapshot();
  assert.deepEqual(Object.keys(after).filter((f) => after[f] !== before[f]), ['ingest/reports/manifest.md']);
});
test('a file that is not whole yet is passed over and counted, and imported once it is there', async (t) => {
  const b = await commonsMuseum(t, (b) => { b.commons(1001); b.commons(1002); b.commons(1003); });
  const [one, two] = ['1001.jpg', '1002.json'].map((f) => join(b.m.raw, 'images/commons/testville', f));
  const kept = [readFileSync(one!), readFileSync(two!)];
  writeFileSync(one!, kept[0]!.subarray(0, 100));
  rmSync(two!);
  b.ingest();
  assert.deepEqual(media(b), ['media/commons-1003']);
  assert.match(b.m.read('ingest/reports/commons.md'), /not finished: passed over, and looked at again in the next run: 2/);
  writeFileSync(one!, kept[0]!); writeFileSync(two!, kept[1]!);
  b.ingest();
  assert.equal(media(b).length, 3);
});
test('a record that was imported stays while its files are away', async (t) => {
  const b = await commonsMuseum(t, (b) => { b.commons(1001); b.commons(1003, { sidecar: { ...PD, categories: 'PD-old-100-expired' } }); b.commons(1005); });
  b.ingest();
  const was = b.m.record('media/commons-1003');
  for (const f of ['1003.jpg', '1003.json', '1001.json']) rmSync(join(b.m.raw, 'images/commons/testville', f));
  b.lines.splice(b.lines.findIndex((l) => l.source_id === '1005'), 2);
  b.save();
  b.ingest();
  assert.deepEqual(media(b), ['media/commons-1001', 'media/commons-1003']);
  assert.deepEqual(b.m.record('media/commons-1003'), was);
});
test('templates: a reason in the field counts when the harvest has started and a line has the key', async (t) => {
  const s = (templates?: unknown) => ({ ...PD, categories: 'PD Old', ...(templates ? { templates } : {}) });
  const T = ['Box-shadow', 'PD-Layout', 'PD-old-100-expired/en', 'PD-old-100-expired'];
  const fill = (b: Bench) => {
    b.commons(1, { sidecar: s(T), beside: { templates: T } });
    b.commons(2, { sidecar: s(), beside: {} });
    b.commons(3, { sidecar: s(T) });
    b.commons(4, { sidecar: s(T), line: { templates: T } });
    b.commons(5, { sidecar: s(T.join('|')), beside: { templates: T.join('|') } });
    b.commons(6, { sidecar: s(['PD-Atlantis', 'Box-shadow']), beside: { templates: ['PD-Atlantis', 'Box-shadow'] } });
  };
  const b = await commonsMuseum(t, fill);
  b.ingest();
  assert.deepEqual(media(b), ['media/commons-1', 'media/commons-4', 'media/commons-5']);
  const report = b.m.read('ingest/reports/commons.md');
  assert.match(report, /- PD-Atlantis: 1/);
  assert.doesNotMatch(report, /- Box-shadow/);
  assert.match(report, /the templates are not there yet: 2/);
  const c = await commonsMuseum(t, fill, {}, { status: STARTED.replace('GROWING', 'NOT STARTED') });
  c.ingest();
  assert.deepEqual(media(c), []);
});
test('two licences: a photograph of a free work takes the photograph\'s licence and names its maker', async (t) => {
  const templates = ['PD-old-100-expired', 'CC-BY-SA-3.0-IGO'];
  const b = await commonsMuseum(t, (b) => b.commons(1, {
    sidecar: { ...PD, title: 'File:Test carpet.jpg', artist: 'Unknown author', credit: 'Photograph by A. Photographer from the Test Museum', date: '2010', categories: 'Carpets in Testland|PD-old-100-expired', templates },
    beside: { templates }, line: { templates },
  }));
  const r = b.ingest();
  assert.deepEqual(media(b), ['media/commons-1'], r.text);
  const rec = b.m.record('media/commons-1')!;
  assert.equal(rec.lic, 'cc-by-sa');
  assert.equal(rec.facts!.find((f) => f.k === 'licence')!.v, 'CC BY-SA 3.0 IGO');
  assert.equal(rec.facts!.find((f) => f.k === 'photographer')!.v, 'A. Photographer');
  assert.match(rec.credit!, /photograph: A\. Photographer/);
  assert.match(String(rec.facts!.find((f) => f.k === 'the work that it shows')!.v), /^Public domain; Commons category: PD-old-100-expired/);
});
test('two licences: a Creative Commons picture that names nobody waits', async (t) => {
  const templates = ['PD-old-100-expired', 'CC-BY-3.0'];
  const b = await commonsMuseum(t, (b) => b.commons(1, {
    sidecar: { ...PD, title: 'File:Test carpet.jpg', artist: 'Unknown author', credit: 'Own work', date: '2010', categories: 'Carpets in Testland|PD-old-100-expired', templates },
    beside: { templates }, line: { templates },
  }));
  b.ingest();
  assert.deepEqual(media(b), []);
  assert.deepEqual(rowsOf(b.m, 'commons-licence.jsonl').map((r) => [r.id, r.group]), [['media/commons-1', 'maker']]);
});
test('a reason that speaks only of the object is held', async (t) => {
  const b = await commonsMuseum(t, (b) => b.commons(1, {
    sidecar: { ...PD, title: 'File:Gold coin of Testland.jpg', artist: 'Unknown author', credit: 'Photograph by A. Photographer from the Test Museum', date: '2010', categories: 'Coins of Testland|PD-old-100-expired' },
  }));
  const r = b.ingest();
  assert.deepEqual(media(b), [], r.text);
  assert.deepEqual(rowsOf(b.m, 'commons-licence.jsonl').map((r) => [r.id, r.group, r.word]), [['media/commons-1', 'photograph', 'coin']]);
});
test('a running deletion request or a disputed licence is held before any record is written', async (t) => {
  const b = await commonsMuseum(t, (b) => {
    b.commons(1, { sidecar: { categories: 'Deletion requests October 2026|Testland photographs' } });
    b.commons(2, { sidecar: { templates: ['Delete', 'Information'] } });
    b.commons(3, { sidecar: { templates: ['Wrong license'] } });
    b.commons(4);
  });
  const r = b.ingest();
  assert.deepEqual(media(b), ['media/commons-4'], r.text);
  assert.deepEqual(rowsOf(b.m, 'commons-licence.jsonl').map((r) => [r.id, r.group, r.word]), [
    ['media/commons-1', 'disputed', 'Deletion requests October 2026'], ['media/commons-2', 'disputed', 'Delete'], ['media/commons-3', 'disputed', 'Wrong license'],
  ]);
});
test('every leaf of a manuscript waits for a look, and a set of group D can be named', async (t) => {
  const b = await commonsMuseum(t, (b) => {
    b.commons(1, { sidecar: { title: 'File:Iskendername scene.jpg', date: '1416', description: 'A painted leaf.', categories: 'Manuscripts of Testland' } });
    b.commons(2, { sidecar: { title: 'File:Tower 2.jpg', date: '1416', description: 'A leaf of an old book.', categories: 'Books' } });
  }, { group_d_sets: ['testville'] });
  const r = b.ingest();
  assert.deepEqual(media(b), [], r.text);
  assert.deepEqual(rowsOf(b.m, 'commons-queue.jsonl').map((r) => [r.id, r.group]), [['media/commons-1', ['D']], ['media/commons-2', ['D']]]);
});
test('the gate itself refuses what has no reason, whatever an importer does with the answer', async (t) => {
  const b = await commonsMuseum(t, (b) => {
    b.commons(1, { sidecar: { ...PD, categories: 'PD-old-100-expired' } }); b.commons(2, { sidecar: { ...PD, categories: 'PD Old' } });
    b.commons(3, { sidecar: { ...FLICKR, artist: 'The Library of Congress', date: '1890', categories: PROGRAMME } }); b.commons(4, { sidecar: { ...FLICKR, artist: 'SALTOnline', date: '1903', categories: PROGRAMME } });
  });
  const paths = [1, 2, 3, 4].map((n) => `images/commons/testville/${n}`);
  b.m.steps(b.m.partial('asks', [], { want: paths.flatMap((p) => [`${p}.jpg`, `${p}.json`]), code: `console.log('COPY ' + ${JSON.stringify(paths)}.map((p) => { gate.reason(p + '.jpg', p + '.json', { started: true }); return gate.licence(p + '.jpg', 'picture').copy; }).join(' '));` }));
  assert.match(b.ingest('--plan').text, /COPY true false true false/);
});
test('a sidecar of another page stops the step', async (t) => {
  const b = await commonsMuseum(t, (b) => b.commons(1001, { sidecar: { pageid: 1002 } }));
  const r = b.ingest();
  assert.match(r.text, /nothing of it can be trusted/);
  assert.equal(b.m.has('ingest/reports/commons.md'), false);
});
test('held: a sidecar that states another licence, and a picture that the harvest withholds', async (t) => {
  const b = await commonsMuseum(t, (b) => { b.commons(1, { line: { license: 'CC0', license_class: 'cc0' } }); b.commons(2, { line: { image_withheld: 'a reason' } }); b.commons(3); });
  b.ingest();
  assert.deepEqual(media(b), ['media/commons-3']);
  assert.match(b.m.read('ingest/reports/commons.md'), /withheld by the harvest: 1/);
});
test('a museum without lines of Commons: the step makes nothing and does not fail', async (t) => {
  const b = await commonsMuseum(t, () => {});
  assert.match(b.ingest().text, /commons: lines: 0 new/);
  assert.deepEqual(media(b), []);
});
test('"depicts" is kept as numbers; one of a record that is never shown puts the picture into the queue', async (t) => {
  const b = await commonsMuseum(t, (b) => { b.commons(1, { sidecar: { depicts: 'Q90000009|x' } }); b.commons(2, { sidecar: { depicts: 'Q90000077' } }); });
  b.m.write('data/person/trial-00.jsonl', JSON.stringify({ id: 'person/trial-one', kind: 'person', label: 'Trial One', flags: ['no-depiction'], ext: { wikidata: 'Q90000077' }, src: [{ id: 'source/test-dataset', loc: 'x' }], prov: { by: 'tests/fixture', v: 1 } }) + '\n');
  b.ingest();
  assert.deepEqual(b.m.record('media/commons-1')!.x!.depicts, ['Q90000009']);
  assert.deepEqual(rowsOf(b.m, 'commons-queue.jsonl').map((r) => [r.id, r.group]), [['media/commons-2', ['C']]]);
});
test('a reader lets a picture out of the queue, and a refusal keeps it out', async (t) => {
  const b = await commonsMuseum(t, (b) => { for (const id of [1, 2, 3]) b.commons(id, { sidecar: { title: `File:A family ${id}.jpg`, date: '1950' } }); });
  b.ingest();
  assert.deepEqual(media(b), []);
  const looked = b.m.tool('tools/media/look.ts');
  assert.equal(looked.code, 0, looked.text);
  const rows = rowsOf(b.m, 'commons-queue.jsonl');
  const saw = (id: string): string => rows.find((r) => r.id === id)!.saw;
  const file = b.m.json<{ reviewed: object[] }>('content/reviews/media.json');
  const by = (id: string) => ({ reader: 'Test Reviewer, reader A', date: '2026-12-26', saw: saw(id) });
  file.reviewed.push({ id: 'media/commons-1', answer: 'people-alive-and-free', ...by('media/commons-1') }, { id: 'media/commons-2', answer: 'refuse', ...by('media/commons-2'), reason: 'It shows a private home.' });
  b.m.write('content/reviews/media.json', file);
  b.ingest();
  assert.deepEqual(media(b), ['media/commons-1']);
  assert.deepEqual(rowsOf(b.m, 'commons-queue.jsonl').map((r) => r.id), ['media/commons-3']);
});
test('a changed original ends the signature: the old review line no longer lets the picture out', async (t) => {
  const b = await commonsMuseum(t, (b) => b.commons(1, { sidecar: { title: 'File:A family 1.jpg', date: '1950' } }));
  b.ingest();
  const looked = b.m.tool('tools/media/look.ts');
  assert.equal(looked.code, 0, looked.text);
  const first = rowsOf(b.m, 'commons-queue.jsonl')[0]!;
  const file = b.m.json<{ reviewed: object[] }>('content/reviews/media.json');
  file.reviewed.push({ id: 'media/commons-1', answer: 'people-alive-and-free', reader: 'Test Reviewer, reader A', date: '2026-12-26', saw: first.saw });
  b.m.write('content/reviews/media.json', file);
  b.ingest();
  assert.deepEqual(media(b), ['media/commons-1']);
  const path = 'images/commons/testville/1.jpg';
  const bytes = await picture(900, 688, 130);
  writeFileSync(join(b.m.raw, path), bytes);
  const line = b.lines.find((l) => l.local_path === path)!;
  line.sha256 = createHash('sha256').update(bytes).digest('hex');
  line.file_size_bytes = bytes.length;
  b.save();
  const r = b.ingest();
  assert.deepEqual(media(b), [], r.text);
  const row = rowsOf(b.m, 'commons-queue.jsonl')[0]!;
  assert.equal(row.sha256, line.sha256);
  assert.equal(row.saw, undefined, 'the looking copy of the old file answers for nothing');
});
test('changed words beside the picture ask for a new look; the old words count again when they come back', async (t) => {
  const b = await commonsMuseum(t, (b) => b.commons(1, { sidecar: { title: 'File:A family 1.jpg', date: '1950' } }));
  b.ingest();
  const looked = b.m.tool('tools/media/look.ts');
  assert.equal(looked.code, 0, looked.text);
  const first = rowsOf(b.m, 'commons-queue.jsonl')[0]!;
  const file = b.m.json<{ reviewed: object[] }>('content/reviews/media.json');
  file.reviewed.push({ id: 'media/commons-1', answer: 'people-alive-and-free', reader: 'Test Reviewer, reader A', date: '2026-12-26', saw: first.saw });
  b.m.write('content/reviews/media.json', file);
  b.ingest();
  assert.deepEqual(media(b), ['media/commons-1']);
  assert.equal(rowsOf(b.m, 'commons-released.jsonl').length, 1);
  const path = 'images/commons/testville/1.json';
  const sidecarPath = join(b.m.raw, path);
  const before = readFileSync(sidecarPath);
  const changed = JSON.parse(before.toString('utf8'));
  changed.description = 'A family beside a wall, in the words of the changed file page.';
  const bytes = Buffer.from(JSON.stringify(changed));
  writeFileSync(sidecarPath, bytes);
  const line = b.lines.find((l) => l.local_path === path)!;
  const oldHash = line.sha256;
  line.sha256 = createHash('sha256').update(bytes).digest('hex');
  line.file_size_bytes = bytes.length;
  b.save();
  const r = b.ingest();
  assert.deepEqual(media(b), [], r.text);
  assert.match(rowsOf(b.m, 'commons-queue.jsonl')[0]!.again, /words beside it have changed/);
  writeFileSync(sidecarPath, before);
  line.sha256 = oldHash;
  line.file_size_bytes = before.length;
  b.save();
  const back = b.ingest();
  assert.deepEqual(media(b), ['media/commons-1'], back.text);
});
test('a name that the rule of the pictures refuses at the door stands in the queue, and two readers answer both', async (t) => {
  const b = await commonsMuseum(t, (b) => b.commons(1, { sidecar: { title: 'File:Sulaiman enthroned.jpg', date: '1550', description: 'A leaf of an album.', categories: 'Album leaves' } }));
  b.ingest();
  assert.deepEqual(rowsOf(b.m, 'commons-queue.jsonl').map((r) => [r.id, r.group]), [['media/commons-1', ['D']]]);
  const looked = b.m.tool('tools/media/look.ts');
  assert.equal(looked.code, 0, looked.text);
  const saw = rowsOf(b.m, 'commons-queue.jsonl')[0]!.saw;
  const file = b.m.json<{ reviewed: object[] }>('content/reviews/media.json');
  file.reviewed.push({ id: 'media/commons-1', answer: 'no-figure', reader: 'Test Reviewer, reader A', date: '2026-12-26', saw, reason: 'It shows a sultan of Testland on a throne; the caption names him.', second: { reader: 'Test Checker, reader B', date: '2026-12-26' } });
  b.m.write('content/reviews/media.json', file);
  const r = b.ingest();
  assert.deepEqual(media(b), ['media/commons-1'], r.text);
});
test('read once: a plan and the import after it read a sidecar and an original one time', async (t) => {
  const b = await commonsMuseum(t, (b) => { b.commons(1); b.commons(2, { sidecar: { ...PD, categories: 'PD Old' } }); });
  b.ingest('--plan');
  const kept = join(b.m.dir, 'work/ingest/commons-read.jsonl');
  const rows = readFileSync(kept, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual([rows.filter((r) => r.text).length, rows.filter((r) => r.read).length], [2, 1]);
  const size = readFileSync(kept).length;
  b.ingest();
  assert.equal(readFileSync(kept).length, size);
  assert.deepEqual(media(b), ['media/commons-1']);
});
test('read once: a kept text whose hash is not that of the line is not believed', async (t) => {
  const b = await commonsMuseum(t, (b) => b.commons(1));
  b.ingest('--plan');
  const kept = join(b.m.dir, 'work/ingest/commons-read.jsonl');
  writeFileSync(kept, readFileSync(kept, 'utf8').replaceAll('A Made-up Maker', 'A False Maker'));
  b.ingest();
  assert.match(b.m.record('media/commons-1')!.credit!, /A Made-up Maker/);
});
test('read once: where the work folder lies in a repository nothing is kept', async (t) => {
  const b = await commonsMuseum(t, (b) => b.commons(1));
  b.m.ingest(['--plan'], { MUSEUM_WORK: join(b.m.root, 'work') });
  assert.equal(b.m.has('work/ingest/commons-read.jsonl'), false);
});
test('the whole way: import, derive, the looking copy with the same hash, and the links', async (t) => {
  const b = await commonsMuseum(t, (b) => {
    b.commons(1001, { sidecar: { categories: 'Old tower of Testville', depicts: 'Q90000009' } }); b.commons(1002, { sidecar: { categories: 'Old tower of Testville' } });
    b.commons(1003, { sidecar: { title: 'File:A family.jpg', date: '1950', categories: 'Families' } });
  });
  b.ingest();
  const looked = b.m.tool('tools/media/look.ts');
  assert.equal(looked.code, 0, looked.text);
  const row = rowsOf(b.m, 'commons-queue.jsonl')[0];
  assert.match(row.saw, /^[0-9a-f]{64}$/);
  // The queue keeps the hash in the next import, while the original is the same.
  b.m.write('ingest/commons.json', { v: 1, leave_out_sets: ['nothing'] });
  b.ingest();
  assert.equal(rowsOf(b.m, 'commons-queue.jsonl')[0].saw, row.saw);
  const file = b.m.json<{ reviewed: object[] }>('content/reviews/media.json');
  file.reviewed.push({ id: 'media/commons-1003', answer: 'people-alive-and-free', reader: 'Test Reviewer, reader A', date: '2026-12-26', saw: row.saw });
  b.m.write('content/reviews/media.json', file);
  b.ingest();
  const derived = b.m.tool('tools/media/derive.ts');
  // The pictures of the test museum itself have no original here; none of the pictures of this import fails.
  assert.doesNotMatch(readFileSync(join(b.m.dir, 'work/media-work/derive-failed.jsonl'), 'utf8'), /commons\//, derived.text);
  const made = join(b.m.dir, 'work/media/commons');
  for (const f of ['1001-400.avif', '1001-900.avif', '1003-900.avif']) assert.ok(existsSync(join(made, f)), f);
  assert.equal(createHash('sha256').update(readFileSync(join(made, '1003-900.avif'))).digest('hex'), row.saw);

  const tower = { id: 'monument/trial-tower', kind: 'tower', label: 'The Trial Tower', ext: { wikidata: 'Q90000009' }, x: { commonscat: 'Old tower of Testville' }, src: [{ id: 'source/test-dataset', loc: 'x' }], prov: { by: 'tests/fixture', v: 1 } };
  b.m.write('data/monument/trial-00.jsonl', JSON.stringify(tower) + '\n');
  b.m.write('schema/picture-links.json', { about: 'Made up', not: [], lead: [], add: [], none: [] });
  b.m.write('schema/pictures-waiting.json', { about: '', stopped: '', chosen: [], look: [] });
  // The linker asks the work file of the Wikidata import about records without statements of their own.
  mkdirSync(join(b.m.dir, 'work/wd'), { recursive: true });
  writeFileSync(join(b.m.dir, 'work/wd/compact.jsonl'), '');
  const plan = b.m.tool('tools/ingest/pictures.ts', '--plan');
  assert.match(plan.text, /This was a plan: nothing was written\./, plan.text);
  assert.equal(b.m.has('ingest/reports/commons-category.jsonl'), false);
  const before = b.m.snapshot();
  const linkedNow = b.m.tool('tools/ingest/pictures.ts');
  assert.equal(linkedNow.code, 0, linkedNow.text);
  // The linker writes the links and its one report, and no record.
  const after = b.m.snapshot();
  assert.deepEqual([...new Set([...Object.keys(before), ...Object.keys(after)])].filter((f) => before[f] !== after[f] && !/^derived\/pictures\/[a-z]+\.jsonl$/.test(f)), ['ingest/reports/commons-category.jsonl']);
  assert.ok(b.m.read('derived/pictures/monument.jsonl').includes('{"id":"monument/trial-tower","img":["media/commons-1001"],"by":["depicts"]}\n'));
  assert.deepEqual(rowsOf(b.m, 'commons-category.jsonl').map((r) => [r.id, r.record, r.category]), [['media/commons-1002', 'monument/trial-tower', 'Old tower of Testville']]);
});
