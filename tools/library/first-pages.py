# /// script
# requires-python = ">=3.11"
# dependencies = ["pymupdf==1.26.7"]
# ///
"""Propose titles for a reader. Only page zero of the approved PDFs is examined."""
import argparse
import json
import re
import sys
from pathlib import Path
import pymupdf


def fold(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip().casefold()


def proposal(path: Path) -> dict:
    with pymupdf.open(path) as pdf:
        if not pdf.page_count:
            return {"issue": "empty file"}
        page = pdf.load_page(0)
        first = page.get_text("text", sort=True).strip()
        title = (pdf.metadata or {}).get("title", "").strip()
        author = (pdf.metadata or {}).get("author", "").strip()
        if not first:
            return {"issue": "no text on first page"}
        valid = bool(title and fold(title) in fold(first))
        if not valid:
            lines = [line.strip() for line in first.splitlines() if line.strip()]
            title = max(lines[:12], key=len, default="")
        return {"title": title, "authors": [author] if author else [],
                "title_from": "metadata" if valid else "first page",
                "first_page": first[:600], "review": not valid}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("raw", type=Path)
    parser.add_argument("paths", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    root = args.raw.resolve()
    out = args.out.resolve()
    if out.is_relative_to(root):
        raise SystemExit("The harvest is read-only")
    rows = []
    for name in sorted(set(args.paths.read_text().splitlines())):
        path = (root / name).resolve()
        if not path.is_relative_to(root) or path.suffix.lower() != ".pdf":
            raise ValueError("Expected a PDF inside the harvest")
        try:
            rows.append({"path": name, **proposal(path)})
        except (OSError, RuntimeError, ValueError) as exc:
            rows.append({"path": name, "issue": type(exc).__name__})
    out.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
    from museum import guarded
    sys.exit(guarded(main))
