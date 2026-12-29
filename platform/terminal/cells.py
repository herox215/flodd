#!/usr/bin/env python3
"""Writes packages/console/cell_font.blood, the "font" that gives each character the width of its cells: cells.py WIDTHS

WIDTHS is a file with one byte for each character from the space to U+FFFE: 0, 1 or 2 cells, or 9 for none. The test "every character
is as wide as its cells" writes it to $CELLS and tells when Blood's own table changed."""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "platform/fonts"))
from pack import Coder, Fonts, Model, wrapped  # noqa: E402

EM = 1024  # a cell is as high, and half as wide


def main(widths):
    # Glyphs: two cells, also for all characters that are not listed, a mark without a width, and one cell.
    fonts = Fonts(3)
    fonts.outlines = 3
    fonts.sizes = [[EM, EM * 3 // 4, EM // 4]] * 2
    fonts.chars = [[char, 1 + width] for char, width in enumerate(pathlib.Path(widths).read_bytes(), 32) if width < 2]
    for glyphs in fonts.faces:
        for glyph, advance in zip(glyphs, (EM, 0, EM // 2)):
            glyph.advance = advance
    coder = Coder()
    Model(coder).fonts(fonts)
    made = wrapped(coder.done(), "")
    rows = [", ".join(map(str, made[at:at + 32])) for at in range(0, len(made), 32)]
    (ROOT / "packages/console/cell_font.blood").write_text(
        "/// The \"font\" of a terminal: no shapes, and each character has the width of its cells, so the layout measures text as the terminal\n"
        "/// will show it. platform/terminal/cells.py writes this file.\nnamespace console\n\n"
        "pub fn cell_font() -> Vec<u8> {\n    [\n" + "".join(f"        {row},\n" for row in rows).rstrip(",\n") + "\n    ]\n}\n")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
