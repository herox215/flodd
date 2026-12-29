#!/usr/bin/env python3
"""Checks that fonts with fewer letters, and those of the ready-made first picture, are the same for the letters they have."""
import io
import sys

from fontTools.ttLib import TTFont

import letters
import piece


def shape(fonts, face, glyph):
    return sorted(tuple(dot) for dot in piece.outline(fonts.faces[face], glyph))


def same(all, some, chars):
    big, small = dict(all.chars), dict(some.chars)
    assert set(small) == {ord(c) for c in chars}
    for face in (0, 1):
        pairs = lambda fonts, of: {(a, b): fonts.kerning[face].get((fonts.left[of[a]], fonts.right[of[b]]), 0) for a in small for b in small}
        assert pairs(all, big) == pairs(some, small)
        for char in small:
            assert shape(all, face, big[char]) == shape(some, face, small[char]), chr(char)
            assert all.faces[face][big[char]].advance == some.faces[face][small[char]].advance


def main():
    all = piece.fonts(letters.ALL)
    for languages in (["en"], ["de", "tr"], list(letters.LANGUAGES)):
        wanted = letters.letters_of(languages)
        same(all, letters.fewer(all, wanted), wanted)
    for bold, text in ((0, "Hello, ä Wörld!"), (1, "Tap me")):
        font = TTFont(io.BytesIO(piece.piece(letters.ALL, bold, text)))
        chars = font.getBestCmap()
        assert set(chars) == set(map(ord, text))
        for char, glyph in all.chars:
            if char in chars:
                assert font["hmtx"][chars[char]][0] == all.faces[bold][glyph].advance
                dots = font["glyf"][chars[char]].getCoordinates(font["glyf"])[0]
                assert [tuple(d) for d in dots] == [(d[0], d[1]) for d in piece.outline(all.faces[bold], glyph)]
    print("ok: the fonts with fewer letters")


if __name__ == "__main__":
    sys.exit(main())
