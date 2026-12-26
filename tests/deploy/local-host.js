// The host of a museum on this machine, for the tests: the site Worker's own code over a bucket that is a Map or folders
// on disk. Nothing here is a test. The local server of the engine (tools/dev/) has its own files and its own tests;
// these stand-ins keep the tests of the deploy tools and of the Workers independent of it.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { hosting } from '../../tools/lib/config.mjs';
import { forget } from '../../workers/site/src/handler.js';
import worker from '../../workers/site/src/index.js';
import { layout } from '../../workers/site/src/route.js';
import { SLUG } from './helpers.js';

const etagOf = (bytes) => `"${createHash('md5').update(bytes).digest('hex')}"`;

/** What the binding of an R2 bucket gives for a key: the fields that the Worker reads. */
function objectOf(key, bytes, range) {
  const part = range ? bytes.subarray(range.offset, range.offset + range.length) : bytes;
  return {
    key,
    size: bytes.length,
    httpEtag: etagOf(bytes),
    body: new Blob([part]).stream(),
    arrayBuffer: async () => new Uint8Array(part).buffer,
    text: async () => Buffer.from(part).toString('utf8'),
  };
}

/**
 * A bucket over `bytesOf(key)`, which gives the bytes of a key or null. `reads` records every call. Set `failing` to
 * make every read throw.
 */
function bucketOver(bytesOf, extra = {}) {
  return {
    ...extra,
    reads: [],
    failing: false,
    async get(key, options) {
      this.reads.push(`get ${key}`);
      if (this.failing) throw new Error('the bucket cannot be read');
      const bytes = await bytesOf(key);
      return bytes ? objectOf(key, bytes, options?.range) : null;
    },
    async head(key) {
      this.reads.push(`head ${key}`);
      if (this.failing) throw new Error('the bucket cannot be read');
      const bytes = await bytesOf(key);
      return bytes ? { key, size: bytes.length, httpEtag: etagOf(bytes) } : null;
    },
  };
}

/** A bucket held in memory: a Map (or a plain object) of key to text or bytes. */
export function memoryBucket(initial = {}) {
  const objects = initial instanceof Map ? initial : new Map(Object.entries(initial));
  return bucketOver((key) => (objects.has(key) ? Buffer.from(objects.get(key)) : null), { objects });
}

/** A bucket of folders, laid out as a deploy lays out the real one. A file is read from disk on every call. */
export function folderBucket({ dist, media, tiles }, slug = SLUG) {
  const at = layout(hosting(slug).prefix);
  return bucketOver(async (key) => {
    const file = key === at.redirects ? join(dist, '_meta/redirects.json')
      : key.startsWith(at.site) && !key.startsWith(`${at.site}_meta/`) ? join(dist, key.slice(at.site.length))
        : media && key.startsWith(at.media) ? join(media, key.slice(at.media.length))
          : tiles && key.startsWith(at.tiles) ? join(tiles, key.slice(at.tiles.length)) : null;
    return file ? readFile(file).catch(() => null) : null;
  });
}

/**
 * Starts the host on 127.0.0.1, on a free port. `graph` is the origin of a graph service on this machine. Resolves with
 * { server, origin, close }.
 */
export async function listen({ dist, media = null, tiles = null, robots = 'allow', indexNowKey = '', graph = null, bucket = null, slug = SLUG }) {
  const target = Object.values(hosting(slug).environments).find((e) => e.robots === robots);
  const env = { SITE_BUCKET: bucket ?? folderBucket({ dist, media, tiles }, slug), PREFIX: target.prefix, HOST: target.host, ROBOTS: robots };
  if (indexNowKey) env.INDEXNOW_KEY = indexNowKey;
  if (graph) {
    env.GRAPH = {
      fetch(request) {
        const url = new URL(request.url);
        return fetch(new URL(`${url.pathname}${url.search}`, graph), { method: request.method, headers: request.headers });
      },
    };
  }
  const server = createServer(async (req, res) => {
    // A new build is seen at once: nothing is remembered between two requests.
    forget();
    const response = await worker.fetch(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers }), env, { waitUntil() {} });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body && req.method !== 'HEAD') await pipeline(Readable.fromWeb(response.body), res).catch(() => {});
    else res.end();
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    server,
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
  };
}
