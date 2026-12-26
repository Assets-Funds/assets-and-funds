# /// script
# requires-python = ">=3.12"
# dependencies = ["openpyxl>=3.1", "pypdf>=5", "python-docx>=1.1", "python-pptx>=1.0"]
# ///
"""Print the text of a document with its location: page, slide, paragraph, row or line.

Usage: uv run --script .claude/scripts/extract_document.py FILE [--units 3-5] [--find TEXT]

Without options, print an outline (the start of each unit) instead of the whole text.
"""

import argparse
from collections.abc import Iterator
from pathlib import Path

import docx
import openpyxl
import pptx
import pypdf

OUTLINE_WIDTH = 100
MAX_OUTPUT = 40_000


def read_units(path: Path) -> Iterator[tuple[str, str]]:
    """Yield each unit of the document as its location and its text."""
    match path.suffix.lower():
        case ".pdf":
            for number, page in enumerate(pypdf.PdfReader(path).pages, 1):
                yield f"page {number}", page.extract_text()
        case ".docx":
            document = docx.Document(str(path))
            for number, paragraph in enumerate(document.paragraphs, 1):
                yield f"paragraph {number}", paragraph.text
            for number, table in enumerate(document.tables, 1):
                rows = (
                    " | ".join(cell.text for cell in row.cells) for row in table.rows
                )
                yield f"table {number}", "\n".join(rows)
        case ".pptx":
            for number, slide in enumerate(pptx.Presentation(str(path)).slides, 1):
                texts = [s.text_frame.text for s in slide.shapes if s.has_text_frame]
                for shape in slide.shapes:
                    if shape.has_table:
                        texts += [
                            " | ".join(c.text for c in r.cells)
                            for r in shape.table.rows
                        ]
                yield f"slide {number}", "\n".join(texts)
        case ".xlsx" | ".xlsm":
            for sheet in openpyxl.load_workbook(path, read_only=True, data_only=True):
                for number, row in enumerate(sheet.iter_rows(values_only=True), 1):
                    values = " | ".join("" if v is None else str(v) for v in row)
                    yield f"{sheet.title} row {number}", values
        case ".doc" | ".ppt" | ".xls":
            raise SystemExit(
                "Legacy Office format: convert it to docx, pptx or xlsx first."
            )
        case _:
            text = path.read_text(encoding="utf-8", errors="replace")
            for number, line in enumerate(text.splitlines(), 1):
                yield f"line {number}", line


def main() -> None:
    """Parse the arguments and print the requested part of the document."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("file", type=Path)
    parser.add_argument(
        "--units", help="full text of these units, counted from 1: 4 or 3-5"
    )
    parser.add_argument(
        "--find", help="only the lines that contain this text, ignoring case"
    )
    options = parser.parse_args()

    units = [(place, text) for place, text in read_units(options.file) if text.strip()]
    # Positions refer to the printed list, so empty units do not shift the labels.
    if options.units:
        first, _, last = options.units.partition("-")
        units = units[int(first) - 1 : int(last or first)]

    lines: list[str] = []
    for position, (place, text) in enumerate(
        units, int((options.units or "1").split("-")[0])
    ):
        if options.find:
            found = [x for x in text.splitlines() if options.find.lower() in x.lower()]
            lines += [f"#{position} [{place}] {x.strip()}" for x in found]
        elif options.units:
            lines.append(f"#{position} [{place}]\n{text}")
        else:
            lines.append(
                f"#{position} [{place}] {' '.join(text.split())[:OUTLINE_WIDTH]}"
            )
    output = (
        "\n".join(lines) or "No text found (a scanned document needs the Read tool)."
    )
    print(output[:MAX_OUTPUT])
    if len(output) > MAX_OUTPUT:
        print(f"[cut at {MAX_OUTPUT} characters: narrow it with --units or --find]")


if __name__ == "__main__":
    main()
