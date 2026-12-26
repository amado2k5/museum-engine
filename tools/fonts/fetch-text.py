#!/usr/bin/env python3
"""Fetch the typefaces that the museum names into site/fonts/src/ (a folder that git ignores).

The museum names them in site/fonts/sources.json: the engine holds no typeface.

    { "repository": "google/fonts", "commit": "<40 letters>",
      "files": [ { "name": "Some-VF.ttf", "path": "ofl/some/Some[wght].ttf", "sha256": "…" }, … ],
      "faces": [ … ] }                                    (the faces are for subset-text.py)

Each file is pinned to one commit and to one SHA-256. A file that is present with the right hash is not fetched
again. A file with a wrong hash is not written, and the run fails.

Run:    uv run python .engine/tools/fonts/fetch-text.py
Repin:  uv run python .engine/tools/fonts/fetch-text.py --print-hashes   (change the commit first, then copy the hashes)
"""
from __future__ import annotations

import hashlib
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'lib'))
from museum import ROOT  # noqa: E402

DEST = ROOT / "site" / "fonts" / "src"
USER_AGENT = "islam.museum research (https://islam.museum)"
SOURCES = json.loads((ROOT / "site" / "fonts" / "sources.json").read_text(encoding="utf-8"))


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    print_hashes = "--print-hashes" in sys.argv
    DEST.mkdir(parents=True, exist_ok=True)
    failed = False
    for name, path, want in [(f['name'], f['path'], f.get('sha256', '')) for f in SOURCES['files']]:
        dest = DEST / name
        if dest.exists() and not print_hashes and sha256(dest) == want:
            continue
        url = f"https://raw.githubusercontent.com/{SOURCES['repository']}/{SOURCES['commit']}/{urllib.parse.quote(path)}"
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=120) as res:
            data = res.read()
        got = hashlib.sha256(data).hexdigest()
        if print_hashes:
            print(f'{name}\t{got}')
        elif got != want:
            print(f"WRONG HASH {name}: expected {want}, got {got}", file=sys.stderr)
            failed = True
            continue
        dest.write_bytes(data)
        time.sleep(0.5)
    if failed:
        return 1
    if not print_hashes:
        print(f"{len(SOURCES['files'])} files in {DEST.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
