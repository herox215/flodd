"""Makes TrueType files with a few letters out of the packed fonts, for the ready-made first picture of a website: a browser shows it
in the font of the app before anything else is there. Needs only Python.

    python3 platform/fonts/piece.py FILE.fonts    prints the units in an em, and how far letters go above and below the line
"""
import functools
import pathlib
import struct
import sys

from pack import Coder, Fonts, Model, unwrapped

HEAD = [1, 0, 0, 0, 0, 0, 0x5F0F, 0x3CF5, 3]  # ends with the flags


@functools.cache
def fonts(path):
    return Model(Coder(unwrapped(pathlib.Path(path).read_bytes()))).fonts(Fonts())


def shorts(*values):
    return struct.pack(f">{len(values)}H", *(value & 0xFFFF for value in values))


def piece(path, bold, letters):
    """A font with the characters of `letters` that the app's font has."""
    all = fonts(path)
    glyphs = all.faces[bold]
    chars = [(char, glyph) for char, glyph in all.chars if chr(char) in letters]
    kept = sorted({0, *(glyph for _, glyph in chars)})
    outlines = [outline(glyphs, glyph) for glyph in kept]
    place = {glyph: i for i, glyph in enumerate(kept)}
    units, ascent, descent = all.sizes[bold]
    xs, ys = ([dot[axis] for dots in outlines for dot in dots] or [0] for axis in (0, 1))
    box = min(xs), min(ys), max(xs), max(ys)
    glyf, loca, hmtx = b"", [0], b""
    for glyph, dots in zip(kept, outlines):
        shape = drawn(dots)
        glyf += shape + bytes(-len(shape) % 4)
        loca.append(len(glyf))
        hmtx += shorts(glyphs[glyph].advance, min((dot[0] for dot in dots), default=0))
    widest = max(glyphs[glyph].advance for glyph in kept)
    tables = {
        "GPOS": kerning(all, bold, kept),
        "OS/2": shorts(4, widest, 700 if bold else 400, 5, *[0] * 27, 0x20 if bold else 0x40, *(chars[at][0] if chars else 0 for at in (0, -1)),
                       ascent, -descent, 0, ascent, descent, *[0] * 7, 32, 0),
        "cmap": characters([(char, place[glyph]) for char, glyph in chars]),
        "glyf": glyf,
        "head": shorts(*HEAD, units, *[0] * 8, *box, bold, 6, 2, 1, 0),
        "hhea": shorts(1, 0, ascent, -descent, 0, widest, *[0] * 11, len(kept)),
        "hmtx": hmtx,
        "loca": struct.pack(f">{len(loca)}I", *loca),
        "maxp": shorts(1, 0, len(kept), max(map(len, outlines)), max(sum(dot[3] for dot in dots) for dots in outlines), 0, 0, 1, *[0] * 8),
        "name": shorts(0, 0, 6),
        "post": shorts(3, *[0] * 15),
    }
    return file(tables)


def outline(glyphs, glyph, x=0, y=0):
    """The dots of a glyph, with those of its parts."""
    return [(dx + x, dy + y, on, ends) for dx, dy, on, ends in glyphs[glyph].dots] + [
        dot for other, px, py in glyphs[glyph].parts for dot in outline(glyphs, other, x + px, y + py)]


def drawn(dots):
    if not dots:
        return b""
    ends = [i for i, dot in enumerate(dots) if dot[3]]
    box = [pick(dot[axis] for dot in dots) for pick in (min, max) for axis in (0, 1)]
    flags, steps = bytearray(), [b"", b""]
    last = 0, 0
    for dot in dots:
        flag = int(bool(dot[2]))
        for axis in (0, 1):
            step = dot[axis] - last[axis]
            if step == 0:
                flag |= 16 << axis
            elif abs(step) < 256:
                flag |= 2 << axis | (step > 0) * (16 << axis)
                steps[axis] += bytes([abs(step)])
            else:
                steps[axis] += shorts(step)
        flags.append(flag)
        last = dot
    return shorts(len(ends), *box, *ends, 0) + flags + steps[0] + steps[1]


def halves(count):
    """What a search in a table of `count` entries starts with: the power of two below it and its logarithm."""
    log = count.bit_length() - 1
    return 1 << log, log


def characters(chars):
    """A run for characters in a row whose glyphs are in a row too."""
    runs = []
    for char, glyph in chars:
        if runs and char == runs[-1][1] + 1 and glyph == runs[-1][2] + char - runs[-1][0]:
            runs[-1][1] = char
        else:
            runs.append([char, char, glyph])
    runs.append([65535, 65535, 0])
    power, log = halves(len(runs))
    return shorts(0, 1, 3, 1, 0, 12, 4, 16 + 8 * len(runs), 0, 2 * len(runs), 2 * power, log, 2 * (len(runs) - power),
                  *(run[1] for run in runs), 0, *(run[0] for run in runs), *(run[2] - run[0] for run in runs), *[0] * len(runs))


def kerning(all, bold, kept):
    """One table of classes for all scripts, which has every glyph."""
    left, right = (sorted({0, *(classes[glyph] for glyph in kept)}) for classes in (all.left, all.right))
    first = 16 + 2 * len(left) * len(right)
    second = first + 6 + 2 * len(kept)
    return shorts(
        1, 0, 10, 30, 44,
        1, 0x4446, 0x4C54, 8, 4, 0, 0, 0xFFFF, 1, 0,  # DFLT
        1, 0x6B65, 0x726E, 8, 0, 1, 0,  # kern
        1, 4, 2, 0, 1, 8,
        2, second + 6 + 2 * len(kept), 4, 0, first, second, len(left), len(right),
        *(all.kerning[bold].get((a, b), 0) for a in left for b in right),
        1, 0, len(kept), *(left.index(all.left[glyph]) for glyph in kept), 1, 0, len(kept), *(right.index(all.right[glyph]) for glyph in kept),
        2, 1, 0, len(kept) - 1, 0)


def file(tables):
    power, log = halves(len(tables))
    out = shorts(1, 0, len(tables), 16 * power, log, 16 * (len(tables) - power))
    at, bodies = len(out) + 16 * len(tables), b""
    for tag, body in sorted(tables.items()):
        out += tag.encode() + struct.pack(">III", 0, at + len(bodies), len(body))
        bodies += body + bytes(-len(body) % 4)
    return out + bodies


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    print(*fonts(sys.argv[1]).sizes[0])
