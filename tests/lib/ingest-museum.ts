// A copy of the test museum in a folder of its own, with a harvest of its own, for the tests of whole imports. The copy is a git
// repository: what it holds at the start is its "published version". Nothing of the real museum or of a real harvest is touched.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { SelectedList } from '../../tools/ingest/selected.ts';
import type { Rec } from '../../tools/ingest/lib/types.ts';

export const ENGINE = join(import.meta.dirname, '..', '..');
const OWN = join(ENGINE, 'tests', 'fixtures', 'ingest', 'own');
type Line = Record<string, unknown> & { local_path: string };

export class TestMuseum {
  readonly dir = mkdtempSync(join(tmpdir(), 'museum-ingest-'));
  readonly root = join(this.dir, 'museum');
  readonly raw = join(this.dir, 'raw');
  readonly out = join(this.dir, 'blocked.json');

  /** `fresh`: as before the first import. The lines of the museum's own manifest become a harvest, whose files a test can change. */
  constructor(t: { after(f: () => void): void }, { fresh = true } = {}) {
    t.after(() => rmSync(this.dir, { recursive: true, force: true }));
    cpSync(join(ENGINE, 'fixture'), this.root, { recursive: true, filter: (f) => !f.startsWith(join(ENGINE, 'fixture', 'dist')) });
    // The test museum shows the reference theme, which its site/museum.ts names beside its own folder.
    symlinkSync(join(ENGINE, 'site'), join(this.dir, 'site'));
    if (fresh) {
      for (const f of ['ingest/ledger', 'ingest/reports', 'ingest/stamps.json', 'data/object/selected-first-00.jsonl', 'data/media/selected-first-00.jsonl']) rmSync(join(this.root, f), { recursive: true });
      cpSync(OWN, this.raw, { recursive: true });
      const lines = this.read('ingest/own-manifest.jsonl');
      rmSync(join(this.root, 'ingest/own-manifest.jsonl'));
      mkdirSync(join(this.raw, 'manifests'));
      writeFileSync(join(this.raw, 'manifests', 'harvest_manifest-test.jsonl'), lines);
    }
    this.git('init', '-q', '-b', 'main');
    this.publish();
  }

  git(...args: string[]): void { execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', ...args], { cwd: this.root, stdio: 'ignore' }); }
  /** The museum as it stands is the published version. */
  publish(): void { this.git('add', '-A'); this.git('commit', '-q', '--allow-empty', '-m', 'Published'); this.git('tag', '-f', 'published'); }

  read(file: string): string { return readFileSync(join(this.root, file), 'utf8'); }
  has(file: string): boolean { return existsSync(join(this.root, file)); }
  json<T>(file: string): T { return JSON.parse(this.read(file)) as T; }
  write(file: string, value: unknown): void { mkdirSync(dirname(join(this.root, file)), { recursive: true }); writeFileSync(join(this.root, file), typeof value === 'string' ? value : JSON.stringify(value, null, 1) + '\n'); }
  record(id: string): Rec | undefined {
    const dir = join(this.root, 'data', id.slice(0, id.indexOf('/')));
    for (const f of readdirSync(dir)) for (const l of readFileSync(join(dir, f), 'utf8').split('\n')) if (l.startsWith(`{"id":"${id}"`)) return JSON.parse(l) as Rec;
    return undefined;
  }
  ledger(): Record<string, unknown>[] {
    const dir = join(this.root, 'ingest', 'ledger');
    return (existsSync(dir) ? readdirSync(dir) : []).sort().flatMap((f) => readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>));
  }
  list(change: (l: SelectedList) => void): void { const l = this.json<SelectedList>('ingest/selected/first.json'); change(l); this.write('ingest/selected/first.json', l); }

  /** The line of a path as the harvest wrote it first. */
  lineOf(path: string): Line { return readFileSync(join(this.raw, 'manifests', 'harvest_manifest-test.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Line).find((l) => l.local_path === path)!; }
  /** Adds lines in a manifest of their own. */
  harvest(name: string, ...lines: object[]): void { writeFileSync(join(this.raw, 'manifests', name), lines.map((l) => JSON.stringify(l) + '\n').join('')); }
  /** Puts a file into the harvest and gives its line. */
  file(path: string, content: string, more: object = {}): Line {
    mkdirSync(dirname(join(this.raw, path)), { recursive: true });
    writeFileSync(join(this.raw, path), content);
    return { ...this.lineOf('objects/cup.json'), local_path: path, sha256: createHash('sha256').update(content).digest('hex'), file_size_bytes: Buffer.byteLength(content), ...more };
  }

  /** Runs `museum ingest`. `check` is the text of the result without the lines of the checks that passed. */
  ingest(args: string[] = ['--on', '2026-12-27'], env: Record<string, string> = {}): { code: number; text: string } {
    const r = spawnSync(process.execPath, [join(ENGINE, 'bin', 'museum.ts'), 'ingest', ...args], { cwd: this.root, encoding: 'utf8',
      env: { ...process.env, MUSEUM_ROOT: this.root, MUSEUM_RAW: this.raw, MUSEUM_OWN_RAW: OWN, MUSEUM_WORK: join(this.dir, 'work'), MUSEUM_BASE_REF: 'published', ...env } });
    return { code: r.status ?? -1, text: `${r.stdout}${r.stderr}`.split('\n').filter((l) => !l.startsWith('ok ')).join('\n') };
  }
  /** Every file of the museum with its text. */
  snapshot(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const f of (readdirSync(this.root, { recursive: true, withFileTypes: true }))) { const p = join(f.parentPath, f.name); if (f.isFile() && !p.includes('/.git/')) out[p.slice(this.root.length + 1)] = readFileSync(p, 'utf8'); }
    return out;
  }
}
