// The check that keeps the eight designs apart: what it finds, what a ruling allows, and the eight copies against each other.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { copyFault, designFaults, distance, fingerprintFaults, readRegistry, rulingFaults, rulingFor, sharedValues, type DesignFile, type Ruling } from '../tools/check/fingerprint.ts';
import { MUSEUMS } from '../tools/lib/config.mjs';

const ENGINE = join(import.meta.dirname, '..');
const { designs, rulings, faults } = readRegistry();
/** A made-up design that shares nothing with a museum. */
const made = (): DesignFile => ({
  museum: 'testland', header: ['Alpha'], moves: ['Beta'], own: ['/gamma/<slug>/'], lists: '/delta/', graph: '/epsilon/', field: 'Zeta', words: { kept: 'Eta <holder>' },
  faces: { reading: 'Theta Serif', interface: 'Iota Sans', arabic: ['Kappa Arabic'] }, type: { base: 11, scale: 1.1, measure: 51, leading: 1.1, steps: { 1600: 12 } },
  radius: { control: 77, panel: 78, figure: 79 }, layout: { kind: 'lambda' }, motion: { mu: { ms: 777, easing: 'linear' } },
  themes: { light: { ground: '#00FF00', link: '#FF00FF', tokens: { ground2: '#00FFFF', focus_on_accent: '#010203' } }, dark: { ground: '#0000FF', link: '#FFFF00', tokens: { ground2: '#FF0000', focus_on_accent: '#040506' } } },
});
const against = (change: (d: DesignFile) => void, allowed: readonly Ruling[] = rulings) => { const d = made(); change(d); return fingerprintFaults('testland', d, designs, allowed).faults; };

test('fingerprint: the eight copies are whole, and the only values they share are the 32 that were ruled on', () => {
  assert.deepEqual(faults, []);
  const slugs = Object.keys(MUSEUMS).filter((s) => s !== 'testland');
  assert.equal(slugs.length, 8);
  assert.deepEqual(Object.keys(designs).sort(), slugs.sort());
  let shared = 0;
  const used = new Set<Ruling>();
  slugs.forEach((a, i) => {
    assert.deepEqual(fingerprintFaults(a, designs[a]!, designs, rulings).faults, [], a);
    for (const b of slugs.slice(i + 1)) for (const s of sharedValues(designs[a]!, designs[b]!)) { shared++; used.add(rulingFor(s, a, b, rulings)!); }
  });
  assert.equal(shared, 32);
  // A ruling that nothing needs would allow a value before anybody ruled on it.
  assert.equal(used.size, rulings.length);
});

test('fingerprint: a design with nothing in common passes', () => assert.deepEqual(against(() => {}), []));

test('fingerprint: a twin ground is found, and a link is held to a wider distance', () => {
  assert.match(against((d) => { d.themes.light.ground = '#EDF0F2'; }).join(), /^light ground: #EDF0F2 is too near to #EDF0F1 of turkey: the distance is 0\.\d, and it must be 4 or more$/);
  assert.match(against((d) => { d.themes.dark.link = '#62CBD1'; }).join(), /^dark link: #62CBD1 is too near to #62CBD1 of turkey/);
  // Light is not compared with dark.
  assert.deepEqual(against((d) => { d.themes.light.ground = designs.turkey!.themes.dark.ground; }), []);
  assert.ok(Math.abs(distance('#2A211A', '#1F1B16') - 4.6) < 0.05);
  assert.ok(Math.abs(distance('#000000', '#FFFFFF') - 100) < 0.1);
});

test('fingerprint: a twin second ground is found, in both themes and against second grounds only', () => {
  for (const theme of ['light', 'dark'] as const) {
    const twin = designs.yemen!.themes[theme].tokens!.ground2!;
    assert.deepEqual(against((d) => { d.themes[theme].tokens!.ground2 = twin; }), [`${theme} second ground: ${twin} is too near to ${twin} of yemen: the distance is 0.0, and it must be 4 or more`]);
    assert.deepEqual(against((d) => { d.themes[theme].tokens!.ground2 = designs.turkey!.themes[theme].ground; }).filter((x) => x.includes('turkey')), []);
  }
});

test('fingerprint: a shared header word fails without a ruling and passes with one', () => {
  const dig = (d: DesignFile) => { d.header = ['Alpha', 'dig ']; };
  assert.deepEqual(against(dig), ['header word: "dig " is also in the design of turkey, and no ruling allows it']);
  assert.deepEqual(against(dig, [...rulings, { kind: 'header word', value: 'Dig', why: 'a test' }]), []);
  assert.deepEqual(against((d) => { d.header = ['Things']; }), []);
  assert.equal(against((d) => { d.header = ['Things']; }, []).length, 5);
  // A ruling on a header word is none on a move word, and one for two museums is none for a third.
  assert.equal(against((d) => { d.moves = ['Down']; }, [{ kind: 'header word', value: 'Down', why: 'a test' }]).length, 1);
  assert.equal(against(dig, [{ kind: 'header word', value: 'Dig', museums: ['turkey', 'iraq'], why: 'a test' }]).length, 1);
});

test('fingerprint: the ruling on two near colours holds for those colours only', () => {
  const own = structuredClone(designs.iraq!);
  own.themes.light.link = '#1F1B16';
  assert.match(fingerprintFaults('iraq', own, designs, rulings).faults.join(), /^light link: #1F1B16 is too near to #1F1B16 of algeria/);
});

test('fingerprint: a shared typeface pairing, equal numbers, addresses and fields are found', () => {
  assert.deepEqual(against((d) => { d.faces = { reading: 'Spectral', interface: 'commissioner', arabic: ['Kappa Arabic'] }; }).map((x) => x.split(':')[0]), ['reading face', 'interface face']);
  assert.deepEqual(against((d) => { d.motion = { x: { ms: 360, easing: 'cubic-bezier(0.40, 0, 0.2, 1.0)' } }; }), ['movement: "360 ms cubic-bezier(0.4,0,0.2,1)" is also in the design of sudan, and no ruling allows it']);
  assert.equal(against((d) => { d.motion = { x: { ms: 240, easing: 'cubic-bezier(.42,0,.58,1)' } }; }).length, 1);
  assert.deepEqual(against((d) => { d.motion = { x: { ms: 360, easing: 'linear' } }; }), []);
  assert.match(against((d) => { d.radius = { control: 2, panel: 2, figure: 0 }; }).join(), /corners .*algeria/);
  assert.match(against((d) => { d.type = { ...d.type, base: 20, scale: 1.25, measure: 64, leading: 1.5 }; }).join(), /^type .*algeria/);
  assert.match(against((d) => { d.own = ['/level/x/']; }).join(), /^own address: "level" .*turkey/);
  for (const [k, v, who] of [['lists', '/ledger/', 'algeria'], ['graph', '/stair/', 'yemen'], ['field', 'Type a name', 'pakistan']] as const) assert.match(against((d) => { d[k] = v; }).join(), new RegExp(who));
});

test('fingerprint: what Egypt and Morocco had first is taken', () => {
  assert.equal(against((d) => { d.header = ['Today']; d.lists = '/year/'; d.faces.reading = 'Amiri'; }).filter((x) => x.includes('belongs to Egypt or Morocco')).length, 3);
});

test('fingerprint: a stale copy fails on a release of the engine, and the message names the command', () => {
  const [own, copy] = [{ a: 1, b: [2] }, { b: [2], a: 1 }];
  assert.equal(copyFault(own, copy, 'v1.2.3'), undefined);
  assert.match(copyFault(own, { a: 2 }, 'v1.2.3')!, /holds another version of this design.*museum\.ts design:copy/);
  assert.match(copyFault(own, undefined, 'v1.2.3')!, /has no copy of this design/);
  assert.equal(copyFault(own, { a: 2 }, 'main'), undefined);
});

test('fingerprint: a design with a hole and a ruling without a reason are refused', () => {
  assert.deepEqual(designFaults(made(), 'testland'), []);
  assert.deepEqual(designFaults({ ...made(), moves: [], themes: { light: made().themes.light } }, 'testland'), ['"moves" must be a list of words', '"themes.dark.ground" must be a six-digit colour', '"themes.dark.link" must be a six-digit colour', '"themes.dark.tokens.ground2" must be a six-digit colour', '"themes.dark.tokens.focus_on_accent" must be a six-digit colour']);
  const slugs = new Set(['iraq', 'algeria']);
  assert.match(rulingFaults({ rulings: [{ kind: 'header word', value: 'X' }] }, slugs).join(), /no reason/);
  assert.match(rulingFaults({ rulings: [{ kind: 'dark ground', value: '#000000', why: 'x' }] }, slugs).join(), /between named museums/);
  assert.match(rulingFaults([], slugs).join(), /must hold/);
});

test('fingerprint: the command and the check work in a museum, and the test museum is exempt', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'design-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (museum: string, words: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, [join(ENGINE, 'bin', 'museum.ts'), ...words], { env: { ...process.env, MUSEUM_ROOT: museum, MUSEUM_ENGINE_DEV: '', ...env }, encoding: 'utf8' });
  assert.match(run(join(ENGINE, 'fixture'), ['check', 'fingerprint']).stdout, /^ok .*skipped: the test museum/);
  const { country: _, ...rest } = JSON.parse(readFileSync(join(ENGINE, 'fixture', 'museum.json'), 'utf8'));
  writeFileSync(join(root, 'museum.json'), JSON.stringify({ ...rest, country: { slug: 'turkey', name: 'Turkey', wikidata: 'Q43', iso: 'TR' }, engine: { ref: 'v0.1.0', sha: '0'.repeat(40) } }));
  mkdirSync(join(root, 'site'));
  cpSync(join(ENGINE, 'fixture', 'schema'), join(root, 'schema'), { recursive: true });
  cpSync(join(ENGINE, 'registry', 'designs', 'turkey.json'), join(root, 'site', 'design.json'));
  const good = run(root, ['check', 'fingerprint']);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  writeFileSync(join(root, 'site', 'design.json'), JSON.stringify({ ...designs.turkey, field: 'Find a name' }));
  const bad = run(root, ['check', 'fingerprint']);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /"Find a name" is also in the design of iraq/);
  assert.match(bad.stdout, /holds another version of this design/);
  // Without a working copy of the engine nothing is written.
  const refused = run(root, ['design:copy']);
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /working copy of the engine/);
});
