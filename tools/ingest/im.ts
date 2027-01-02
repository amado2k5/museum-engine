// The importer of islam.museum: the records of the elder museum of the family that belong to this country, copied as they are, each with a link back.
// It runs after `places`. Its contract is contracts/im.md. The rules stand in lib/im-build.ts, the dates in lib/im-dates.ts, and lib/im-read.ts reads
// the commit; this file asks what the step needs, stops where something is missing, and hands the records over.
//
//   export IM_REPO=<a clone of islam.museum>       it is read, never changed
//   museum ingest im --on <day>                    or with --plan --plan-out <folder>
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { country } from '../lib/config.mjs';
import { voiceFaults, type OwnVoice } from '../check/own-voice.ts';
import { ROOT } from '../lib/paths.ts';
import { schema } from '../lib/schema.ts';
import { dateFromWikidata } from './lib/chronology.ts';
import { COMPACT_V, partLines } from './lib/compact.ts';
import { Gate, type ImportRun } from './lib/gate.ts';
import { buildIm } from './lib/im-build.ts';
import { HOME, IM, openCommit, readImSettings } from './lib/im-read.ts';
import { livingFile } from './lib/living.ts';
import { nameLanguages, PLACES } from './lib/names-in.ts';
import { stateFile } from './lib/states.ts';
import { valueReader, valuesFile } from './lib/values.ts';
import { best, quals, val, wdEntities, type WdTime } from './lib/wd.ts';
import { freshCompact, outlineOf } from './places.ts';
import type { Importer } from './run.ts';
import { WIKIDATA, readSettings as readWikidataSettings } from './wikidata.ts';

const V = 2;
/** The part files of Wikidata that can be read today, each with its hash. */
const partsOf = (run: ImportRun): [string, string][] => [...partLines(run.harvest)].flatMap(([p, l]) => (run.harvest.find(p)?.state === 'finished' ? [[p, l.sha256] as [string, string]] : []));

export const importer: Importer = {
  v: V,
  inputs({ run, fileText }) {
    const geo = join(ROOT, 'schema', 'geo');
    return [fileText(IM), fileText(WIKIDATA), fileText(PLACES), fileText('museum.json'), String(COMPACT_V), ...(existsSync(geo) ? readdirSync(geo).filter((f) => /^units-.*\.json$/.test(f)).sort().map((f) => fileText(`schema/geo/${f}`)) : []),
      ...partsOf(run).map((p) => p.join(' '))];
  },
  run(run, step) {
    const file = join(ROOT, IM);
    const settings = readImSettings(existsSync(file) ? readFileSync(file, 'utf8') : '');
    const languages = nameLanguages();
    const outline = outlineOf();
    if (!outline) throw new Error('the museum has no outline: schema/geo/units-<level>.json (contracts/maps.md, section 6). Without it a third to a half of the records of islam.museum are not found');
    if (!run.record(HOME)) throw new Error(`schema/sources.json has no ${HOME}: every copied record names it as its source`);
    const parts = partsOf(run);
    if (!parts.length) throw new Error('no part file of Wikidata can be read in the harvest: the country of a place is read there');
    freshCompact(parts, languages);
    const commit = openCommit(settings.commit);
    const records = [...commit.records()];

    // What the harvest says of the items that islam.museum names: the country of today, and the years of a life.
    const numbers = new Set(records.flatMap((r) => { const q = (r.external_ids as { wikidata?: unknown } | undefined)?.wikidata; return typeof q === 'string' ? [q] : []; }));
    const land = country().wikidata as string, open = new Set(parts.map(([p]) => p));
    const here = new Set<string>(), years = new Map<string, { born: number[]; died: number[] }>();
    for (const e of wdEntities()) {
      if (!numbers.has(e.q) || !e.f || !open.has(e.f)) continue;
      if (best(e, 'P17').some((s) => val(s) === land && quals(s).P582 === undefined)) here.add(e.q);
      const of = (p: string): number[] => [...new Set(best(e, p).flatMap((s) => { const d = dateFromWikidata(val<WdTime>(s)); return d && /^(?:day|month|year)$/.test(d.p ?? 'year') ? [d.y] : []; }))];
      years.set(e.q, { born: of('P569'), died: of('P570') });
    }

    const gate = new Gate(run, { by: 'ingest/im', v: V, step: step.name, shard: 'im', whole: true });
    const { registry } = gate;
    const voice = schema<OwnVoice>('own-voice');
    const states = stateFile(), values = valuesFile(), reader = valueReader(values);
    const known = (word: string): boolean => values.occupation.known.includes(word) || Object.hasOwn(values.occupation.out, word) || Object.hasOwn(values.occupation.as, word);
    const wiki = join(ROOT, WIKIDATA);
    const contested = existsSync(wiki) ? readWikidataSettings(readFileSync(wiki, 'utf8')).contested : [];
    const built = buildIm({
      contested: new Set(contested.map(([q]) => q)),
      country: country().name as string, settings, languages, records, some: (ids) => commit.some(ids), outline, born_from: livingFile().born_from,
      ofCountry: (q) => here.has(q), years: (q) => years.get(q),
      states: new Set([...states.line, ...states.dynasties, ...states.eras, ...states.others].flatMap((r) => r[1] || [])),
      // The records of the other steps; those of this step in an earlier run are not among them.
      museum: (q) => registry.lookup([`wikidata:${q}`]),
      taken: (id) => registry.isAlias(id) || (registry.has(id) && run.record(id) !== undefined),
      kinds: schema('kinds').kinds as Record<string, Record<string, unknown>>, predicates: new Set(Object.keys(schema('predicates').predicates as object)),
      flags: schema('flags').flags as Record<string, { classes: string[] }>,
      // "tribal-leader" there is "tribal leader" here.
      canNameInTie: (text) => !voiceFaults([{ file: IM, what: 'tie', text }], voice).length,
      occupation: (role, id) => reader.read('occupation', known(role) ? role : role.replace(/-/g, ' '), id),
    });
    reader.done();

    for (const h of built.held) run.caught(step.name, h.item, h.caught);
    const [given, flags] = [new Map<string, number>(), new Map<string, number>()], added: string[] = [];
    const count = (of: Map<string, number>, key: string): void => { of.set(key, (of.get(key) ?? 0) + 1); };
    for (const r of built.records) {
      if (r.caught.length) run.caught(step.name, r.item, r.caught);
      // A record that a private list holds back is not in these numbers either.
      if (gate.add(r.rec, { ...(r.im ? { im: r.im } : {}), lines: [] })) { added.push(r.rec.id); count(given, r.rec.id.slice(0, r.rec.id.indexOf('/'))); }
    }
    const result = gate.finish();
    for (const id of added) for (const f of run.record(id)?.flags ?? []) count(flags, f);
    const rows = new Map(built.report);
    rows.set('The records that were handed over, by class', [...given].sort().map(([cls, n]) => `${cls}: ${n}`));
    rows.set('The flags that they carry', [...flags].sort().map(([f, n]) => `${f}: ${n}`));
    rows.set('The private lists', [`${run.privateCount} record(s) are held back, in all steps so far and all lists together`]);
    run.report('im.md', 'islam.museum: what was copied, and what a person must look at', `Written by the importer of islam.museum (contracts/im.md, section 9). A name in it is as islam.museum writes it.`, rows);
    run.report('im-suggestions.md', 'What this museum would tell islam.museum', 'A copied record is never corrected here: a mistake is corrected at islam.museum and copied again. Nobody has judged these rows yet; the source beside each shows what differs.', new Map([['Found by the importer im', built.suggestions]]), ['Found by the importer im', 'Found by the importer wikidata']);
    return [result];
  },
};
