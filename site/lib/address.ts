// The address of a record's page. An id is `<class>/<slug>` and never changes. The first part of the address is the
// `path` of the class in schema/classes.json, or the id of the class. It is the same in every museum for every class of
// the engine (check `class-paths`); a class that a museum adds may have a word of its own. Every tool that turns an
// id into an address, or an address into an id, asks here.
import { schema } from '../../tools/lib/schema.ts';

type Classes = Record<string, { path?: string; page: boolean }>;
let paths: Map<string, string> | undefined;
let classes: Map<string, string> | undefined;

/** Two tables, from class to path and back. A path that two classes share, or that is the id of another class, stops the build: an address must lead to one record. */
export function pathTables(all: Classes): { paths: Map<string, string>; classes: Map<string, string> } {
  const to = new Map<string, string>();
  const from = new Map<string, string>();
  for (const [cls, c] of Object.entries(all)) {
    const path = c.path ?? cls;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(path)) throw new Error(`schema/classes.json: the path "${path}" of the class ${cls} must be lower-case words with hyphens`);
    if (from.has(path)) throw new Error(`schema/classes.json: the classes ${from.get(path)} and ${cls} have the same path "${path}"`);
    to.set(cls, path); from.set(path, cls);
  }
  for (const [path, cls] of from) if (path !== cls && path in all) throw new Error(`schema/classes.json: the path "${path}" of the class ${cls} is the id of another class`);
  return { paths: to, classes: from };
}
function tables(): void {
  if (paths) return;
  ({ paths, classes } = pathTables(schema('classes').classes as Classes));
}

/** The first part of the addresses of a class: "place", or the `path` of a class that has one. */
export function pathOf(cls: string): string { tables(); return paths!.get(cls) ?? cls; }

/** `area/java` → `/area/java/`. */
export function addressOf(id: string): string {
  const cut = id.indexOf('/');
  return `/${pathOf(id.slice(0, cut))}/${id.slice(cut + 1)}/`;
}

/** The class whose pages stand under this first part of an address; undefined for a page that is no record. */
export function classOfPath(path: string): string | undefined { tables(); return classes!.get(path); }

/** `/area/java/` → `area/java`; undefined for an address that is not the page of a record. A query or an anchor is left out. */
export function idOfAddress(url: string): string | undefined {
  const m = /^\/([a-z0-9-]+)\/([^/?#]+)\/?(?:[?#].*)?$/.exec(url);
  const cls = m && classOfPath(m[1]!);
  return cls ? `${cls}/${m![2]}` : undefined;
}
