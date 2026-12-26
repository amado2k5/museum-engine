// The one door of the sync to a database, and the real one behind it: Neo4j's official driver. The tests have a stand-in with
// the same three functions (tests/workers/graph-fake.js) that records every statement and its parameters.
//
// Nothing of a failure goes further than its kind. The text of an error of the driver names the host, and an address, a user
// or a name of a database is a part of a secret (docs/decisions.md, E14).

export type Row = Record<string, any>;
export interface GraphDriver {
  read(text: string, params?: Record<string, unknown>): Promise<Row[]>;
  /** One statement in one transaction. The driver may send it twice after a broken connection: every statement of the sync may run twice. */
  write(text: string, params?: Record<string, unknown>): Promise<Row[]>;
  close(): Promise<void>;
}

export const SECRETS = ['NEO4J_URI', 'NEO4J_USERNAME', 'NEO4J_PASSWORD', 'NEO4J_DATABASE'] as const;

/** A failure of the database or of the road to it. The message is a fixed sentence, with at most the code that Neo4j gives a failure. */
export class GraphFailure extends Error {}

/** The kind of a failure. The text of `error` is never read. */
export function kindOf(error: unknown): string {
  if (error instanceof GraphFailure) return error.message;
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  if (/^Neo\.ClientError\.Security\./.test(code)) return 'the database refused the user name or the password';
  if (code === 'Neo.ClientError.Database.DatabaseNotFound') return 'the host has no database of the name in the secret NEO4J_DATABASE';
  if (code === 'ServiceUnavailable' || code === 'SessionExpired') return 'the database did not answer; it may be paused or starting';
  if (/^Neo\.(ClientError|TransientError|DatabaseError)\.[A-Za-z]{1,40}\.[A-Za-z]{1,60}$/.test(code)) return `the database reported ${code}`;
  return 'the connection to the database failed';
}
const hidden = async <T>(work: () => Promise<T>): Promise<T> => {
  // A new error, without the old one as its cause: a log prints causes too.
  try { return await work(); } catch (error) { throw new GraphFailure(kindOf(error)); }
};

/** The package is loaded here and nowhere else, and only by a run that writes: a plan needs no package. */
const official = async () => (await import('neo4j-driver')).default;
type Package = Awaited<ReturnType<typeof official>>;

/** Whole numbers go out as integers: the driver sends every number of JavaScript as a float, and LIMIT takes none. */
export function native(value: unknown, int: (n: number) => unknown): unknown {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? int(value) : value;
  if (Array.isArray(value)) return value.map((v) => native(v, int));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, native(v, int)]));
  return value;
}

/** The real driver. */
export async function connect(env: Record<string, string | undefined>, load: () => Promise<Package> = official): Promise<GraphDriver> {
  for (const name of SECRETS) if (!env[name]) throw new GraphFailure(`the secret ${name} is not set`);
  // Aura gives this form. It is the encrypted one, and it checks the certificate of the host.
  if (!/^neo4j\+s:\/\/[A-Za-z0-9.-]+(:\d+)?\/?$/.test(env.NEO4J_URI!)) throw new GraphFailure('the secret NEO4J_URI is not an address of the form neo4j+s://…');
  return hidden(async () => {
    const neo4j = await load();
    const driver = neo4j.driver(env.NEO4J_URI!, neo4j.auth.basic(env.NEO4J_USERNAME!, env.NEO4J_PASSWORD!), { disableLosslessIntegers: true, telemetryDisabled: true, maxTransactionRetryTime: 60_000 });
    const session = driver.session({ database: env.NEO4J_DATABASE! });
    const params = (p: Record<string, unknown> = {}) => native(p, neo4j.int) as Record<string, unknown>;
    return {
      read: (text, p) => hidden(async () => (await session.executeRead((tx) => tx.run(text, params(p)))).records.map((r) => r.toObject())),
      write: (text, p) => hidden(async () => (await session.executeWrite((tx) => tx.run(text, params(p)))).records.map((r) => r.toObject())),
      close: () => hidden(async () => { await session.close(); await driver.close(); }),
    };
  });
}
