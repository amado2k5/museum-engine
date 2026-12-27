// A small islam.museum for the tests: a git repository that a test makes in a folder of its own. The records of the step `im` of the test museum stand in
// tests/fixtures/ingest/im/. The author and the day of its commit are fixed, so the same records always give the same commit, and
// fixture/ingest/im.json can name it. After a change there write the new commit into that file:
//
//   node tests/lib/im-repo.ts          prints it
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const DAY = '2026-12-26T12:00:00Z';
const FILES = join(import.meta.dirname, '..', 'fixtures', 'ingest', 'im');

/** A repository of islam.museum in a folder. A record is an object (JSON is YAML too), or the text of its file. */
export class ImRepo {
  readonly dir: string;
  constructor(dir: string) { this.dir = dir; mkdirSync(dir, { recursive: true }); this.git('init', '-q', '-b', 'main', '--object-format=sha1'); }
  git(...args: string[]): string {
    return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args],
      { cwd: this.dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_AUTHOR_DATE: DAY, GIT_COMMITTER_DATE: DAY } }).trim();
  }
  put(records: Record<string, object | string>): void {
    for (const [id, r] of Object.entries(records)) { const f = join(this.dir, 'data', `${id}.yaml`); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, typeof r === 'string' ? r : JSON.stringify({ id, class: id.slice(0, id.indexOf('/')), ...r }, null, 1)); }
  }
  drop(id: string): void { rmSync(join(this.dir, 'data', `${id}.yaml`)); }
  commit(message = 'Records'): string { this.git('add', '-A'); this.git('commit', '-q', '--allow-empty', '-m', message); return this.git('rev-parse', 'HEAD'); }
}

let held: { dir: string; commit: string } | undefined;
/** The repository of the test museum, made once for a process and removed at its end. */
export function fixtureIm(): { dir: string; commit: string } {
  if (held) return held;
  const dir = mkdtempSync(join(tmpdir(), 'museum-im-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  const repo = new ImRepo(dir);
  cpSync(FILES, dir, { recursive: true });
  return held = { dir, commit: repo.commit() };
}
if (import.meta.main) console.log(fixtureIm().commit);
