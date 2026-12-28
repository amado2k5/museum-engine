import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readManifest, type ManifestLine } from '../ingest/lib/manifest.ts';
import { registry } from './identify.ts';

export function sharedMaterial(inputs: { museum: string; lines: Iterable<ManifestLine> }[]) {
  const paths = new Map<string, Set<string>>();
  for (const { museum, lines } of inputs) {
    for (const { sha256, local_path } of lines) {
      if (!/^[a-f0-9]{64}$/.test(sha256)) continue;
      if (!paths.has(sha256)) paths.set(sha256, new Set());
      paths.get(sha256)!.add(museum + ':' + local_path);
    }
  }
  const files: Record<string, string[]> = {};
  for (const sha of [...paths.keys()].sort()) {
    const entries = [...paths.get(sha)!].sort();
    if (new Set(entries.map((p) => p.split(':')[0])).size > 1) files[sha] = entries;
  }
  return { v: 1, files };
}

if (import.meta.main) {
  const countries = ['algeria', 'indonesia', 'iraq', 'pakistan', 'sudan', 'syria', 'turkey', 'yemen'];
  const inputs = countries.map((museum) => {
    const raw = `/Volumes/LaCie/${museum}-museum-raw`;
    const manifest = readManifest(raw, { disk: false });
    if (!manifest.lines.size) throw new Error(`No readable manifest for ${museum}`);
    return { museum, lines: manifest.lines.values() };
  });
  const data = sharedMaterial(inputs);
  writeFileSync(join(registry, 'shared-material.json'), JSON.stringify(data, null, 1) + '\n');
  console.log(Object.keys(data.files).length);
}
