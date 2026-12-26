// The editorial method in the engine: the frames of a museum, the order of the labels, the words left to others, the second reader,
// and that a framed page nobody has read is in no file of the build.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { frameView, quietNotice, tensionView } from '../site/kit/frames.ts';
import { formOf, leaveOutUnread, pageHash, pageText, parsePageReviews, PAGE_REVIEWS, perspectives, readPageReviews, splitViews, textOf, unreadPages, withoutUnread, type Frame, type Perspectives } from '../site/lib/frames.ts';
import { Notes, splitFront } from '../site/lib/prose.ts';
import { placeInTime } from '../site/lib/place-in-time.ts';
import { storyPictures } from '../site/lib/story.ts';
import { load } from '../site/lib/store.ts';
import { framesCheck, matterFaults, perspectivesFaults, recordSays, tensionFaults, wordFaults } from '../tools/check/frames.ts';
import { CHECKS } from '../tools/check/run.ts';
import { projectData } from '../tools/graph/project.ts';
import { framedRecords, lineProblems, secondReaderCheck, secondReaderLaunchCheck, waitingPages } from '../tools/check/second-reader.ts';

const ENGINE = join(import.meta.dirname, '..');
const ID = 'event/test-expulsion';
const base = JSON.parse(readFileSync(join(ENGINE, 'schema', 'perspectives.json'), 'utf8')) as Perspectives;
const FILE = `content/en/${ID}.md`;
const matter = () => splitViews(splitFront(textOf(ID)!, FILE).body, FILE);
const frame = () => perspectives().frames[ID]!;

// ---- The frames of a museum ---------------------------------------------------------------------------------------

const LABELS = ['Finding of the Test Court', 'Academic consensus', 'Academic debate', 'Official position of Testland', 'Official position of Betaland', "The Gammans' own account", "The Sunni scholars' own account"];
const plain: Frame = { frame: 'test', kind: 'A', order: 'modern', labels: ['Academic consensus'], left_to_others: ['word'], way_out: 'place/x' };
const faults = (f: Partial<Frame>, more: Record<string, Frame> = {}, labels = LABELS): string => perspectivesFaults(base, { ...base, labels, frames: { 'event/a': { ...plain, ...f }, ...more } }).join('\n');

test('a label has one of the forms of the method', () => {
  assert.deepEqual(formOf('Finding of the Test Court', base.forms), { form: 'finding', who: 'the Test Court' });
  assert.deepEqual(formOf("The Gammans' own account", base.forms), { form: 'community', who: 'The Gammans' });
  assert.deepEqual(formOf('Testland’s own account', base.forms), { form: 'community', who: 'Testland' });
  for (const l of ['Official position of ', 'Academic consensus of all', 'The truth', '']) assert.equal(formOf(l, base.forms), undefined, l);
  assert.match(faults({}, {}, [...LABELS, 'The truth']), /the label "The truth" has none of the forms/);
});

test('the labels of a frame stand in the order of section 4', () => {
  assert.equal(faults({ labels: ['Finding of the Test Court', 'Academic consensus', 'Official position of Testland', 'Official position of Betaland', "The Gammans' own account"] }), '');
  // The order inside the group of the official positions is the museum's.
  assert.equal(faults({ labels: ['Official position of Betaland', 'Official position of Testland'] }), '');
  assert.match(faults({ labels: ['Official position of Testland', 'Academic consensus'] }), /"Academic consensus" must stand before "Official position of Testland"/);
  assert.match(faults({ labels: ['Academic consensus', 'Finding of the Test Court'] }), /"Finding of the Test Court" must stand before/);
  assert.equal(faults({ order: 'islamic', labels: ["The Sunni scholars' own account", 'Academic debate', "The Gammans' own account"] }), '');
  assert.match(faults({ order: 'islamic', labels: ['Academic debate', "The Sunni scholars' own account"] }), /must stand before "Academic debate"/);
  assert.match(faults({ order: 'ancient', labels: ['Official position of Testland'] }), /has no place in the order "ancient"/);
  assert.equal(faults({ kind: 'D', order: undefined, labels: ["The Gammans' own account", 'Academic consensus'] }), '');
});

test('a frame names a kind of the schema, its order, words, a way out, and labels of the closed list', () => {
  assert.match(faults({ kind: 'H' }), /the kind "H" is none of A, B, C, D, E, F, G/);
  assert.match(faults({ order: undefined }), /"order" must be one of ancient, islamic, modern/);
  assert.match(faults({ kind: 'C', order: 'ancient' }), /"order" must be one of modern for the kind C/);
  assert.match(faults({ labels: ['Official position of Nowhere'] }), /not in "labels", the closed list/);
  assert.match(faults({ labels: ['Academic consensus', 'Academic consensus'] }), /stands twice/);
  assert.match(faults({ left_to_others: [] }), /"left_to_others" must list/);
  assert.match(faults({ way_out: 'event/a' }), /stands under a frame itself/);
  assert.match(faults({ verdict: 'x' } as Partial<Frame>), /"verdict" is no key of a frame/);
  assert.match(perspectivesFaults(base, { ...base, forms: { ...base.forms, truth: ['The truth'] } }).join(), /"forms" belongs to the engine/);
});

test('two pages of one frame have one order', () => {
  const a = ['Official position of Testland', 'Official position of Betaland'];
  assert.equal(faults({ labels: a }, { 'event/b': { ...plain, labels: ['Academic consensus', ...a] } }), '');
  assert.match(faults({ labels: a }, { 'event/b': { ...plain, labels: [...a].reverse() } }), /event\/b: its labels stand in another order than those of event\/a/);
});

// ---- The text of a page -------------------------------------------------------------------------------------------

const cut = (labels: string[], core = 'Agreed {cite:a}.') => splitViews(`${core}\n\n${labels.map((l) => `:: view ${l}\n\nText {cite:b}.\n`).join('\n')}\n:: end\n`, 'x.md');

test('a page has every label of its frame and no other, in the order of the frame, and a source for each text', () => {
  const f = { labels: ['Academic consensus', 'Official position of Testland', 'Official position of Betaland'] };
  assert.deepEqual(matterFaults(cut(f.labels), f), []);
  assert.deepEqual(matterFaults(cut(f.labels.slice(0, 2)), f), ['the label "Official position of Betaland" of the frame is missing']);
  assert.deepEqual(matterFaults(cut([...f.labels, 'Academic debate']), f), ['the label "Academic debate" is not one of the frame']);
  // Wrong order inside the group of the official positions.
  assert.deepEqual(matterFaults(cut([f.labels[0]!, f.labels[2]!, f.labels[1]!]), f), ['the label "Official position of Testland" must stand before "Official position of Betaland": the order of the frame']);
  assert.match(matterFaults(cut([...f.labels, f.labels[0]!]), f).join(), /stands twice/);
  assert.match(matterFaults(cut(f.labels, ''), f).join(), /no agreed core/);
  assert.match(matterFaults(cut(f.labels, 'Agreed.'), f).join(), /its agreed core names no source/);
  const m = cut(f.labels);
  m.views[1]!.text = 'No source.';
  assert.deepEqual(matterFaults(m, f), ['the account under "Official position of Testland" names no source']);
  assert.throws(() => splitViews(':: part x\n\ntext', 'x.md'), /has no place in the account of a record/);
});

test('a word left to others fails in the museum\'s own voice and is free under a label, and no message prints it', () => {
  const f = { left_to_others: ['resettlement', 'just war'] };
  const rec = framedRecords().get(ID)!;
  const say = (r: Partial<typeof rec>, m = matter()) => wordFaults(recordSays({ ...rec, ...r }, m), f);
  assert.ok(matter().views.some((v) => /resettlement/.test(v.text)), 'the word stands in an account of the test page');
  assert.deepEqual(say({}), []);
  assert.match(wordFaults(recordSays(rec, matter()), { left_to_others: ['expulsion of 1900', 'expulsion'] }).join('\n'), /the label uses word 1 [\s\S]*the printed kind uses word 2/);
  const own = [say({ desc: 'The Resettlements of 1900' }), say({ facts: [{ k: 'what', v: 'a just war' }] } as Partial<typeof rec>), say({}, { ...matter(), text: 'A resettlement {cite:x}.' }), say({}, { ...matter(), after: 'After the resettlement.' })];
  for (const list of own) { assert.equal(list.length, 1); assert.doesNotMatch(list[0]!, /resettlement|just war/i); }
  assert.match(own[0]![0]!, /the description uses word 1 of "left_to_others"/);
  assert.match(own[1]![0]!, /a fact uses word 2/);
  assert.deepEqual(say({ desc: 'The unresettlementlike event' }), [], 'whole words only');
  assert.deepEqual(wordFaults([{ what: 'x', text: 'See [this](/event/resettlement/) {cite:resettlement}' }], f), [], 'an address and a marker are no words of the page');
});

test('a tension card has two readings, known labels and sources, and no reading marked as right', () => {
  const card = { question: 'q', agreed: 'a', open: 'o', readings: [{ label: LABELS[1], says: 's', sources: ['source/a'] }, { label: LABELS[2], says: 's', sources: ['source/a'] }] };
  const of = (c: unknown) => tensionFaults(c, new Set(LABELS), new Set(['source/a'])).join('\n');
  assert.equal(of(card), '');
  assert.match(of({ ...card, readings: card.readings.slice(1) }), /two readings or more/);
  assert.match(of({ ...card, readings: [card.readings[0], { ...card.readings[1], right: true }] }), /reading 2: "right" is no key/);
  assert.match(of({ ...card, readings: [card.readings[0], { label: 'x', says: '', sources: ['source/b'] }] }), /closed list[\s\S]*"says" must be a text[\s\S]*no record source\/b/);
  assert.match(of({ ...card, open: '' }), /"open" must be a text/);
  assert.match(of(null), /no JSON object/);
});

// ---- The kit ------------------------------------------------------------------------------------------------------

test('the kit gives the core, then the accounts in the order of the frame with their sources, and the notice', () => {
  const notes = new Notes();
  const m = matter();
  const v = frameView(ID, { ...m, views: [...m.views].reverse() }, notes)!;
  assert.deepEqual(v.accounts.list.map((a) => a.label), frame().labels, 'the frame gives the order, not the file');
  assert.deepEqual(v.accounts.list.map((a) => a.form), ['finding', 'consensus', 'official', 'official', 'community']);
  assert.deepEqual(v.accounts.list.map((a) => a.notes), [[2], [3], [4], [5], [6]]);
  assert.match(v.core.text.s, /#src-1/);
  assert.throws(() => frameView(ID, { ...m, views: m.views.slice(1) }, new Notes()), /4 labelled accounts and its frame lists 5/);
  assert.equal(frameView('event/test-battle', m, new Notes()), undefined);
  const q = quietNotice(load(), ID)!;
  assert.equal(q.tone, 'quiet');
  assert.equal(q.wayOut.href, '/place/test-town-alpha/');
  assert.match(q.order, /says nothing about their weight/);
  const n = new Notes();
  const card = tensionView('test-first-building', n);
  assert.deepEqual(card.readings.list.map((r) => r.notes), [[1], [2, 1]]);
  assert.throws(() => tensionView('nothing', n), /has no card/);
});

// ---- The second reader --------------------------------------------------------------------------------------------

test('a line names two readers and answers five questions; a changed text makes it stale', () => {
  const text = readFileSync(join(ENGINE, 'fixture', PAGE_REVIEWS), 'utf8');
  const { entries, problems } = parsePageReviews(text);
  assert.deepEqual(problems, []);
  const line = entries[0]!;
  const with_ = (more: object) => parsePageReviews(JSON.stringify({ v: 1, reviewed: [{ ...line, ...more }] }));
  assert.match(with_({ second: undefined }).problems.join(), /second/);
  assert.match(with_({ second: { reader: line.reader, date: line.date } }).problems.join(), /second/);
  assert.match(with_({ saw: 'x' }).problems.join(), /"saw" must be the SHA-256/);
  assert.match(with_({ answers: { ...line.answers, pictures: '' } }).problems.join(), /five questions/);
  assert.equal(with_({ saw: 'x' }).entries.length, 0, 'a broken line lets no page through');
  assert.match(parsePageReviews(JSON.stringify({ v: 1, reviewed: [line, line] })).problems.join(), /there twice/);

  const rec = framedRecords().get(ID)!;
  const why = (r: typeof rec, read = entries) => unreadPages(() => r, () => [], perspectives().frames, read).get(ID);
  assert.equal(why(rec), undefined);
  assert.equal(why(rec, []), 'unread');
  assert.equal(why({ ...rec, desc: 'Another description' }), 'changed');
  assert.notEqual(pageHash(pageText(rec, `${textOf(ID)}.`)), line.saw, 'the account is part of the text');
  assert.notEqual(pageHash(pageText(rec, textOf(ID), [{ id: ID, img: ['image/x'] }] as never)), line.saw, 'so are the pictures');
  const read = { entries, problems: [] };
  assert.match(lineProblems(read, new Set([ID]), new Map([[ID, 'changed']])).join(), /the line is stale/);
  assert.match(lineProblems(read, new Set(), new Map()).join(), /no frame of schema\/perspectives.json names it/);
  assert.deepEqual(lineProblems({ entries: [], problems: [] }, new Set([ID]), new Map([[ID, 'unread']])), [], 'an unread page is no fault until the launch');
});

test('the test museum passes, and both checks are in their lists', async () => {
  assert.deepEqual(await framesCheck.run(), []);
  assert.deepEqual(await secondReaderCheck.run(), []);
  assert.deepEqual(await secondReaderLaunchCheck.run(), []);
  assert.equal(waitingPages().size, 0);
  assert.deepEqual(readPageReviews().entries.map((e) => e.id), [ID]);
  for (const c of [framesCheck, secondReaderCheck]) assert.ok(CHECKS.sources.includes(c));
  assert.ok(CHECKS.launch.includes(secondReaderLaunchCheck));
});

test('a stop on a road keeps its name and its point when its page is not built', () => {
  const unread = new Map([['event/x', { label: 'X', geo: [1, 2] }]]) as never;
  const r = withoutUnread({ rel: [['about', 'event/x'], ['about', 'event/y']], stops: [{ id: 'event/x' }, { id: 'event/y' }] } as never, unread) as { rel: unknown; stops: unknown };
  assert.deepEqual(r, { rel: [['about', 'event/y']], stops: [{ t: 'X', geo: [1, 2] }, { id: 'event/y' }] });
});

test('a picture leaves with the pages that wait only when no public record or story shows it', () => {
  const all = (): Map<string, never> => new Map([ID, 'place/a', ...['own', 'shared', 'linked', 'of', 'told', 'free'].map((x) => `media/${x}`)].map((id) => [id, { id, label: id, src: [],
    ...(id === ID ? { img: ['media/own', 'media/shared', 'media/told'] } : id === 'place/a' ? { img: ['media/shared'] } : id === 'media/of' ? { rel: [['depicts', ID]] } : {}) } as never]));
  const links = () => [{ id: ID, img: ['media/linked'], by: [] }, { id: 'story/a', img: ['media/first', 'media/told'], by: [] }];
  const left = all();
  assert.deepEqual([...leaveOutUnread(left, links, []).keys()].sort(), [ID, 'media/linked', 'media/of', 'media/own']);
  assert.deepEqual([...left.keys()], ['place/a', 'media/shared', 'media/told', 'media/free']);
  assert.deepEqual(storyPictures([{ slug: 'a', parts: [{ picture: 'media/first' }, {}, { picture: 'media/told' }] }] as never), [links()[1]]);
});

test('no record stands in a chapter whose page is not built', () => {
  const of = (...ids: string[]) => { const all = new Map(ids.map((id) => [id, { id, cls: id.split('/')[0], kind: 'x', label: id, src: [], start: { y: 1800 } }])) as never as Parameters<typeof placeInTime>[0]; placeInTime(all, [], undefined); return all.get('event/a')!.chapter; };
  const chapter = load().byId.get('event/test-treaty')!.chapter!;
  assert.equal(of('event/a', chapter), chapter);
  assert.equal(of('event/a'), undefined);
});

// ---- A museum whose framed page nobody has read ---------------------------------------------------------------------

const tmp = mkdtempSync(join(tmpdir(), 'frames-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
for (const dir of ['site', 'tools', 'node_modules']) symlinkSync(join(ENGINE, dir), join(tmp, dir));
const museum = join(tmp, 'fixture');
cpSync(join(ENGINE, 'fixture'), museum, { recursive: true, filter: (from) => !from.startsWith(join(ENGINE, 'fixture', 'dist')) });
const run = (...args: string[]): { code: number; out: string } => {
  try { return { code: 0, out: execFileSync(process.execPath, [join(ENGINE, 'bin', 'museum.ts'), ...args], { env: { ...process.env, MUSEUM_ROOT: museum, MUSEUM_EDITION_DAY: '2026-12-26' }, encoding: 'utf8', stdio: 'pipe' }) }; }
  catch (e) { const x = e as { status: number; stdout: string; stderr: string }; return { code: x.status, out: x.stdout + x.stderr }; }
};

test('an unread framed page is in no file of the build, and the launch asks for it', () => {
  // Another record and another text point at the page: nothing may lead to an address without a page.
  const events = join(museum, 'data', 'event', 'test-00.jsonl');
  writeFileSync(events, readFileSync(events, 'utf8').replace('["follows","event/test-battle"]', '["follows","event/test-battle"],["follows","event/test-expulsion"]'));
  const story = join(museum, 'content', 'en', 'story', 'test-walk.md');
  const before = readFileSync(story, 'utf8');
  const link = '[the made-up removal](/event/test-expulsion/)';
  writeFileSync(story, before.replace('\n## The first town\n', `\nThe walk passes ${link}.\n\n## The first town\n`));
  assert.ok(readFileSync(story, 'utf8').includes(link));
  // It shows two pictures: one of its own, and one that the page of a town shows too.
  const media = join(museum, 'data', 'media');
  const shard = join(media, readdirSync(media).find((f) => f.endsWith('.jsonl') && readFileSync(join(media, f), 'utf8').includes('"media/test-1"'))!);
  const lines = readFileSync(shard, 'utf8').trim().split('\n');
  const own = JSON.parse(lines.find((l) => l.includes('"id":"media/test-1"'))!);
  writeFileSync(shard, `${[...lines, JSON.stringify({ ...own, id: 'media/test-zz-own', label: 'Zz Own', rel: [], file: { ...own.file, base: 'test/zz-own' } })].join('\n')}\n`);
  writeFileSync(events, readFileSync(events, 'utf8').replace('"x":{"frame":"test-expulsion"}', '"img":["media/test-zz-own","media/test-1"],"x":{"frame":"test-expulsion"}'));
  writeFileSync(join(museum, PAGE_REVIEWS), '{ "v": 1, "reviewed": [] }\n');

  const built = run('build');
  assert.equal(built.code, 0, built.out);
  const dist = join(museum, 'dist');
  const files = (readdirSync(dist, { recursive: true }) as string[]);
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter((f) => f.includes('test-expulsion')), [], 'no page and no stub');
  // Every file as bytes, so the sitemap, the search index, the open data and the texts are all in it. The redirects and the lock are read too.
  // The packed ones (.gz, such as the open data) are opened first.
  const bytes = (f: string): string => { const b = readFileSync(join(dist, f)); return (f.endsWith('.gz') ? gunzipSync(b) : b).toString('latin1'); };
  const all = files.filter((f) => statSync(join(dist, f)).isFile());
  assert.ok(all.some((f) => f.endsWith('.gz')));
  const naming = all.filter((f) => /test-expulsion|Test Expulsion|zz-own|Zz Own/i.test(bytes(f)));
  assert.deepEqual(naming, []);
  assert.ok(files.some((f) => /^sitemaps\//.test(f)));
  assert.match(readFileSync(join(dist, 'story', 'test-walk', 'index.html'), 'utf8'), /The walk passes the made-up removal\./);

  assert.ok(all.some((f) => f.endsWith('.html') && bytes(f).includes('test/1-400.avif')), 'the shared picture stays');

  // What is made and packed, what is uploaded, and the check of the index.
  const ask = (): { made: string[]; own?: string; shared?: string } => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
    const { openMedia } = await import(${JSON.stringify(join(ENGINE, 'tools/media/lib/unread.ts'))});
    const { readUploadRule } = await import(${JSON.stringify(join(ENGINE, 'tools/deploy/lib/uploadable.ts'))});
    const why = readUploadRule();
    console.log(JSON.stringify({ made: [...openMedia()].map((r) => r.id), own: why('test/zz-own-400.avif'), shared: why('test/1-400.avif') }));`],
  { env: { ...process.env, MUSEUM_ROOT: museum }, encoding: 'utf8' }));
  const waits = ask();
  assert.ok(waits.made.includes('media/test-1') && !waits.made.includes('media/test-zz-own'));
  assert.match(waits.own!, /only a page that waits for its second reader uses it/);
  assert.equal(waits.shared, undefined);
  assert.equal(run('check', 'licences').code, 0, 'the index need not hold it yet');

  // The graph reads data/ itself.
  assert.equal(run('graph:plan').code, 0);
  assert.equal((JSON.parse(readFileSync(join(museum, 'derived', 'graph-plan.json'), 'utf8')) as { nodes: number }).nodes, projectData().nodes.length - 1);

  const launch = run('check:launch', '--list');
  assert.match(launch.out, /event\/test-expulsion stands under a frame and is not in the museum: no second reader has read it/);
  const check = run('check');
  assert.match(check.out, /ok +second-reader .*0 of 1 framed pages are read; left out of the build: event\/test-expulsion/);

  // Its page is read: the picture is made, packed and uploaded.
  const line = JSON.parse(readFileSync(join(ENGINE, 'fixture', PAGE_REVIEWS), 'utf8')) as { reviewed: { saw: string }[] };
  line.reviewed[0]!.saw = /^saw: (\w+)$/m.exec(execFileSync(process.execPath, [join(ENGINE, 'tools/check/second-reader.ts'), ID], { env: { ...process.env, MUSEUM_ROOT: museum }, encoding: 'utf8' }))![1]!;
  writeFileSync(join(museum, PAGE_REVIEWS), JSON.stringify(line));
  const read = ask();
  assert.ok(read.made.includes('media/test-zz-own'));
  assert.equal(read.own, undefined);
  assert.match(run('check', 'licences').out, /the file test\/zz-own-400\.avif is not in the pack index/);
});
