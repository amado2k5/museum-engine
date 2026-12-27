// The adapters of the holders' files (contracts/objects.md, sections 2 and 10). Each is a pure function from a parsed file to one common
// shape, `HolderObject`. An adapter only reads fields: it decides nothing, writes no word of its own into a fact, and never a value of a
// field that the file does not have. An empty value (no key, null, "", blanks, [] or {}) is missing.

export type PlaceSays = 'found' | 'made' | 'minted' | 'origin' | 'used' | 'collected' | 'depicted';
/** A place as the holder says it. `text` runs from the widest to the most exact ("Syria, Palmyra"). `doubt`: the holder's words of doubt for the whole entry. `culture`: the words stand in a field of culture. */
export type PlaceSaid = { text: string; says: PlaceSays; doubt?: string; wikidata?: string; culture?: true };
export type Fact = { k: string; v: string };
export type HolderObject = {
  source: string; number: string; accession?: string; titles: { t: string; lang: string }[];
  kind: { name?: string; title?: string; classification?: string };
  places: PlaceSaid[];
  cultures: string[]; dates: { text?: string; begin?: unknown; end?: unknown; hundreds?: boolean };
  facts: Fact[]; ext: Record<string, string>; page: string; highlight?: boolean;
  flagWords: { name?: string; title?: string; medium?: string; desc?: string }[];
  record: string; pictures: { path: string; suffix?: string; photographer?: string }[];
  /** What the file of the holder or the harvest says of a flag. */
  marks?: { human_remains?: boolean; sensitive?: string; image_withheld?: string };
  /** The unit of the Smithsonian: it names the holder. */
  unit?: string;
};
/** Where a file stands in the harvest, and the lines of its pictures. */
export type Where = { record: string; pictures?: HolderObject['pictures']; page?: string };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {});
/** A value that may be a list or one object (Linked Art) as a list. */
export const list = (v: unknown): unknown[] => (v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v]);

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** A value as words on one line, without HTML; '' when it is missing. */
export function words(v: unknown): string {
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v !== 'string') return '';
  return v.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n: string) => NAMED[n]!).replace(/\s+/g, ' ').trim();
}
const facts = (...rows: [string, unknown][]): Fact[] => rows.flatMap(([k, v]) => { const w = words(v); return w ? [{ k, v: w }] : []; });
const some = (...parts: unknown[]): string[] => parts.map(words).filter(Boolean);
const titled = (t: unknown, lang = 'en'): HolderObject['titles'] => some(t).map((w) => ({ t: w, lang }));
const flagged = (title: unknown, name: unknown, medium: unknown, ...desc: unknown[]): HolderObject['flagWords'] => {
  const d = some(...desc).join(' ');
  const row = { ...(words(title) ? { title: words(title) } : {}), ...(words(name) ? { name: words(name) } : {}), ...(words(medium) ? { medium: words(medium) } : {}), ...(d ? { desc: d } : {}) };
  return Object.keys(row).length ? [row] : [];
};
const wikidataOf = (v: unknown): string | undefined => /\/(Q[1-9]\d*)\/?$/.exec(words(v))?.[1];
function marksOf(...at: Obj[]): HolderObject['marks'] {
  const out: NonNullable<HolderObject['marks']> = {};
  for (const o of at) {
    if (o.human_remains === true) out.human_remains = true;
    if (words(o.sensitive)) out.sensitive = words(o.sensitive);
    if (words(o.image_withheld)) out.image_withheld = words(o.image_withheld);
  }
  return Object.keys(out).length ? out : undefined;
}
const DOUBTED = /\b(?:probably|possibly|perhaps|said to be|uncertain|reportedly)\b|\?/i;

/** What the Met's `geographyType` says of its place fields. "Current location" is no origin, like a place that is only shown. Words of another kind give no statement of a find or of a making. */
const MET_SAYS: Record<string, PlaceSays> = { '': 'origin', 'country of origin': 'origin', from: 'origin', 'attributed to': 'origin', 'made in': 'made', 'probably made in': 'made', 'found/excavated': 'found', 'excavated in': 'found', found: 'found', used: 'used', 'current location': 'depicted' };

export function readMet(file: unknown, at: Where): HolderObject {
  const f = obj(file);
  const geography = words(f.geographyType);
  const place = some(f.country, f.region, f.subregion, f.state, f.city, f.locale, f.locus, f.excavation, f.river).join(', ');
  return {
    source: 'met', number: words(f.objectID), accession: words(f.accessionNumber) || undefined, titles: titled(f.title),
    kind: { name: words(f.objectName) || undefined, title: words(f.title) || undefined, classification: words(f.classification) || undefined },
    // A type of another kind ("Designed in") names no find and no making: the words stay a place of origin.
    places: place ? [{ text: place, says: MET_SAYS[geography.toLowerCase()] ?? 'origin', ...(DOUBTED.test(geography) ? { doubt: geography } : {}) }] : [],
    cultures: some(f.culture, f.period, f.dynasty, f.reign),
    dates: { text: words(f.objectDate) || undefined, begin: f.objectBeginDate, end: f.objectEndDate },
    facts: facts(['accession number', f.accessionNumber], ['object name', f.objectName], ['classification', f.classification], ['culture', f.culture], ['period', f.period], ['medium', f.medium], ['dimensions', f.dimensions], ['date in the words of the holder', f.objectDate], ['credit line', f.creditLine]),
    ext: { met: words(f.objectID), ...(wikidataOf(f.objectWikidata_URL) ? { wikidata: wikidataOf(f.objectWikidata_URL)! } : {}) },
    page: words(f.objectURL) || at.page || '', highlight: f.isHighlight === true,
    flagWords: flagged(f.title, f.objectName, f.medium), record: at.record, pictures: at.pictures ?? [],
  };
}

export function readCleveland(file: unknown, at: Where): HolderObject {
  const f = obj(file);
  const cultures = some(...list(f.culture));
  const spot = words(f.find_spot);
  const provenance = list(f.provenance).map((p) => some(obj(p).description, obj(p).date).join(', ')).filter(Boolean);
  const wikidata = list(obj(f.external_resources).wikidata).map(wikidataOf).find(Boolean);
  return {
    source: 'cleveland', number: words(f.id), accession: words(f.accession_number) || undefined, titles: titled(f.title),
    kind: { title: words(f.title) || undefined, classification: words(f.type) || undefined },
    places: [...cultures.map((text): PlaceSaid => ({ text, says: 'origin', culture: true })), ...(spot ? [{ text: spot, says: 'found' as const }] : [])],
    cultures, dates: { text: words(f.creation_date) || undefined, begin: f.creation_date_earliest, end: f.creation_date_latest, hundreds: true },
    facts: [
      ...facts(['accession number', f.accession_number], ['classification', f.type], ['medium', f.technique], ['dimensions', f.measurements]),
      ...list(f.inscriptions).flatMap((i) => facts(['inscription', typeof i === 'string' ? i : obj(i).inscription])),
      ...facts(['date in the words of the holder', f.creation_date], ['credit line', f.creditline]),
      ...provenance.map((v) => ({ k: 'provenance', v })),
    ],
    ext: { cleveland: words(f.id), ...(wikidata ? { wikidata } : {}) },
    page: words(f.url) || at.page || '', flagWords: flagged(f.title, f.type, f.technique, f.description), record: at.record, pictures: at.pictures ?? [],
  };
}

// ── Rijksmuseum: Linked Art. Types are numbers of the Getty thesaurus. ────────────────────────────────────
const endsIn = (id: unknown, n: string): boolean => words(id).endsWith(n);
const isOf = (x: unknown, n: string): boolean => list(obj(x).classified_as).some((c) => endsIn(obj(c).id, n));
const speaks = (x: unknown, n: string): boolean => list(obj(x).language).some((l) => endsIn(obj(l).id, n));
const NL = '300388256', EN = '300388277';
/** The English word of a `notation`, else the Dutch one, else the first. */
function notation(x: unknown): string {
  const all = list(obj(x).notation).map((n) => (typeof n === 'string' ? { '@value': n } : obj(n)));
  const pick = all.find((n) => n['@language'] === 'en') ?? all.find((n) => n['@language'] === 'nl') ?? all[0];
  return words(pick?.['@value']);
}
/** The content of the statements of a class: the English ones, else all. */
function statements(r: Obj, cls: string): string[] {
  const of = list(r.referred_to_by).filter((x) => isOf(x, cls));
  const en = of.filter((x) => speaks(x, EN));
  return some(...(en.length ? en : of).flatMap((x) => list(obj(x).content)));
}
const yearOf = (v: unknown): number | undefined => { const m = /^(-?\d{1,6})-/.exec(words(v)); return m ? Number(m[1]) || undefined : undefined; };

export function readRijksmuseum(file: unknown, at: Where): HolderObject {
  const harvest = obj(obj(file)._harvest);
  const r = obj(obj(file).record);
  const identified = list(r.identified_by);
  const names = identified.filter((x) => obj(x).type === 'Name' && words(obj(x).content));
  const primary = names.filter((x) => isOf(x, '300404670'));
  const chosen = primary.length ? primary : names;
  const title = (lang: string, code: string) => chosen.filter((x) => speaks(x, code)).slice(0, 1).map((x) => ({ t: words(obj(x).content), lang }));
  const titles = [...title('en', EN), ...title('nl', NL)];
  if (!titles.length && chosen.length) titles.push({ t: words(obj(chosen[0]).content), lang: 'nl' });
  const accession = words(obj(identified.find((x) => obj(x).type === 'Identifier' && isOf(x, '300312355'))).content);
  const kind = list(r.classified_as).map(notation).filter(Boolean).join('; ');
  const made = obj(r.produced_by);
  const parts = [made, ...list(made.part).map(obj)];
  const unique = (of: string[]) => [...new Set(of.filter(Boolean))].join('; ');
  const material = unique(list(r.made_of).map(notation));
  const technique = unique(parts.flatMap((p) => list(p.technique).map(notation)));
  const coin = /(?:^|; )(?:coin|munt)(?:$|;)/i.test(kind);
  const places: PlaceSaid[] = parts.flatMap((p) => list(p.took_place_at)).flatMap((x) => {
    const wikidata = wikidataOf(list(obj(x).equivalent).map((e) => words(obj(e).id)).find((u) => u.includes('wikidata.org/entity/')));
    const text = notation(x) || words(list(obj(x).identified_by).map((n) => obj(n).content)[0]);
    return text || wikidata ? [{ text: text || wikidata!, says: coin ? 'minted' as const : 'made' as const, ...(wikidata ? { wikidata } : {}) }] : [];
  }).filter((p, i, all) => all.findIndex((q) => q.text === p.text && q.wikidata === p.wikidata) === i);
  const time = obj(made.timespan);
  const spoken = list(time.identified_by).filter((n) => words(obj(n).content));
  const date = words(obj(spoken.find((n) => speaks(n, EN)) ?? spoken[0]).content);
  const dimensions = statements(r, '300435430').map((d) => d.replace(/ x (?=\p{L})/gu, '; ')).join('; ');
  const description = statements(r, '300435452').join(' ');
  const handle = list(r.equivalent).map((e) => words(obj(e).id)).find((u) => u.includes('hdl.handle.net'));
  const id = /(\d+)\/?$/.exec(words(r.id))?.[1] ?? '';
  return {
    source: 'rijksmuseum', number: accession, accession: accession || undefined, titles,
    kind: { name: kind || undefined, title: titles[0]?.t }, places, cultures: [],
    dates: { text: date || undefined, begin: yearOf(time.begin_of_the_begin), end: yearOf(time.end_of_the_end) },
    facts: facts(['accession number', accession], ['object name', kind], ['medium', material], ['technique', technique], ['dimensions', dimensions], ['date in the words of the holder', date], ['credit line', statements(r, '300026687')[0]]),
    ext: id ? { rijksmuseum: id } : {}, page: handle ?? words(r.id) ?? at.page ?? '',
    flagWords: flagged(titles.map((t) => t.t).join(' · '), kind, material, description), record: at.record, pictures: at.pictures ?? [],
    ...(marksOf(harvest) ? { marks: marksOf(harvest)! } : {}),
  };
}

// ── Berlin: a coin in a file of its own. Facts only: no description is copied (CC BY-SA). ─────────────────
export function readBerlin(file: unknown, at: Where): HolderObject {
  const f = obj(file);
  const mint = obj(list(f.mint)[0]);
  const item = obj(f.item);
  const material = obj(f.material).material_name_en;
  const number = words(f.ikmk_mds_id);
  const dimensions = ([['diameter', f.diameter], ['weight', f.weight], ['die axis', f.die_axis]] as const)
    .flatMap(([k, v]) => (words(v) && words(v) !== '0' ? [`${k} ${words(v)}`] : [])).join('; ');
  // From the widest to the most exact.
  const place = some(mint.country_name_en ?? mint.country_name_de, mint.region_name ?? mint.region_name_en ?? mint.region_name_de,
    mint.mint_name_en ?? mint.mint_name ?? mint.mint_name_de);
  const year = (v: unknown) => (Number(words(v)) ? words(v) : undefined);
  return {
    source: 'berlin-muenzkabinett', number, titles: titled(f.title, 'de'),
    kind: { name: words(item.item_en) || undefined, title: words(f.title) || undefined },
    places: place.length ? [{ text: place.join(', '), says: 'minted' }] : [], cultures: [],
    dates: { text: words(f.date_verbal) || undefined, begin: year(f.year_start), end: year(f.year_end) },
    facts: facts(['object name', item.item_en], ['medium', material], ['dimensions', dimensions], ['date in the words of the holder', f.date_verbal],
      ['acquisition', some(f.accession, obj(f.access_type).access_type_name).join(', ')]),
    ext: { berlin: number }, page: words(f.permalink) || at.page || '',
    flagWords: flagged(f.title, item.item_en, material), record: at.record,
    // The front is "vs" and the back "rs": each side has its photographer.
    pictures: (at.pictures ?? []).map((p) => { const who = words(obj(p.suffix === 'vs' ? f.avers : p.suffix === 'rs' ? f.revers : undefined).photographer); return who ? { ...p, photographer: who } : p; }),
  };
}
/** The mint of a coin of Berlin, for the cap (section 11). */
export function berlinMint(file: unknown): string {
  const mint = obj(list(obj(file).mint)[0]);
  return words(mint.mint_nomisma_id) || words(mint.ikmk_mint_id) || 'no mint';
}

const PRINCETON_SAYS: Record<string, PlaceSays> = { 'place made': 'made', 'place excavated': 'found', 'place collected': 'collected', 'place depicted': 'depicted' };
export function readPrinceton(file: unknown, at: Where): HolderObject {
  const harvest = obj(obj(file)._harvest);
  const r = obj(obj(file).record);
  const cultures = some(...list(r.cultures).map((c) => obj(c).culture));
  const periods = some(...list(r.periods).map((p) => (typeof p === 'string' ? p : obj(p).period)));
  const provenance = list(r.texts).map(obj).filter((t) => words(t.textpurpose).toLowerCase() === 'provenance').map((t) => words(t.textentryhtml)).filter(Boolean);
  const year = (v: unknown) => (Number(v) ? v : undefined);
  const number = words(r.objectid);
  return {
    source: 'princeton', number, accession: words(r.objectnumber) || undefined, titles: titled(r.displaytitle),
    kind: { title: words(r.displaytitle) || undefined, classification: words(r.classification) || undefined },
    places: list(r.geography).map(obj).flatMap((g): PlaceSaid[] => {
      const says = PRINCETON_SAYS[words(g.code).toLowerCase()];
      // The holder writes the code before the place ("Place made: …"): it says what the entry is, and is no place word.
      const code = words(g.code), shown = words(g.displaygeography);
      const text = shown.toLowerCase().startsWith(`${code.toLowerCase()}:`) ? shown.slice(code.length + 1).trim() : shown;
      return says && text ? [{ text, says }] : [];
    }),
    cultures: [...cultures, ...periods], dates: { text: words(r.displaydate) || undefined, begin: year(r.datebegin), end: year(r.dateend) },
    facts: [...facts(['accession number', r.objectnumber], ['classification', r.classification], ['culture', cultures.join('; ')], ['period', periods.join('; ')], ['medium', r.medium], ['dimensions', r.dimensions], ['date in the words of the holder', r.displaydate], ['credit line', r.creditline]),
      ...provenance.map((v) => ({ k: 'provenance', v }))],
    ext: { princeton: number }, page: words(harvest.url) || at.page || '',
    flagWords: flagged(r.displaytitle, r.classification, r.medium), record: at.record, pictures: at.pictures ?? [],
    ...(marksOf(harvest) ? { marks: marksOf(harvest)! } : {}),
  };
}

export function readWalters(file: unknown, at: Where): HolderObject {
  const f = obj(obj(file).object);
  const number = words(f.ObjectID);
  return {
    source: 'walters', number, accession: words(f.AccessionNumber) || undefined, titles: titled(f.Title),
    kind: { name: words(f.ObjectName) || undefined, title: words(f.Title) || undefined, classification: words(f.Classification) || undefined },
    places: [], cultures: some(f.Culture, f.Period), dates: { text: words(f.DateText) || undefined, begin: f.DateBeginYear, end: f.DateEndYear },
    facts: facts(['accession number', f.AccessionNumber], ['object name', f.ObjectName], ['classification', f.Classification], ['culture', f.Culture], ['period', f.Period], ['medium', f.Medium], ['dimensions', f.Dimensions], ['inscription', f.Inscriptions], ['date in the words of the holder', f.DateText], ['credit line', f.CreditLine], ['provenance', f.Provenance]),
    ext: { walters: number }, page: words(f.ResourceURL) || at.page || '',
    flagWords: flagged(f.Title, f.ObjectName, f.Medium, f.Description), record: at.record, pictures: [],
  };
}

export function readAic(file: unknown, at: Where): HolderObject {
  const f = obj(file);
  const number = words(f.id);
  return {
    source: 'aic', number, accession: words(f.main_reference_number) || undefined, titles: titled(f.title),
    kind: { title: words(f.title) || undefined, classification: words(f.classification_title) || undefined },
    places: words(f.place_of_origin) ? [{ text: words(f.place_of_origin), says: 'origin' }] : [], cultures: [],
    dates: { text: words(f.date_display) || undefined, begin: f.date_start, end: f.date_end },
    facts: facts(['accession number', f.main_reference_number], ['classification', f.classification_title], ['medium', f.medium_display], ['dimensions', f.dimensions], ['inscription', f.inscriptions], ['date in the words of the holder', f.date_display], ['credit line', f.credit_line], ['provenance', f.provenance_text]),
    ext: { aic: number }, page: at.page ?? '', flagWords: flagged(f.title, f.classification_title, f.medium_display, f.description), record: at.record, pictures: [],
  };
}

export function readMia(file: unknown, at: Where): HolderObject {
  const harvest = obj(obj(file)._harvest);
  const f = obj(obj(file).record);
  const number = words(f.id);
  return {
    source: 'mia', number, accession: words(f.accession_number) || undefined, titles: titled(f.title),
    kind: { name: words(f.object_name) || undefined, title: words(f.title) || undefined, classification: words(f.classification) || undefined },
    places: words(f.country) ? [{ text: words(f.country), says: 'origin' }] : [], cultures: some(f.culture, f.style),
    dates: { text: words(f.dated) || undefined },
    facts: facts(['accession number', f.accession_number], ['object name', f.object_name], ['classification', f.classification], ['culture', f.culture], ['medium', f.medium], ['dimensions', f.dimension], ['date in the words of the holder', f.dated], ['credit line', f.creditline]),
    ext: { mia: number }, page: words(harvest.url) || at.page || '',
    flagWords: flagged(f.title, f.object_name, f.medium, f.text), record: at.record, pictures: [],
    ...(marksOf(harvest) ? { marks: marksOf(harvest)! } : {}),
  };
}

// ── The tables. ───────────────────────────────────────────────────────────────────────────────────────────

/** The rows of a comma-separated table with a head, as RFC 4180 writes it. */
export function readCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows;
  return rest.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries((head ?? []).map((h, i) => [h, r[i] ?? ''])));
}

/** A row of the table of the National Gallery of Art. It is a picture of the country and no object (rule 3). */
export function readNga(row: unknown, at: Where): HolderObject {
  const f = obj(row);
  const number = words(f.objectid);
  return {
    source: 'nga', number, accession: words(f.accessionnum) || undefined, titles: titled(f.title),
    kind: { title: words(f.title) || undefined, classification: words(f.classification) || undefined },
    places: [], cultures: [], dates: { text: words(f.displaydate) || undefined, begin: f.beginyear, end: f.endyear },
    facts: facts(['accession number', f.accessionnum], ['classification', f.classification], ['medium', f.medium], ['inscription', f.inscription], ['date in the words of the holder', f.displaydate], ['credit line', f.creditline]),
    ext: { nga: number }, page: at.page ?? '', flagWords: flagged(f.title, f.classification, f.medium), record: at.record, pictures: at.pictures ?? [],
  };
}

const rowsOf = (content: Obj, name: string): { label: string; content: string }[] =>
  list(obj(content.freetext)[name]).map(obj).map((x) => ({ label: words(x.label), content: words(x.content) })).filter((x) => x.content);
const SI_PLACE: Record<string, PlaceSays> = { 'place made': 'made', 'made in': 'made', origin: 'origin', place: 'origin' };

/** One record of a unit of the Smithsonian (one line of `records.jsonl`). `Accession Date` and `Collection Date` are no dates of the thing. */
export function readSmithsonian(line: unknown, at: Where, unit: string): HolderObject {
  const root = obj(line);
  const content = obj(root.content);
  const d = obj(content.descriptiveNonRepeating);
  const of = (name: string, ...labels: string[]) => { const all = rowsOf(content, name); return labels.flatMap((l) => all.filter((x) => x.label.toLowerCase() === l.toLowerCase())).map((x) => x.content); };
  const number = words(d.record_ID);
  const title = words(obj(d.title).content);
  const names = rowsOf(content, 'objectType');
  const name = names.find((x) => x.label === 'Object Name')?.content ?? names[0]?.content ?? '';
  const accession = of('identifier', 'Accession Number', 'USNM Number', 'ID Number', 'catalog number', 'Object number')[0];
  const medium = of('physicalDescription', 'Medium', 'Physical Description').join('; ');
  const date = of('date', 'date made', 'Date')[0];
  const cultures = rowsOf(content, 'culture').map((x) => x.content);
  return {
    source: 'smithsonian', unit, number, accession, titles: titled(title),
    kind: { name: name || undefined, title: title || undefined },
    places: rowsOf(content, 'place').flatMap((x): PlaceSaid[] => { const says = SI_PLACE[x.label.toLowerCase()]; return says ? [{ text: x.content, says }] : []; }),
    cultures, dates: { text: date },
    facts: facts(['accession number', accession], ['object name', name], ['culture', cultures.join('; ')], ['medium', medium], ['dimensions', of('physicalDescription', 'Dimensions', 'Measurements').join('; ')], ['date in the words of the holder', date], ['credit line', of('creditLine', 'Credit Line')[0]]),
    ext: { si: number }, page: words(d.record_link) || words(d.guid) || at.page || '',
    flagWords: flagged(title, name, medium, ...rowsOf(content, 'notes').filter((x) => x.label === 'Description').map((x) => x.content)),
    record: at.record, pictures: [], ...(marksOf(root, obj(root._match)) ? { marks: marksOf(root, obj(root._match))! } : {}),
  };
}

/** One row of a table of the Penn Museum. */
export function readPenn(row: unknown, at: Where): HolderObject {
  const f = obj(row);
  const number = words(f.identifier);
  // "(uncertain)" is a doubt of the place before it.
  const place = words(f.placeName).replace(/\s*\((?:uncertain|\?)\)/gi, ' ?');
  const remains = words(f.human_remains);
  return {
    source: 'penn-museum', number, accession: number || undefined, titles: titled(f.title),
    kind: { name: words(f.objectName) || undefined, title: words(f.title) || undefined },
    places: place ? [{ text: place, says: 'origin' }] : [], cultures: some(f.culture, f.period),
    dates: { text: words(f.dateMade) || undefined, begin: f.earlyDate, end: f.lateDate },
    facts: facts(['accession number', f.identifier], ['object name', f.objectName], ['culture', f.culture], ['period', f.period], ['medium', f.material], ['technique', f.technique], ['date in the words of the holder', f.dateMade], ['credit line', f.creditLine], ['native name', f.nativeName]),
    ext: { penn: number }, page: words(f['Record URL']) || at.page || '',
    flagWords: flagged(f.title, f.objectName, f.material, f.description, f.iconography), record: at.record, pictures: [],
    ...(remains || words(f.image_withheld) ? { marks: { ...(remains && !/^(?:false|no|0)$/i.test(remains) ? { human_remains: true } : {}), ...(words(f.image_withheld) ? { image_withheld: words(f.image_withheld) } : {}) } } : {}),
  };
}

/** A record of the Wellcome Collection: a picture, with no origin, no date and no accession number (rule 3). */
export function readWellcome(file: unknown, at: Where): HolderObject {
  const source = obj(obj(file).source);
  const id = words(at.record.replace(/^.*\//, '').replace(/\.json$/, ''));
  const genres = some(...list(source.genres).map((g) => obj(g).label));
  const places = some(...list(source.subjects).flatMap((s) => list(obj(s).concepts)).map(obj).filter((c) => words(c.type) === 'Place').map((c) => c.label));
  const subjects = some(...list(source.subjects).map((s) => obj(s).label));
  return {
    source: 'wellcome', number: id, titles: titled(source.title),
    kind: { title: words(source.title) || undefined, classification: genres[0] },
    places: places.map((text) => ({ text, says: 'depicted' })), cultures: [], dates: {}, facts: facts(['classification', genres.join('; ')]),
    ext: { wellcome: id }, page: at.page ?? '', flagWords: flagged([words(source.title), ...subjects].filter(Boolean).join(' · '), genres[0], ''), record: at.record, pictures: at.pictures ?? [],
  };
}
