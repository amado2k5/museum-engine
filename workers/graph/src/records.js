// The files of the open API as the MCP server reads them: <slug>/site/api/v1/<class>/<slug>.json in the bucket of the museum, through a binding that this
// Worker uses for reading alone. The address of a file is made from a record id of the closed form of params.js and from nothing else that a visitor sent.
// The files hold what the museum publishes and no more, so an answer made from them can hold no more either; and they are there while the database rests.
import { fromPack, layout, packOf } from '../../site/src/route.js';
import { NOTICE } from './mcp-tools.js';
import { GraphUnavailable } from './neo4j.js';
import { ID } from './params.js';

/** The largest file that is read, the most records whose sources and terms one answer names, and the most sources of each. */
export const FILE_MAX = 512 * 1024;
export const RECORDS_MAX = 25;
export const SOURCES_MAX = 12;
const HOST = /^[a-z0-9.-]+$/;

export function recordsOf(env) {
  const origin = HOST.test(env.HOST ?? '') ? `https://${env.HOST}` : '';
  const known = new Map();
  const read = async (id) => {
    if (!ID.test(id) || typeof env.SITE_BUCKET?.get !== 'function') return undefined;
    const { site } = layout(env.PREFIX);
    const object = await env.SITE_BUCKET.get(`${site}api/v1/${id}.json`);
    if (!object) {
      // A large museum keeps its records in packs.
      const pack = await env.SITE_BUCKET.get(`${site}${packOf(id)}`);
      const text = pack ? fromPack(await pack.text(), id) : null;
      return text === null ? null : text.length > FILE_MAX ? { tooLarge: true } : JSON.parse(text);
    }
    if (object.size > FILE_MAX) { await object.body?.cancel?.(); return { tooLarge: true }; }
    return JSON.parse(await object.text());
  };
  /** One file, read once for each call. A file that cannot be read is undefined, and one that is not there is null. */
  const file = (id) => {
    if (!known.has(id)) known.set(id, read(id).catch(() => undefined));
    return known.get(id);
  };
  const files = async (ids) => {
    const wanted = [...new Set(ids)].slice(0, RECORDS_MAX);
    const got = await Promise.all(wanted.map(file));
    return new Map(wanted.map((id, i) => [id, got[i]?.tooLarge ? undefined : got[i]]));
  };
  return {
    /** The whole file of a record, or null when the museum has no such record. */
    async whole(id) {
      const record = await file(id);
      if (record === undefined) throw new GraphUnavailable('The files of the museum cannot be read at this moment.');
      if (record?.tooLarge) throw new GraphUnavailable(`This record is too large for an answer. Read it at ${origin}/api/v1/${id}.json`, 413);
      return record;
    },
    /** Gives a function that finds the sources of a tie in the file of the record that states it, or, with `inverse`, in the file of the other one. */
    async ties(ids) {
      const read_ = await files(ids);
      return (of, type, to, inverse = false) => {
        const found = read_.get(of)?.connections?.find((c) => c.to === to && c.type === type && c.inverse === inverse);
        return found ? { says: found.says, sources: found.sources } : {};
      };
    },
    /** Adds to an answer, for the records that it names, the page, the file, the sources and the terms; the first 25 of them. */
    async withTerms(answer, ids) {
      const all = [...new Set(ids)];
      const got = await files(all);
      const records = [...got].filter(([, r]) => r).map(([id, r]) => ({
        id, label: Object.values(r.label ?? {})[0] ?? id, ...(r.url ? { url: r.url } : {}), record: r.record,
        sources: (r.sources ?? []).slice(0, SOURCES_MAX).map(({ id: source, label, loc, url }) => ({ id: source, label, ...(loc ? { loc } : {}), ...(url ? { url } : {}) })), license: r.license,
      }));
      return {
        notice: NOTICE, ...answer, records,
        ...(records.length < all.length ? { records_note: `The sources and the terms of ${records.length} of ${all.length} records stand here. Those of the others stand in ${origin}/api/v1/<class>/<slug>.json.` } : {}),
        terms: `The terms differ from record to record: see "license". ${origin}/about/licences/`,
      };
    },
  };
}
