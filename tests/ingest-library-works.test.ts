import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readEdition, fragment } from '../tools/ingest/lib/library-works.ts';
import { TestMuseum } from './lib/ingest-museum.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const syriac = '<TEI><teiHeader><titleStmt><title level="a" ref="http://syriaca.org/work/1">Test Work <foreign>ܛܟܣܐ</foreign></title><author ref="http://syriaca.org/person/2">Test Author</author></titleStmt></teiHeader><text xml:lang="syr"><body><div n="1">First <lb/>second</div></body></text></TEI>';
const tei = 'texts/syriac-corpus/data/tei/1.xml';
const ebl = { _id: 'K.1', genres: [{ category: ['CANONICAL', 'Trial'], uncertain: false }], collection: 'Babylon', atf: '1. test' };

test('the TEI reader keeps foreign text beside the title and identifies its author by number', () => {
  const result = readEdition(syriac, tei)!;
  assert.equal(result.label, 'Test Work');
  assert.equal(result.authorId, '2');
  assert.equal(result.ext['syriaca-work'], '1');
  assert.equal(result.foreign, 'ܛܟܣܐ');
  assert.equal(result.parts[0]?.t, 'First / second');
});
test('the supplied plain edition wins over the XML rendering', () => {
  const data = readEdition(syriac, 'texts/dharma/nusantara-philology/editions/DHARMA_Example.xml', 'first\nsecond');
  assert.equal(data?.slug, 'dharma-example');
  assert.equal(data?.parts[0]?.t, 'first\nsecond');
});
test('fragments must be certain, canonical and from a listed site', () => {
  assert.equal(fragment(ebl)?.slug, 'ebl-k-1');
  assert.equal(fragment({ ...ebl, genres: [] }), undefined);
  assert.equal(fragment({ ...ebl, genres: [{ ...ebl.genres[0]!, uncertain: true }] }), undefined);
  assert.equal(fragment({ ...ebl, collection: 'Huzirina' }), undefined);
  assert.equal(fragment({ ...ebl, atf: '%sux\nTest' })?.lang, 'sux');
});
test('a plan writes the work and its credited text to the plan folder', (t) => {
  const m = new TestMuseum(t);
  const sources = m.json<{ sources: object[] }>('schema/sources.json');
  sources.sources.push({ id: 'source/ebl-fragments', kind: 'dataset', label: 'Trial corpus', desc: 'Test fragments', lic: 'cc-by', url: 'https://example.org/', publisher: 'Testland' });
  m.write('schema/sources.json', sources);
  m.steps({ name: 'library', run: 'library', stage: 'library' });
  m.harvest('harvest_manifest-works.jsonl', m.file('texts/ebl/fragments.json', JSON.stringify([ebl, ebl]), {
    source: 'ebl', source_id: 'test-data', source_url: 'https://example.org/fragments', license: 'CC BY 4.0', license_class: 'cc-by', kind: 'file',
  }));
  const out = join(m.dir, 'out');
  const plan = m.ingest(['--plan', '--plan-out', out, '--blocked-report', m.out]);
  assert.equal(plan.code, 0, plan.text);
  const file = join(out, 'texts/work/ebl-k-1.akk.json');
  const content = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(content.work, 'work/ebl-k-1');
  assert.equal(content.parts[0].t, ebl.atf);
  assert.ok(content.credit && content.licence);
  assert.match(readFileSync(join(out, 'reports/library.md'), 'utf8'), /duplicate number/);
});
