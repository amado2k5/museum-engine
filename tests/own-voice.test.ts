// The check `own-voice`: no word that carries a judgment in the museum's own strings, titles, class names and printed kinds.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { nameFaults, ownVoice, ownVoiceCheck, voiceFaults, type OwnVoice } from '../tools/check/own-voice.ts';
import { ENGINE } from '../tools/lib/paths.ts';
import { mergeSchema, schema } from '../tools/lib/schema.ts';

const list = schema<OwnVoice & { rule: string }>('own-voice');
const of = (text: string, names: OwnVoice['names'] = []) => voiceFaults([{ file: 'f', what: 'w', text }], { ...list, names }).length;

test('the list is the one of the editorial method, and it holds the sentence that it enforces', () => {
  const method = readFileSync(join(ENGINE, 'docs', 'engineering', '08-editorial-method.md'), 'utf8').replace(/\*\*/g, '').replace(/\s+/g, ' ');
  assert.ok(method.includes(list.rule), 'the sentence stands in section 5');
  assert.deepEqual(list.rule.replace(/^.*?: |\.$/g, '').split(', '), list.words);
});

test('a listed word is found as a whole word, in any letter case and in the plural', () => {
  for (const w of list.words) for (const text of [w, w.toUpperCase(), `The ${w[0]!.toUpperCase()}${w.slice(1)} of 711`, `${w}s`, `post-${w}, and after`]) assert.equal(of(text), 1, text);
  for (const text of ['Sindh in 711 and 712', 'regimen', 'coupon', 'the couple', 'revolutionary', 'occupational', 'A change of government']) assert.equal(of(text), 0, text);
});

test('a settled name with a reason may stand, and the word beside it may not', () => {
  const names = [{ name: 'Archive of the Revolution', why: 'The name that the holder gives its collection.' }];
  assert.deepEqual(nameFaults({ ...list, names }), []);
  assert.equal(of('Pictures of the Archive of the Revolution', names), 0);
  assert.equal(of('The revolution in the Archive of the Revolution', names), 1);
  const faults = (name: string, why = 'x') => nameFaults({ ...list, names: [{ name, why }] }).join();
  assert.match(faults('Archive of the Revolution', ' '), /no reason/);
  for (const word of ['Revolution', 'the revolution']) assert.match(faults(word), /no settled name/);
  assert.match(faults('National Archive'), /needs no exception/);
  // A museum adds names in its own file and cannot shorten the list or change the rule.
  assert.deepEqual(mergeSchema<OwnVoice>('own-voice', list, { names }).words, list.words);
  assert.throws(() => mergeSchema('own-voice', list, { rule: 'Anything goes.' }), /changes the base key/);
});

test('the check reads the strings, the chapters, the classes and the printed kinds, and Testland passes', async () => {
  const said = [...ownVoice()];
  for (const file of ['site/strings/en.json', 'schema/periods.json', 'schema/classes.json', 'schema/kinds.json']) assert.ok(said.some((s) => s.file === file), file);
  // The four kinds of the engine that a museum must name in its own words: Testland does.
  const kinds = JSON.parse(readFileSync(join(ENGINE, 'schema', 'kinds.json'), 'utf8')).kinds as Record<string, Record<string, string[]>>;
  const needs = Object.entries(kinds).flatMap(([cls, rows]) => Object.entries(rows).filter(([, words]) => words.some((w) => of(w))).map(([kind]) => `${cls}/${kind}`));
  assert.deepEqual(needs, ['event/conquest', 'event/massacre', 'event/occupation', 'event/revolution']);
  assert.ok(said.some((s) => s.what === 'the string "kind.event.conquest"' && s.text === 'change of rule'));
  assert.deepEqual(await ownVoiceCheck.run(), []);
});
