import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readXml, elements, xmlText } from '../tools/ingest/lib/xml-lite.ts';

test('a MARC record preserves the field, subfield, attributes and text', () => {
  const record = readXml('<?xml version="1.0"?><record><datafield tag="245"><subfield code="a">Book &amp; map</subfield></datafield></record>');
  assert.equal(elements(record, 'datafield')[0]?.attrs.tag, '245');
  assert.equal(xmlText(elements(record, 'subfield')[0]!), 'Book & map');
});
test('a TEI header preserves mixed text, CDATA and page breaks', () => {
  const tei = readXml('<TEI><teiHeader><title>One <hi>old</hi> title</title></teiHeader><text><pb n="5"/><![CDATA[A&B]]></text></TEI>');
  assert.equal(xmlText(elements(tei, 'title')[0]!), 'One old title');
  assert.equal(elements(tei, 'pb')[0]?.attrs.n, '5');
  assert.equal(xmlText(elements(tei, 'text')[0]!), 'A&B');
});
test('declarations, outside entities and broken nesting are rejected', () => {
  for (const text of ['<!DOCTYPE root SYSTEM "file:///example"><root/>', '<root>&outside;</root>', '<root><child></root>', '<root/> <root/>']) {
    assert.throws(() => readXml(text));
  }
});
