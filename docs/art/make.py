"""Draws the pictures of the README: make.py BAT_LIGHT.png BAT_DARK.png [SCREENSHOT...]. It needs Pillow and numpy. The two engravings of the
bat come from bat.py and engrave.py; screenshots of phones make apps.webp. dev.webp is a recording, not drawn here."""
import math, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
S = 4                                                       # everything is drawn four times as large and then made smaller
LOOKS = {"light": {"ink": (31, 16, 16), "soft": (112, 88, 84), "red": (143, 15, 27)}, "dark": {"ink": (243, 233, 222), "soft": (176, 156, 148), "red": (240, 104, 86)}}
PAPER, RED = (246, 236, 222), (143, 15, 27)


def font(name, size): return ImageFont.truetype(str(HERE / f"fonts/{name}.ttf"), round(size * S))


class Vine:
    """A stem that curls, with shoots and leaves, as printers cut them."""

    def __init__(self, draw, colour): self.g, self.colour = draw, colour

    def stroke(self, p, w):
        t = np.gradient(p, axis=0); t /= np.linalg.norm(t, axis=1)[:, None] + 1e-9
        n = np.stack([-t[:, 1], t[:, 0]], 1) * np.asarray(w)[:, None] / 2
        self.g.polygon([tuple(q * S) for q in np.vstack([p + n, (p - n)[::-1]])], fill=self.colour)
        return t

    def leaf(self, at, angle, long, turn=1):
        t = np.linspace(0, 1, 24)[:, None]; d = np.array([math.cos(angle), math.sin(angle)]); n = np.array([-d[1], d[0]]) * turn
        self.stroke(at + d * long * t + n * long * .28 * np.sin(t * math.pi * .9) * t, long * .42 * np.sin(math.pi * t[:, 0] ** .75) ** 1.2 + .3)

    def curl(self, at, angle, size, turn, wide, deep=1):
        """A run that winds up into a ball at its end."""
        n = 160; s = np.linspace(0, 1, n); bend = turn * (0.6 + 7.2 * s ** 1.7); step = size * (1 - .80 * s) / n * 3.0
        a = angle + np.cumsum(bend) / n * 1.25; p = np.array(at) + np.cumsum(np.stack([np.cos(a), np.sin(a)], 1) * step[:, None], 0)
        self.stroke(p, wide * (1 - .55 * s)); r = wide * .95; e = p[-1]; self.g.ellipse([*((e - r) * S), *((e + r) * S)], fill=self.colour)
        for k, side in ((.16, -1), (.34, 1), (.50, -1)):
            i = int(k * n); self.leaf(p[i], a[i] - side * turn * -.9, size * .30 * (1 - .5 * k), side * turn)
        if deep: i = int(.26 * n); self.curl(p[i], a[i] - turn * .75, size * .52, -turn, wide * .75, deep - 1)


def sheet(w, h): im = Image.new("RGBA", (w * S, h * S), (0, 0, 0, 0)); return im, ImageDraw.Draw(im)
def save(im, name, scale):
    """Few steps of transparency, and one colour per ink, keep the files small."""
    a = np.asarray(im.resize((round(im.width / S * scale), round(im.height / S * scale)), Image.LANCZOS)).copy()
    a[..., 3] = np.round(a[..., 3] / 255 * 7) * 255 / 7
    inks = np.array([c for look in LOOKS.values() for c in look.values()] + [PAPER]); flat = a[..., :3].reshape(-1, 3).astype(int)
    a[..., :3] = inks[np.argmin(((flat[:, None] - inks[None]) ** 2).sum(-1), 1)].reshape(a.shape[:2] + (3,)); a[a[..., 3] == 0] = 0
    Image.fromarray(a).save(HERE / name, lossless=True, quality=100, method=6)


def header(look, bat):
    c = LOOKS[look]; w, h = 1200, 790; im, g = sheet(w, h)
    mask = Image.open(bat).convert("L"); mask = mask.crop(mask.getbbox()); wide = 960 * S; mask = mask.resize((wide, mask.height * wide // mask.width), Image.LANCZOS)
    im.paste(Image.new("RGBA", mask.size, (*c["red"], 255)), ((w * S - wide) // 2, 6 * S), mask)
    g.text((w / 2 * S, 660 * S), "Flodd", font=font("IMFell", 215), fill=c["ink"], anchor="ms")
    g.text((w / 2 * S, 752 * S), "Apps written in Blood.", font=font("IMFell-Italic", 62), fill=c["ink"], anchor="ms")
    for side in (1, -1): Vine(g, c["red"]).curl((w / 2 + side * 262, 640), 0.15 if side > 0 else math.pi - 0.15, 84, -side, 4.2)
    save(im, f"header-{look}.webp", 1.5)


FACTS = [("78×", "smaller Android app", "0.23 MB, Flutter 17.8 MB"), ("11×", "smaller website", "0.18 MB, Flutter 2.0 MB"), ("2.5×", "less memory", "41 MB, Flutter 101 MB")]


def facts(look):
    c = LOOKS[look]; w, h = 1200, 262; im, g = sheet(w, h)
    for y in (4, h - 10): g.rectangle([0, y * S, w * S, (y + 3) * S], fill=c["ink"])
    for y in (11, h - 14): g.rectangle([0, y * S, w * S, (y + 1) * S], fill=c["ink"])
    for i, (n, what, sizes) in enumerate(FACTS):
        x = (200 + i * 400) * S
        g.text((x, 128 * S), n, font=font("EBGaramond", 122), fill=c["red"], anchor="ms")
        g.text((x, 180 * S), what, font=font("EBGaramond", 42), fill=c["ink"], anchor="ms")
        g.text((x, 222 * S), sizes, font=font("EBGaramond-Italic", 33), fill=c["soft"], anchor="ms")
    save(im, f"facts-{look}.webp", 1.5)


def initial(letter):
    """A woodcut letter between vines, the same on light and dark pages."""
    w = 200; im, g = sheet(w, w); g.rectangle([0, 0, w * S, w * S], fill=RED)
    g.rectangle([7 * S, 7 * S, (w - 7) * S, (w - 7) * S], outline=PAPER, width=2 * S)
    v = Vine(g, PAPER)
    for x, y, a, t in ((16, 100, -1.45, 1), (184, 100, math.pi + 1.45, -1), (16, 100, 1.45, -1), (184, 100, math.pi - 1.45, 1)): v.curl((x, y), a, 58, t, 3.4, 0)
    f = font("IMFell", 190); g.text((w / 2 * S, 166 * S), letter, font=f, fill=PAPER, anchor="ms", stroke_width=9 * S, stroke_fill=RED); g.text((w / 2 * S, 166 * S), letter, font=f, fill=PAPER, anchor="ms")
    save(im, f"initial-{letter.lower()}.webp", 1.5)


def tail(look):
    im, g = sheet(400, 110); v = Vine(g, LOOKS[look]["red"])
    for side in (1, -1): v.curl((200 + side * 12, 56), 0.1 if side > 0 else math.pi - 0.1, 62, -side, 3.2)
    v.g.polygon([(200 * S, 40 * S), (209 * S, 56 * S), (200 * S, 72 * S), (191 * S, 56 * S)], fill=v.colour); save(im, f"tail-{look}.webp", 1.5)


def apps(files):
    """Screenshots side by side, each in a fine frame."""
    w, h, wide = 1200, 740, 350; im = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0)); g = ImageDraw.Draw(im); gap = (w - 3 * wide) // 2
    for i, name in enumerate(files):
        shot = Image.open(name).convert("RGB"); high = round(shot.height * wide / shot.width); x, y = i * (wide + gap) * 2, (h - high)
        m = Image.new("L", (wide * 2, high * 2)); ImageDraw.Draw(m).rounded_rectangle((3, 3, wide * 2 - 4, high * 2 - 4), 64, fill=255)
        g.rounded_rectangle((x, y, x + wide * 2 - 1, y + high * 2 - 1), 66, fill=(*RED, 255)); im.paste(shot.resize((wide * 2, high * 2), Image.LANCZOS), (x, y), m)
    im.resize((w, h), Image.LANCZOS).save(HERE / "apps.webp", quality=84, method=6)


if __name__ == "__main__":
    for look, bat in zip(LOOKS, sys.argv[1:3]): header(look, bat); facts(look); tail(look)
    initial("O")
    if sys.argv[3:]: apps(sys.argv[3:])
