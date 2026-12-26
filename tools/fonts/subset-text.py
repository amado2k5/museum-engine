#!/usr/bin/env python3
"""Cut the typefaces of the museum into web files and write site/fonts/fonts.json and site/styles/fonts.css.

The full typefaces are files of the museum's repository, in site/fonts/src/, each with its licence beside it. The engine
never downloads a typeface.

Run:
    uv run --with 'fonttools[woff]' --with brotli python .engine/tools/fonts/subset-text.py

The museum names its faces in site/fonts/sources.json, under "faces":

    { "family": "Some Serif", "file": "Some-VF.ttf", "weight": "400 700", "style": "normal",
      "subsets": ["latin", "latin-ext", "arab"],            the cuts below, and scripts of site/lib/scripts.ts
      "axes": { "opsz": 20, "wght": [400, 700] },           the limits of a variable font (optional)
      "regular": { "opsz": 20, "wght": 400 },               the cut that the fallback face is measured against
      "fallback": ["Georgia", "/System/Library/Fonts/Supplemental/Georgia.ttf"],
      "covers": "āīū…",                                     letters that the file must carry
      "licence": "OFL-Some.txt" }

What it does:
1. Checks the coverage: every letter of "covers" must be in the file. A missing letter stops the run.
2. Cuts each family into files by script (`unicode-range`), so a page downloads only the scripts it shows. The ranges
   of a script come from the engine's one table (tools/fonts/ranges.ts).
3. Names each file by the hash of its content, so it can be cached for a year.
4. Writes the @font-face rules, and for a face with "fallback" a face of the device with adjusted metrics, so the swap
   does not move the lines. Writes the list of the files with the code points that each holds, which the pages
   (preloads) and the check `scripts` read.

The output is committed. CI does not run this tool; it uses the committed files.
"""
from __future__ import annotations

import hashlib
import io
import json
import subprocess
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'lib'))
from museum import ENGINE, ROOT, guarded  # noqa: E402

SRC = ROOT / "site" / "fonts" / "src"
OUT = ROOT / "site" / "fonts" / "text"
CSS = ROOT / "site" / "styles" / "fonts.css"
FACES = json.loads((ROOT / "site" / "fonts" / "sources.json").read_text(encoding="utf-8"))["faces"]
SCRIPTS = json.loads(subprocess.run(["node", str(ENGINE / "tools" / "fonts" / "ranges.ts")], check=True, capture_output=True, text=True, cwd=ROOT).stdout)


def rng(*parts: str) -> list[int]:
    out: list[int] = []
    for p in parts:
        if "-" in p:
            a, b = p.split("-")
            out.extend(range(int(a, 16), int(b, 16) + 1))
        else:
            out.append(int(p, 16))
    return out


# The cuts of the Latin script. Every other cut is a script of site/lib/scripts.ts.
LATIN: dict[str, list[str]] = {
    "latin": ["0020-007E", "00A0-00FF", "0131", "0152-0153", "02C6", "02DA", "02DC", "2010-2015", "2018-201A",
              "201C-201E", "2020-2022", "2026", "2030", "2032-2033", "2039-203A", "2044", "20AC", "2122", "2190-2193",
              "2212", "2215"],
    # Transliteration, and the languages of Europe: Latin Extended-A, modifier letters (the hamza and ayin signs),
    # combining marks and Latin Extended Additional.
    "latin-ext": ["0100-017F", "02B0-02FF", "0300-036F", "1E00-1EFF"],
    # Rarer letters: Latin Extended-B, IPA and Latin Extended-C.
    "latin-more": ["0180-024F", "0250-02AF", "2C60-2C7F"],
}
# The joiners and the marks of direction go with every script that is written from right to left.
RTL_MORE = range(0x200C, 0x2010)


def codepoints(name: str) -> list[int]:
    if name in LATIN:
        return rng(*LATIN[name])
    if name not in SCRIPTS:
        sys.exit(f'site/fonts/sources.json names the subset "{name}": it is no cut of the Latin script and no script of site/lib/scripts.ts')
    out = [cp for a, b in SCRIPTS[name]["ranges"] for cp in range(a, b + 1)]
    return out + (list(RTL_MORE) if SCRIPTS[name]["dir"] == "rtl" else [])


# Letter frequencies of English text, for the average width of a line of text.
FREQ = {" ": 18.0, "e": 10.2, "t": 7.5, "a": 6.5, "o": 6.2, "i": 5.7, "n": 5.7, "s": 5.3, "r": 5.0, "h": 5.0,
        "l": 3.3, "d": 3.3, "u": 2.3, "c": 2.2, "m": 2.0, "f": 2.0, "w": 1.7, "g": 1.6, "p": 1.5, "y": 1.4,
        "b": 1.3, "v": 0.8, "k": 0.6}


def avg_width(font: TTFont) -> float:
    cmap = font.getBestCmap()
    hmtx = font["hmtx"]
    upm = font["head"].unitsPerEm
    total = sum(FREQ.values())
    return sum(hmtx[cmap[ord(ch)]][0] * w for ch, w in FREQ.items()) / total / upm


def check_coverage() -> None:
    missing: list[str] = []
    for face in FACES:
        cmap = TTFont(SRC / face["file"]).getBestCmap()
        gone = sorted({ch for ch in face.get("covers", "") if ord(ch) not in cmap})
        if gone:
            missing.append(f"{face['file']}: {' '.join(gone)}")
    if missing:
        print("COVERAGE FAILED\n" + "\n".join(missing), file=sys.stderr)
        sys.exit(1)


def cut(path: Path, codepoints: list[int], limits: dict | None, keep_all: bool = False) -> tuple[bytes, list[int]]:
    # recalcTimestamp=False: the same input gives the same bytes, so a file name changes only with its content.
    font = TTFont(path, recalcTimestamp=False)
    if limits:
        # Save and read the narrowed font again: the subsetter needs the variation data in its final form.
        narrowed = io.BytesIO()
        instancer.instantiateVariableFont(font, limits).save(narrowed)
        narrowed.seek(0)
        font = TTFont(narrowed, recalcTimestamp=False)
    have = sorted(set(codepoints) & set(font.getBestCmap()))
    options = subset.Options()
    options.flavor = "woff2"
    # Latin keeps the features that text needs. Every other script keeps all of them: Arabic needs them to join, Hebrew to
    # place its points, Javanese to form its clusters.
    options.layout_features = ["*"] if keep_all else ["ccmp", "locl", "mark", "mkmk", "kern", "liga", "clig", "calt", "rlig", "smcp", "c2sc", "frac", "sups"]
    options.name_IDs = [1, 2, 3, 4, 5, 6, 13, 14]
    options.notdef_outline = True
    options.desubroutinize = True
    options.drop_tables += ["DSIG", "FFTM"]
    sub = subset.Subsetter(options)
    sub.populate(unicodes=have)
    sub.subset(font)
    buf = io.BytesIO()
    font.flavor = "woff2"
    font.save(buf)
    return buf.getvalue(), have


def css_range(have: list[int]) -> str:
    """The code points that the file really holds, as CSS ranges."""
    out: list[str] = []
    start = prev = have[0]
    for cp in have[1:] + [None]:  # type: ignore[list-item]
        if cp is not None and cp == prev + 1:
            prev = cp
            continue
        out.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
        if cp is not None:
            start = prev = cp
    return ", ".join(out)


def main() -> int:
    check_coverage()
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob("*.woff2"):
        old.unlink()
    rules: list[str] = []
    report: list[dict] = []
    for face in FACES:
        family, source, weight, style = face["family"], face["file"], face["weight"], face.get("style", "normal")
        limits = {k: tuple(v) if isinstance(v, list) else v for k, v in face["axes"].items()} if face.get("axes") else None
        for name in face["subsets"]:
            data, have = cut(SRC / source, codepoints(name), limits, keep_all=(name not in LATIN))
            if not have:
                continue
            digest = hashlib.sha256(data).hexdigest()[:10]
            slug = family.lower().replace(" ", "-")
            tag = {"400": "regular", "700": "bold"}.get(weight, "var" if " " in weight else weight)
            if style == "italic":
                tag = "italic" if tag == "regular" else f"{tag}-italic"
            file = f"{slug}-{tag}-{name}-{digest}.woff2"
            (OUT / file).write_bytes(data)
            report.append({"family": family, "weight": weight, "style": style, "subset": name, "file": f"text/{file}",
                           "bytes": len(data), "range": css_range(have), **({} if name in LATIN else {"script": name})})
            rules.append(
                f'@font-face {{ font-family: "{family}"; font-style: {style}; font-weight: {weight}; font-display: swap; '
                f'src: url("/assets/fonts/text/{file}") format("woff2"); unicode-range: {css_range(have)}; }}')
    # Fallback faces: the device typeface, scaled so that a line of text is as wide and as tall as in the museum's.
    for face in FACES:
        if not face.get("fallback"):
            continue
        family, (local, path) = face["family"], face["fallback"]
        ours = TTFont(SRC / face["file"])
        if face.get("regular"):
            ours = instancer.instantiateVariableFont(ours, face["regular"])
        if not Path(path).exists():
            print(f"The device typeface {local} is not on this machine; run this tool on a Mac.", file=sys.stderr)
            return 1
        theirs = TTFont(path)
        adjust = avg_width(ours) / avg_width(theirs)
        upm = ours["head"].unitsPerEm
        hhea = ours["hhea"]
        rules.append(
            f'@font-face {{ font-family: "{family} Fallback"; src: local("{local}"); '
            f'size-adjust: {adjust * 100:.2f}%; ascent-override: {hhea.ascent / upm / adjust * 100:.2f}%; '
            f'descent-override: {-hhea.descent / upm / adjust * 100:.2f}%; line-gap-override: {hhea.lineGap / upm / adjust * 100:.2f}%; }}')
    CSS.write_text(
        "/* Made by tools/fonts/subset-text.py. Do not edit by hand. */\n"
        + "\n".join(rules) + "\n", encoding="utf-8")
    (OUT.parent / "fonts.json").write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    for name in sorted({f["licence"] for f in FACES if f.get("licence")}):
        # Unix line ends: one of the licence files comes with Windows line ends.
        (OUT / name).write_bytes((SRC / name).read_bytes().replace(b"\r\n", b"\n"))
    total = sum(r["bytes"] for r in report)
    for r in report:
        print(f'{r["bytes"]:>8}  {r["file"]}')
    print(f"{total:>8}  total, {len(report)} files")
    return 0


if __name__ == "__main__":
    sys.exit(guarded(main))
