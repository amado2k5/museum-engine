// The terms of the open data. The museum's own work on a record is CC0. A record that is made from a dataset
// which asks for credit keeps that duty, and a record from OpenStreetMap stays under the ODbL. So the terms of a
// data file follow from the data sources that its records name: nothing here is written by hand, and a new
// source changes the statement on the day its records arrive.
import { config } from '../../tools/lib/config.mjs';
import { withheldOf } from '../../tools/media/lib/withheld.ts';
import { ruleOf } from './rule.ts';
import type { R, Store } from './store.ts';
import { t } from './strings.ts';

/** The licence of the museum's own texts and of its own data, as museum.json states them. */
export const textLicence = (): string => config().text_licence ?? 'CC BY-SA 4.0';
export const dataLicence = (): string => config().data_licence ?? 'CC0 1.0';

/** Sources that give data (a dataset, the open data of a museum). A book or an article that a record cites is not one. */
const DATA_KINDS = new Set(['dataset', 'museum-collection']);

export type Terms = 'cc0' | 'by' | 'odbl';

/** The data sources of a record. */
export function dataSources(store: Store, r: R): R[] {
  const out: R[] = [];
  for (const s of r.src) {
    const x = store.byId.get(s.id);
    // The record that describes a source names itself; it is the museum's own text, not data of that source.
    if (x && x !== r && DATA_KINDS.has(x.kind) && !out.includes(x)) out.push(x);
  }
  return out;
}

/** The page of an exact licence. A name that is not here is shown without a link. */
const EXACT_URL: Record<string, string> = {
  'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
  'CC BY 3.0 IGO': 'https://creativecommons.org/licenses/by/3.0/igo/',
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'ODbL 1.0': 'https://opendatacommons.org/licenses/odbl/1-0/',
};

/** The licence of a source with the page of that licence, for a link. */
export function licenceOf(store: Store, source: R): { label: string; url?: string } | undefined {
  const exact = (source.x as { terms?: string } | undefined)?.terms;
  if (exact) return { label: exact, url: EXACT_URL[exact] };
  const cls = source.lic ? store.schema.licences[source.lic] : undefined;
  return cls ? { label: cls.label, url: cls.url } : undefined;
}

/** The licence of a source in words: the exact one where the museum has read it (`x.terms`), else the class. */
export function licenceName(store: Store, source: R): string {
  const exact = (source.x as { terms?: string } | undefined)?.terms;
  return exact ?? (source.lic ? store.schema.licences[source.lic]?.label : undefined) ?? '';
}

/** The terms that a record carries: share-alike (ODbL) before credit (CC BY and the like) before none (CC0). */
export function termsOf(store: Store, r: R): Terms {
  const sources = dataSources(store, r);
  const lics = sources.map((s) => (s.lic ? store.schema.licences[s.lic] : undefined));
  if (sources.some((s) => s.lic === 'odbl')) return 'odbl';
  // The data files have a rule for one share-alike licence, the ODbL. Another one must not pass as credit only.
  const other = sources.find((s) => s.lic && s.lic !== 'odbl' && store.schema.licences[s.lic]?.share_alike);
  if (other) throw new Error(`${r.id}: the data source ${other.id} is under a share-alike licence (${other.lic}) that the data files have no rule for`);
  if (lics.some((l) => l?.attribution)) return 'by';
  return 'cc0';
}

export type DataFile = {
  cls: string;
  /** The name of the file under /data/. */
  name: string;
  terms: Terms;
  /** The licence in words: "CC0 1.0", "ODbL 1.0", or the licences of the sources to credit ("CC BY 3.0 and CC BY 4.0"). */
  licence: string;
  ids: Set<string>;
  /** The data sources that ask for credit, with the number of records of this file that name each. */
  credit: { source: R; records: number }[];
};

const filesOf = new WeakMap<Store, DataFile[]>();
const lineOf = new WeakMap<Store, string>();

/**
 * The data files of the museum: for each class one file, and a second one for its records under the ODbL. A file
 * with a record that asks for credit has the licences of those sources; the credit list names each source.
 */
export function dataFiles(store: Store): DataFile[] {
  const known = filesOf.get(store);
  if (known) return known;
  const files: DataFile[] = [];
  filesOf.set(store, files);
  // A picture that no page shows is no line of the open data: the line would give its id, the name of its files and its address.
  const withheld = withheldOf(store.byId.values(), ruleOf(store));
  for (const cls of [...store.byClass.keys()].sort()) {
    // A story is a text file of content/, and not a line of data/: the data files do not hold it.
    if (cls === 'story') continue;
    const main: DataFile = { cls, name: `${cls}.jsonl.gz`, terms: 'cc0', licence: 'CC0 1.0', ids: new Set(), credit: [] };
    const odbl: DataFile = { cls, name: `${cls}-odbl.jsonl.gz`, terms: 'odbl', licence: 'ODbL 1.0', ids: new Set(), credit: [] };
    const count = new Map<DataFile, Map<R, number>>([[main, new Map()], [odbl, new Map()]]);
    for (const r of store.byClass.get(cls)!) {
      if (withheld.has(r.id)) continue;
      const terms = termsOf(store, r);
      const f = terms === 'odbl' ? odbl : main;
      f.ids.add(r.id);
      if (terms === 'by') main.terms = 'by';
      for (const s of dataSources(store, r)) {
        const l = s.lic ? store.schema.licences[s.lic] : undefined;
        if (l?.attribution) count.get(f)!.set(s, (count.get(f)!.get(s) ?? 0) + 1);
      }
    }
    for (const f of [main, odbl]) {
      f.credit = [...count.get(f)!].map(([source, records]) => ({ source, records })).sort((a, b) => b.records - a.records || (a.source.id < b.source.id ? -1 : 1));
      if (f.terms === 'by') f.licence = [...new Set(f.credit.map((c) => licenceName(store, c.source)))].sort().join(' and ');
      if (f.ids.size) files.push(f);
    }
  }
  return files;
}

/** One sentence that is true today: which terms the data files have. */
export function dataTermsLine(store: Store): string {
  const known = lineOf.get(store);
  if (known) return known;
  const line = termsLine(store);
  lineOf.set(store, line);
  return line;
}

function termsLine(store: Store): string {
  const files = dataFiles(store);
  const has = (terms: Terms) => files.some((f) => f.terms === terms);
  if (!has('by') && !has('odbl')) return t('data.terms.cc0');
  return t(has('by') && has('odbl') ? 'data.terms.by-odbl' : has('by') ? 'data.terms.by' : 'data.terms.odbl');
}
