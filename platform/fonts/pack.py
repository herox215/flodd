#!/usr/bin/env python3
"""Packs the regular and the bold font of an app into one small file:

    platform/fonts/pack.py REGULAR.ttf BOLD.ttf OUT.fonts [NOTICE]

The two should be faces of one family, whose letters have the same points: then the bold one is written as the way from each regular
point to the bold one. Other pairs work and are larger. Kerning stays as it is. tools/font.py first leaves out what an app never shows.
The file begins with a line of text, which NOTICE, such as a copyright, is added to. Behind it is a checksum, and then one long number, written bit by bit
by how likely each bit is (a range coder, as in LZMA). `Model` is the format, and does both ways; packages/flodd/unpack.blood reads it. Needs the Python package fonttools."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "tools"))

VERSION = 1
STEPS = [65536 // (n + 2) for n in range(30)]  # a place learns fast at first


class Coder:
    """Writes bits, or reads them from `source`. `at` is a place that remembers how likely a one is there, as fast and slow averages."""

    def __init__(self, source=None):
        self.source, self.out = source, bytearray()
        self.places = {}
        self.low, self.range = 0, 0xFFFFFFFF
        self.read, self.code = 4, int.from_bytes(source[:4], "big") if source else 0

    def bit(self, at, value=None):
        likely, seen = self.places.get(at, (32768, 0))
        bound = (self.range >> 12) * (likely >> 4 | 1)
        if self.source is not None:
            value = int(self.code < bound)
        if value:
            self.range = bound
        else:
            self.low += bound
            self.code -= bound
            self.range -= bound
        likely += ((65535 if value else 0) - likely) * STEPS[seen] >> 16
        self.places[at] = likely, min(seen + 1, len(STEPS) - 1)
        while self.range < 1 << 24:
            self.range = self.range << 8
            if self.source is None:
                self.out.append(self.low >> 24 & 255) if self.low < 1 << 32 else self.carry()
                self.low = (self.low << 8) & 0xFFFFFFFF
            else:
                self.code = self.code << 8 | (self.source[self.read] if self.read < len(self.source) else 0)
                self.read += 1
        return value

    def carry(self):
        at = len(self.out) - 1
        while self.out[at] == 255:
            self.out[at] = 0
            at -= 1
        self.out[at] += 1
        self.out.append(self.low >> 24 & 255)

    def done(self):
        for _ in range(4):
            self.out.append(self.low >> 24 & 255) if self.low < 1 << 32 else self.carry()
            self.low = (self.low << 8) & 0xFFFFFFFF
        while self.out and self.out[-1] == 0:  # a reader takes zeros behind the end
            self.out.pop()
        return bytes(self.out)



class Glyph:
    """Contours of dots, each [x, y, on the line, the last of its contour], or parts, each [glyph, x, y] of an earlier glyph."""

    def __init__(self):
        self.advance, self.dots, self.parts = 0, [], []


class Fonts:
    def __init__(self, count=0):
        self.outlines = 0  # so many glyphs are outlines, and the ones behind them have parts
        self.chars = []  # [character, glyph], in order
        self.faces = [[Glyph() for _ in range(count)] for _ in range(2)]
        self.sizes = [[0, 0, 0], [0, 0, 0]]  # units in an em, and how far letters go above and below the line, for each face
        self.left, self.right = [0] * count, [0] * count  # the class of each glyph for kerning; 0 has none
        self.kerning = [{}, {}]  # distances by two classes


def side(v):
    return (v > 0) - (v < 0) + 1


def near(v):
    """0 to 5, by how large the number is."""
    return min(5, 1 + abs(v).bit_length()) if v else 0


class Model:
    """What is in the file, in its order. With a coder that reads, the same functions fill in the values instead of writing them."""

    def __init__(self, coder):
        self.bit, self.reads = coder.bit, coder.source is not None

    # Each kind of number has 1024 places: 384 for whether it is 0, 16 for its sign, and the rest for how large it is.
    def count(self, kind, value=0):
        """A number from 0."""
        kind, value, bits, known = kind << 10, value + 1, 1, 1
        while self.bit(kind + 400 + bits, value >> bits != 0):
            bits += 1
        for i in range(bits - 2, -1, -1):
            known = known * 2 + self.bit(kind + 416 + bits * 32 + (known if known < 8 else 8 + i), value >> i & 1)
        return known - 1

    def number(self, kind, value=0, zero=0, sign=0):
        if self.bit((kind << 10) + zero, value == 0):
            return 0
        minus = self.bit((kind << 10) + 384 + sign, value < 0)
        size = self.count(kind, abs(value) - 1) + 1
        return -size if minus else size

    def fonts(self, fonts):
        count = self.count(0, len(fonts.left))
        if self.reads:
            fonts = Fonts(count)
        fonts.outlines = self.count(0, fonts.outlines)
        for sizes in fonts.sizes:
            for i in range(3):
                sizes[i] = self.count(0, sizes[i])
        self.characters(fonts)
        for face, glyphs in enumerate(fonts.faces):
            before = 0
            for at, glyph in enumerate(glyphs):
                before = self.glyph(at, glyph, fonts, face, before)
        self.classes(fonts, fonts.left)
        self.classes(fonts, fonts.right)
        for pairs, thin in ((fonts.kerning[0], None), (fonts.kerning[1], fonts.kerning[0])):
            for a in range(1, max(fonts.left) + 1):
                for b in range(1, max(fonts.right) + 1):
                    value = self.pair(pairs, thin, a, b)
                    if value:
                        pairs[a, b] = value
        return fonts

    def characters(self, fonts):
        """The next character mostly has the next outline or the next glyph with parts."""
        char, following = 0, [1, fonts.outlines]
        for i in range(self.count(0, len(fonts.chars))):
            c, glyph = fonts.chars[i] if not self.reads else (char, 0)
            char += self.count(2, c - char)
            parts = self.bit(2, glyph >= fonts.outlines)
            glyph = following[parts] + self.number(3, glyph - following[parts])
            following[parts] = glyph + 1
            if self.reads:
                fonts.chars.append([char, glyph])
            char += 1

    def glyph(self, at, glyph, fonts, face, before):
        """The bold face is written as the way from the regular one. Answers what the next outline guesses its advance with."""
        thin = fonts.faces[0][at]
        if at >= fonts.outlines:
            for i in range(self.count(4, len(glyph.parts)) if not face else len(thin.parts)):
                part = glyph.parts[i] if not self.reads else [0, 0, 0]
                other, x, y = thin.parts[i] if face else (0, 0, 0)
                if not face:
                    other = self.count(5 + (i > 0), part[0])
                x += self.number(7 + 2 * face, part[1] - x, x == 0)
                y += self.number(8 + 2 * face, part[2] - y, (y if face else x) == 0)
                if self.reads:
                    glyph.parts.append([other, x, y])
            guess = fonts.faces[face][glyph.parts[0][0]].advance
            if face:
                guess += thin.advance - fonts.faces[0][glyph.parts[0][0]].advance
            glyph.advance = guess + self.number(11 + face, glyph.advance - guess)
            return before
        guess = before + thin.advance * face
        glyph.advance = guess + self.number(13 + face, glyph.advance - guess)
        if face and self.bit(3, [d[2:] for d in glyph.dots] == [d[2:] for d in thin.dots]):
            self.bolder(glyph, thin)
        else:
            self.outline(glyph)
        return glyph.advance - thin.advance * face

    def outline(self, glyph):
        ends = [i for i, dot in enumerate(glyph.dots) if dot[3]]
        at = x = y = 0
        for c in range(self.count(15, len(ends))):
            dx = dy = 0
            one = two = 1
            count = self.count(16, ends[c] - at if not self.reads else 0) + 1
            for i in range(count):
                dot = glyph.dots[at] if not self.reads else [0, 0, 0]
                came = side(dx) * 3 + side(dy)
                on = self.bit(4 + one * 2 + two, dot[2])
                kind = 17 + on + one * 2
                dx = self.number(kind, dot[0] - x, came, side(dx))
                dy = self.number(kind + 4, dot[1] - y, came * 2 + (dx == 0), came)
                x, y, two, one, at = x + dx, y + dy, one, on, at + 1
                if self.reads:
                    glyph.dots.append([x, y, on, i == count - 1])

    def bolder(self, glyph, thin):
        """Every dot moved: as far as another one at the same height or in the same column, or about as far as the one before."""
        moved = [0, 0]
        changed = [1, 1]
        for i, (tx, ty, on, ends) in enumerate(thin.dots):
            dot = [0, 0]
            for axis in (0, 1):
                to = thin.dots[i][axis]
                came = to - (thin.dots[i - 1][axis] if i else 0)
                move = glyph.dots[i][axis] - to if not self.reads else 0
                again = next((glyph.dots[j][axis] - to for j in range(i - 1, -1, -1) if thin.dots[j][axis] == to), None) if came else None
                if again is not None and self.bit(8 + axis * 8 + (abs(came) > 40) * 4 + on * 2 + (again == moved[axis]), move == again):
                    move = again
                else:
                    zero = (min(2, abs(came) // 40) * 3 + changed[axis]) * 4 + on * 2 + (came == 0)
                    move = moved[axis] + self.number(25 + axis, move - moved[axis], zero, side(came))
                changed[axis], moved[axis] = side(move - moved[axis]), move
                dot[axis] = to + move
            if self.reads:
                glyph.dots.append([*dot, on, ends])

    def classes(self, fonts, classes):
        """A letter with an accent kerns like the letter."""
        guess = 0
        for at, glyph in enumerate(fonts.faces[0]):
            parts = at >= fonts.outlines
            if parts:
                guess = classes[glyph.parts[0][0]]
            guess = classes[at] = guess + self.number(27 + parts, classes[at] - guess)

    def pair(self, pairs, thin, a, b):
        """Mostly the distance of a class beside this one, or in the bold face the one of the regular face. `thin` has those."""
        value, up, left, corner = (pairs.get(pair, 0) for pair in ((a, b), (a - 1, b), (a, b - 1), (a - 1, b - 1)))
        at, delta = 40, 0
        if thin is None:
            guesses = [up, left, 0]
            how = (left == corner) * 4 + (up == corner) * 2 + (up == left)
        else:
            at, delta = 42, thin.get((a, b), 0)
            as_up, as_left = delta == thin.get((a - 1, b), 0), delta == thin.get((a, b - 1), 0)
            guesses = [up, delta, 0] if as_up else [left, delta, up] if as_left else [delta, up, left]
            how = as_up * 4 + as_left * 2 + (up == thin.get((a - 1, b), 0))
        first, second = guesses[:2]
        at = at * 1024 + (near(first) * 6 + near(second)) * 8 + how
        for i, guess in enumerate(guesses):
            if guess not in guesses[:i] and self.bit(at + i * 288, value == guess):
                return guess
        return delta + self.number(29 + (thin is not None), value - delta, 0, side(first) * 3 + side(second))


def read(paths):
    """The two fonts as the model has them."""
    import font as slim
    from fontTools.ttLib import TTFont

    given = [TTFont(path) for path in paths]
    names, chars = given[0].getGlyphOrder(), given[0].getBestCmap()
    if given[1].getBestCmap() != chars or given[1].getGlyphOrder() != names:
        sys.exit("The two fonts need the same glyphs for the same characters.")
    parts = {name: glyph_parts(given, name) for name in names}
    shown = dict.fromkeys(chars[char] for char in sorted(chars))
    order = list(dict.fromkeys([names[0], *(name for name in names if name not in shown), *shown]))
    order = [name for name in order if not parts[name]] + sorted((name for name in order if parts[name]), key=lambda name: depth(parts, name))
    number = {name: i for i, name in enumerate(order)}
    fonts = Fonts(len(order))
    fonts.outlines = sum(not parts[name] for name in order)
    fonts.chars = [[char, number[chars[char]]] for char in sorted(chars)]
    pairs = [slim.kerning(font) for font in given]
    for classes, flip in ((fonts.left, False), (fonts.right, True)):
        lines = lambda one: tuple(p.get((other, one) if flip else (one, other), 0) for other in order for p in pairs)
        for i, group in enumerate(slim.classes(order, lines), 1):
            for name in group:
                classes[number[name]] = i
    for face, font in enumerate(given):
        for (a, b), distance in pairs[face].items():
            fonts.kerning[face][fonts.left[number[a]], fonts.right[number[b]]] = distance
        fonts.sizes[face] = [font["head"].unitsPerEm, font["hhea"].ascent, -font["hhea"].descent]
        for glyph, name in zip(fonts.faces[face], order):
            glyph.advance = font["hmtx"][name][0]
            if parts[name]:
                glyph.parts = [[number[part.glyphName], part.x, part.y] for part in font["glyf"][name].components]
            else:
                dots, ends, on = font["glyf"][name].getCoordinates(font["glyf"])
                glyph.dots = [[round(x), round(y), on[i] & 1, i in ends] for i, (x, y) in enumerate(dots)]
    return fonts


def glyph_parts(given, name):
    """The glyphs that this one is made of, or nothing when it has to be an outline."""
    shapes = [font["glyf"][name] for font in given]
    if not all(shape.isComposite() and not any(hasattr(part, "transform") or hasattr(part, "firstPt") for part in shape.components) for shape in shapes):
        return []
    parts = [[part.glyphName for part in shape.components] for shape in shapes]
    return parts[0] if parts[0] == parts[1] else []


def depth(parts, name):
    return 1 + max((depth(parts, part) for part in parts[name]), default=0)


def main(regular, bold, out, notice=""):
    fonts, coder = read([regular, bold]), Coder()
    Model(coder).fonts(fonts)
    made = coder.done()
    if plain(Model(Coder(made)).fonts(Fonts())) != plain(fonts):
        sys.exit("The packed fonts differ, do not use them.")
    made = wrapped(made, notice)
    pathlib.Path(out).write_bytes(made)
    print(f"{out}: {len(made)} bytes, {len(fonts.chars)} characters")


def checksum(made):
    """Finds a file that is damaged, was cut short or has another version."""
    sum = VERSION
    for byte in made:
        sum = (sum * 31 + byte) & 0xFFFFFFFF
    return sum


def wrapped(made, notice):
    """The bytes of a file: a line of text, the checksum, and what a coder wrote."""
    return f"Flodd fonts. {notice}\n".encode() + checksum(made).to_bytes(4, "big") + made


def unwrapped(file):
    """What a coder reads of the bytes of a file."""
    return file[file.index(b"\n") + 5:]


def plain(fonts):
    return vars(fonts) | {"faces": [[vars(glyph) for glyph in glyphs] for glyphs in fonts.faces]}


if __name__ == "__main__":
    if len(sys.argv) not in (4, 5):
        sys.exit(__doc__)
    main(*sys.argv[1:])
