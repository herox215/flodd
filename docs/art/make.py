"""Draws the pictures of the README: make.py [SCREENSHOT...]. It needs Pillow. Everything is set in cells of a few pixels, in five colours,
with an ordered dither. With screenshots of 780 by 1560 pixels it also draws apps.webp. dev.webp is a recording, not drawn here."""
import math, sys
from pathlib import Path
from PIL import Image, ImageDraw

INK, DEEP, RED, CORAL, PALE = (10, 8, 9), (122, 12, 20), (208, 16, 32), (255, 90, 72), (244, 236, 230)
PALETTE = [INK, DEEP, RED, CORAL, PALE]
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]

# Five by seven cells, a row per string.
FONT = {k: v.split("/") for k, v in {
    "A": ".###./#...#/#...#/#####/#...#/#...#/#...#", "B": "####./#...#/#...#/####./#...#/#...#/####.", "C": ".####/#..../#..../#..../#..../#..../.####",
    "D": "####./.#..#/.#..#/.#..#/.#..#/.#..#/####.", "E": "#####/#..../#..../####./#..../#..../#####", "F": "#####/#..../#..../####./#..../#..../#....",
    "G": ".####/#..../#..../#..##/#...#/#...#/.####", "H": "#...#/#...#/#...#/#####/#...#/#...#/#...#", "I": "###/.#./.#./.#./.#./.#./###",
    "K": "#...#/#..#./#.#../##.../#.#../#..#./#...#", "L": "#..../#..../#..../#..../#..../#..../#####", "M": "#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#",
    "N": "#...#/##..#/##..#/#.#.#/#..##/#..##/#...#", "O": ".###./#...#/#...#/#...#/#...#/#...#/.###.", "P": "####./#...#/#...#/####./#..../#..../#....",
    "R": "####./#...#/#...#/####./#.#../#..#./#...#", "S": ".####/#..../#..../.###./....#/....#/####.", "T": "#####/..#../..#../..#../..#../..#../..#..",
    "U": "#...#/#...#/#...#/#...#/#...#/#...#/.###.", "V": "#...#/#...#/#...#/#...#/.#.#./.#.#./..#..", "W": "#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#",
    "X": "#...#/#...#/.#.#./..#../.#.#./#...#/#...#", "Y": "#...#/#...#/.#.#./..#../..#../..#../..#..", "Z": "#####/....#/...#./..#../.#.../#..../#####",
    "0": ".###./#...#/#..##/#.#.#/##..#/#...#/.###.", "1": "..#../.##../..#../..#../..#../..#../.###.", "2": ".###./#...#/....#/..##./.#.../#..../#####",
    "3": "####./....#/....#/.###./....#/....#/####.", "4": "#...#/#...#/#...#/#####/....#/....#/....#", "5": "#####/#..../####./....#/....#/#...#/.###.",
    "6": ".###./#..../#..../####./#...#/#...#/.###.", "7": "#####/....#/...#./..#../..#../..#../..#..", "8": ".###./#...#/#...#/.###./#...#/#...#/.###.",
    "9": ".###./#...#/#...#/.####/....#/....#/.###.", ".": "./././././#/#", ",": "../../../../.#/.#/#.", " ": "../../../../../../..", "×": "...../...../#...#/.#.#./..#../.#.#./#...#",
}.items()}


def wide(text, size): return sum((len(FONT[c][0]) + 1) * size for c in text) - size


class Sheet:
    """Brightness from 0 to 3 per cell, which becomes INK to CORAL, and cells with a fixed colour over it."""

    def __init__(self, w, h, light): self.w, self.h, self.light, self.fixed = w, h, light, {}

    def cells(self, text, x, y, size):
        for c in text:
            for r, row in enumerate(FONT[c]):
                for k, on in enumerate(row):
                    if on == "#": yield from ((x + k * size + i, y + r * size + j, (r * size + j) / (7 * size)) for i in range(size) for j in range(size))
            x += (len(FONT[c][0]) + 1) * size

    def write(self, text, x, y, size, colour=None, edge=2):
        """Without a colour it runs from CORAL at the top to RED."""
        cells = list(self.cells(text, x, y, size))
        for cx, cy, _ in cells:
            for dx in range(-edge, edge + 1):
                for dy in range(-edge, edge + 1): self.fixed[cx + dx, cy + dy] = 0
        for cx, cy, down in cells: self.fixed[cx, cy] = colour if colour is not None else self.step(cx, cy, 3.15 - 1.3 * down)

    def box(self, x, y, w, h, value):
        for cx in range(x, x + w):
            for cy in range(y, y + h): self.fixed[cx, cy] = self.step(cx, cy, value((cx - x) / max(1, w), (cy - y) / h))

    @staticmethod
    def step(x, y, v): return max(0, min(3, int(v + (BAYER[y % 4][x % 4] + 0.5) / 16)))

    def image(self, cell):
        out = Image.new("P", (self.w, self.h))
        out.putpalette([v for c in PALETTE for v in c])
        out.putdata([self.fixed[x, y] if (x, y) in self.fixed else self.step(x, y, self.light(x, y)) for y in range(self.h) for x in range(self.w)])
        return out.resize((self.w * cell, self.h * cell), Image.NEAREST)


def smooth(a, b, v):
    t = max(0.0, min(1.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


def pool(at, w, h):
    """Rings on a dark liquid that run outwards; `at` goes from 0 to 1 and then starts again without a jump."""
    def light(x, y):
        dx, dy = (x - w * 0.80) / h, (y - h * 0.50) / h * 1.25
        far = math.hypot(dx, dy)
        bent = far + 0.035 * math.sin(3 * math.atan2(dy, dx) + 1) * min(1, far * 2)
        ring = 0.5 + 0.5 * math.sin(2 * math.pi * (bent * 4.2 - at))
        shine = 0.5 - 0.5 * (dx + dy) / (far + 0.05)
        return 3.3 * math.exp(-1.15 * bent) * (0.35 + 0.75 * ring ** 2) * (0.55 + 0.6 * shine) + 0.12 + 0.5 * smooth(0.9, 0.1, far)
    return light


def banner(at):
    w, h = 400, 150
    s = Sheet(w, h, pool(at, w, h))
    s.write("FLODD", 16, 18, 9, edge=3)
    s.write("THE IDEA OF FLUTTER,", 17, 98, 2, 4)
    s.write("IN A FRACTION OF THE SIZE.", 17, 119, 2, 4)
    return s.image(3)


def versus(rows):
    """Bars, Flodd above Flutter: (title, claim, value, value as text, the same of Flutter)."""
    w, h, row, head = 400, 40 + 78 * len(rows), 78, 40
    ours_look, theirs_look = lambda _u, v: 3.3 - 0.9 * v, lambda _u, v: 1.55 - 0.9 * v
    s = Sheet(w, h, lambda x, y: 0.10 + 0.25 * y / h)
    s.box(14, 12, 14, 14, ours_look)
    s.write("FLODD", 34, 12, 2, 3, 0)
    s.box(112, 12, 14, 14, theirs_look)
    s.write("FLUTTER", 132, 12, 2, 2, 0)
    for i, (title, claim, ours, ours_said, theirs, theirs_said) in enumerate(rows):
        y, most = head + i * row, 268
        s.write(title, 14, y, 2, 4, 0)
        s.write(claim, w - 14 - wide(claim, 2), y, 2, 3, 0)
        for k, (value, said, colour) in enumerate([(ours, ours_said, None), (theirs, theirs_said, 2)]):
            long = max(3, round(most * value / max(ours, theirs)))
            top = y + 21 + k * 21
            s.box(14, top, long, 16, ours_look if k == 0 else theirs_look)
            s.write(said, 14 + long + 8, top + 1, 2, 3 if k == 0 else 2, 0)
    return s.image(3)


ROWS = [
    ("ANDROID APP", "78× SMALLER", 0.227, "0.23 MB", 17.8, "17.8 MB"),
    ("WEBSITE", "11× SMALLER", 0.182, "0.18 MB", 2.0, "2.0 MB"),
    ("MEMORY", "2.5× LESS", 41, "41 MB", 101, "101 MB"),
    ("COLD START", "1.3× FASTER", 131, "131 MS", 168, "168 MS"),
]


def apps(files):
    """Screenshots side by side on a glow."""
    w, h, wide_, high, gap = 400, 268, 116, 232, 13
    out = Sheet(w, h, lambda x, y: 2.6 * math.exp(-2.4 * math.hypot((x - w / 2) / w * 1.3, (y - h) / h)) - 0.1).image(3).convert("RGB")
    left = (w - len(files) * wide_ - (len(files) - 1) * gap) // 2
    for i, name in enumerate(files):
        shot = Image.open(name).convert("RGB").resize((wide_ * 3, high * 3), Image.LANCZOS)
        mask = Image.new("L", shot.size)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, shot.width - 1, shot.height - 1), 30, fill=255)
        out.paste(shot, ((left + i * (wide_ + gap)) * 3, (h - high) // 2 * 3), mask)
    return out


if __name__ == "__main__":
    here = Path(__file__).parent
    frames = [banner(i / 8).convert("RGB") for i in range(8)]
    frames[0].save(here / "banner.webp", save_all=True, append_images=frames[1:], duration=150, loop=0, lossless=True, quality=100, method=6)
    versus(ROWS).save(here / "versus.png", optimize=True)
    if sys.argv[1:]: apps(sys.argv[1:]).save(here / "apps.webp", quality=82, method=6)
