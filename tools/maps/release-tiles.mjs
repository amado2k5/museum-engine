#!/usr/bin/env node
// The hand-over of the archives of the map (contracts/maps.md, section 6b). The builder has a folder with two archives, and their list
// derived/tiles/tiles.json is in git. The founder attaches the files to the release "media-packs" of the museum: a file of a public
// release is public at once. This tool stands between the two. It compares and prints; it never uploads, publishes or changes a release.
//
//   node .engine/tools/maps/release-tiles.mjs --from <folder>   compares the files of the folder with the list, and prints the commands
//                                                               for the founder. It asks no network.
//   node .engine/tools/maps/release-tiles.mjs --check           asks GitHub once, without a token, whether the public release holds the
//                                                               files of the list. It reads only.
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isMain, parseArgs } from '../deploy/lib/args.mjs';
import { hashFile } from '../deploy/manifest.mjs';
import { TILES_LIST, loadTileList } from '../deploy/publish-tiles.mjs';
import { hosting, museumRoot, USER_AGENT } from '../lib/config.mjs';

/** GitHub takes no file of 2 GB or more into a release. */
export const MOST_BYTES = 2 * 1024 ** 3;

/** What differs between the archives of a folder and the list. `files` is [{ name, bytes, sha256 }]. */
export function folderFaults(files, archives) {
  const out = [];
  for (const a of archives) {
    const file = files.find((f) => f.name === a.name);
    if (!file) { out.push(`${a.name} is in the list and not in the folder`); continue; }
    if (file.bytes !== a.bytes) out.push(`${a.name} has ${file.bytes} bytes, and the list says ${a.bytes}`);
    if (file.sha256 !== a.sha256) out.push(`${a.name} has the SHA-256 ${file.sha256}, and the list says ${a.sha256}`);
    if (file.bytes >= MOST_BYTES) out.push(`${a.name} has ${file.bytes} bytes: GitHub takes no file of 2 GB or more`);
  }
  for (const f of files) if (!archives.some((a) => a.name === f.name)) out.push(`${f.name} is in the folder and not in the list`);
  return out;
}

/** What differs between the public release and the list. `release` is the answer of GitHub, or null for 404. */
export function releaseFaults(release, archives) {
  if (!release || release.draft) return ['there is no public release: the founder attaches the files and publishes it (docs/runbook.md, step 4)'];
  const out = [];
  for (const a of archives) {
    const file = (release.assets ?? []).find((x) => x.name === a.name);
    if (!file) { out.push(`${a.name} is not in the release`); continue; }
    if (file.size !== a.bytes) out.push(`${a.name} has ${file.size} bytes in the release, and the list says ${a.bytes}`);
    if (file.digest !== `sha256:${a.sha256}`) out.push(`${a.name} has the digest ${file.digest ?? '(none)'} in the release, and the list says sha256:${a.sha256}`);
  }
  return out;
}

const quoted = (path) => (/^[\w./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`);
/** The commands of docs/runbook.md, step 4, with the names filled in. */
export function founderCommands({ repository, mediaRelease }, folder, archives) {
  const files = archives.map((a) => quoted(join(folder, a.name))).join(' ');
  return [
    `gh release view ${mediaRelease} --repo ${repository} --json isDraft,assets --jq '.isDraft, .assets[].name'`,
    `gh release upload ${mediaRelease} --repo ${repository} ${files}`,
    `gh release edit ${mediaRelease} --repo ${repository} --draft=false      # only when the first line said true`,
  ];
}

async function archivesOf(folder) {
  const names = (await readdir(folder)).filter((n) => n.endsWith('.pmtiles') && !n.startsWith('.')).sort();
  return Promise.all(names.map(async (name) => { const { h, n } = await hashFile(join(folder, name)); return { name, bytes: n, sha256: h }; }));
}

/** The command line. Returns the exit code. `ask` stands in for `fetch` in the tests. */
export async function main(argv, { log = console.log, ask = fetch, root = museumRoot(), slug } = {}) {
  const options = parseArgs(argv, { values: ['from'], flags: ['check'] });
  if (Boolean(options.from) === Boolean(options.check)) throw Object.assign(new Error('one of --from <folder> and --check is needed'), { usage: true });
  const file = join(root, TILES_LIST);
  const archives = await loadTileList(file);
  const host = hosting(slug);
  const tell = (faults) => { for (const f of faults) log(`FAIL  ${f}`); return 1; };
  if (options.from) {
    const folder = resolve(options.from);
    const faults = folderFaults(await archivesOf(folder), archives);
    if (faults.length) return tell(faults);
    for (const a of archives) log(`ok    ${a.name}  ${a.bytes} bytes  ${a.sha256}`);
    log(`The list ${TILES_LIST} has the SHA-256 ${(await hashFile(file)).h}.`);
    log('\nFor the founder (docs/runbook.md, step 4). A file of a public release is public at once. This tool ran none of these lines:\n');
    for (const line of founderCommands(host, folder, archives)) log(line);
    log(`\nWhen the first command says "release not found", make it first: gh release create ${host.mediaRelease} --repo ${host.repository} --draft --target main --title "Media packs" --notes "Pictures and map archives of the museum."`);
    log('Never use --clobber: other bytes need another name.');
    return 0;
  }
  const url = `https://api.github.com/repos/${host.repository}/releases/tags/${host.mediaRelease}`;
  const response = await ask(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': USER_AGENT } });
  if (response.status !== 200 && response.status !== 404) return tell([`GitHub answered ${response.status}, so nobody knows what the release holds: ask again later`]);
  const faults = releaseFaults(response.status === 404 ? null : await response.json(), archives);
  if (faults.length) return tell(faults);
  log(`ok    the public release ${host.mediaRelease} of ${host.repository} holds the ${archives.length} archives of the list, with their bytes and hashes`);
  return 0;
}

if (isMain(import.meta.url)) {
  try { process.exitCode = await main(process.argv.slice(2)); } catch (error) {
    console.error(error.usage ? `${error.message}\nusage: node tools/maps/release-tiles.mjs --from <folder> | --check` : error.message);
    process.exitCode = error.usage ? 2 : 1;
  }
}
