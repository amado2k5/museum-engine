# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy==2.5.3", "rasterio==1.5.2"]
# ///
"""Read a median height around an exact point using the approved plan of inputs.ts."""
import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import geodata  # noqa: E402

KINDS = {"ancient-city", "ancient-place", "city", "former-settlement", "hamlet", "quarter", "settlement", "site", "town", "village"}


def eligible(record):
    return (record.get("kind") in KINDS and record.get("geop") == "exact"
            and bool(record.get("geo")) and not {"rough-position", "doubtful-position"}.intersection(record.get("flags", [])))


def calculate(records, model):
    heights = {}
    sourced = excluded = absent = 0
    for record in records:
        if not eligible(record):
            excluded += 1
            continue
        sourced += int(record.get("x", {}).get("sourced_elevation") is True)
        point = record["geo"]
        region = model.around(*point)
        if region is None:
            absent += 1
            continue
        values = region.values[np.isfinite(region.values)]
        if values.size < 5:
            absent += 1
            continue
        metres = 10 * math.floor(float(np.median(values)) / 10 + 0.5)
        if not -450 <= metres <= 8900:
            raise ValueError("Height outside the range of the model")
        heights[record["id"]] = {"m": metres, "geo": point, "square": region.square, "cell": region.cell}
    return heights, sourced, excluded, absent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work", required=True, type=Path)
    args = parser.parse_args()
    from museum import museum_root
    root = museum_root()
    plan = geodata.read_plan(args.work)
    if Path(plan["root"]).resolve() != root.resolve():
        raise ValueError("The plan belongs to another museum")
    model = geodata.Heights(plan)
    records = []
    for path in sorted((root / "data/place").glob("*.jsonl")):
        with path.open(encoding="utf8") as source:
            records.extend(json.loads(line) for line in source if line.strip())
    if not records:
        raise ValueError("Run the places import first")
    heights, sourced, excluded, absent = calculate(records, model)
    output = root / "ingest/heights.json"
    text = json.dumps({"v": 1, "heights": heights}, sort_keys=True, indent=1, ensure_ascii=False) + "\n"
    if not output.exists() or output.read_text() != text:
        output.write_text(text)
    print(f"heights: {len(heights)} read, {sourced} with a sourced number at Wikidata, {excluded} not read by rule 3, {absent} without a square")


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
    from museum import guarded
    sys.exit(guarded(main))
