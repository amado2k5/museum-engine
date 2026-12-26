"""Which museum a Python tool works on: the same two roots as tools/lib/paths.ts. The engine holds no country, so the
museum comes from MUSEUM_ROOT or from the nearest folder upward with a museum.json, and a tool that finds none stops.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[2]


def museum_root() -> Path:
    named = os.environ.get('MUSEUM_ROOT')
    if named:
        root = Path(named).resolve()
        if not (root / 'museum.json').is_file():
            raise SystemExit(f'MUSEUM_ROOT names {root}, which holds no museum.json')
        return root
    here = Path.cwd().resolve()
    for folder in [here, *here.parents]:
        if (folder / 'museum.json').is_file():
            return folder
    raise SystemExit('No museum here: run the tool inside a museum repository (a folder with museum.json), or set MUSEUM_ROOT')


ROOT = museum_root()
CONFIG = json.loads((ROOT / 'museum.json').read_text(encoding='utf-8'))
COUNTRY = CONFIG['country']
SLUG = COUNTRY['slug']
# The harvested material of the country (read-only), and the files that are not in git.
RAW = Path(os.environ.get('MUSEUM_RAW', f'/Volumes/LaCie/{SLUG}-museum-raw'))
WORK = Path(os.environ.get('MUSEUM_WORK', f'/Volumes/country-build/work/{SLUG}'))


def schema_file(name: str) -> Path:
    """A file of schema/: the museum's own where it has one, else the base file of the engine. For the lists that no
    museum adds to (quran-suras) and those that only a museum has (sources, closed-sites)."""
    own = ROOT / 'schema' / f'{name}.json'
    return own if own.is_file() else ENGINE / 'schema' / f'{name}.json'
