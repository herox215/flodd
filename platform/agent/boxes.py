"""The boxes that make up the screen: why each has its size and place, and what a person would see is wrong with them.

An app tells them with `App.inspect` of packages/flodd/inspect.blood, which only development builds contain."""
import collections
import json
import re

import host
import overlay
from host import Problem

NO_END = 1e29  # flodd.UNBOUNDED, which a float rounds
SLACK = 0.6  # less than this is rounding
BOXES = ("Row", "Column", "Stack", "Scroll", "Side", "Wrap", "Ratio", "Narrow", "List", "Layer")
# How well text can be read, after WCAG 2.2: contrast of normal and of large letters, and the least side of what is tapped.
READABLE, READABLE_LARGE, LEAST_TOUCH = 4.5, 3.0, 24.0
WIDE = 800.0  # from where on a page is looked at as on a desktop


class Box:
    """One node, with its parent and children, and its numbers under the names of `Seen` in inspect.blood."""

    def __init__(self, seen, all):
        self.__dict__.update(seen)
        self.id = int(self.id)
        self.kind, self.main, self.cross = self.kind.split(".")[1], self.main.split(".")[1], self.cross.split(".")[1]
        self.w, self.h = dim(self.w), dim(self.h)
        self.up = all[self.parent] if self.parent >= 0 else None
        self.children = []
        if self.up:
            self.up.children.append(self)

    @property
    def wide(self):
        return self.rect[2]

    @property
    def high(self):
        return self.rect[3]

    @property
    def seen(self):
        return self.clip[2] > 1 and self.clip[3] > 1

    def below(self):
        """Everything in it, from the back to the front."""
        for child in self.children:
            yield child
            yield from child.below()

    def above(self):
        """What it lies in, from the inside to the window."""
        at = self.up
        while at:
            yield at
            at = at.up


def dim(text):
    """`Dim.Px { 0: 40.0 }`, as Blood shows it, as ("Px", 40.0)."""
    name, _, value = text.removeprefix("Dim.").partition(" {")
    return name, float(value.strip("} ").partition(":")[2]) if value else 0.0


def boxes(app):
    all = []
    for seen in json.loads(app.boxes()):
        all.append(Box(seen, all))
    return all


def px(n):
    return f"{n:.0f}" if abs(n - round(n)) < 0.05 else f"{n:.1f}"


class Lines:
    """Finds the line of the app that made a box."""

    def __init__(self, app):
        self.files = [p.name for p in host.sources(app) if not p.name.startswith("embed") and not p.name.endswith("_tests.blood")]
        self.folder = overlay.package(app)

    def __call__(self, box):
        file, line = divmod(box.source, overlay.LINES)
        return f"{self.folder}/{self.files[file]}:{line}" if line else ""


def shown(box):
    """What a person would call the box."""
    if box.test_id:
        return "#" + box.test_id
    name = box.label or box.text or next((b.label or b.text for b in box.below() if b.label or b.text), "")
    return '"' + (name if len(name) < 60 else name[:57] + "..").replace("\n", " ") + '"' if name else ""


def title(box, line):
    at = line(box)
    return f"{box.kind.lower()} {shown(box)}".rstrip() + f", {px(box.wide)}x{px(box.high)} at {px(box.rect[0])},{px(box.rect[1])}" + (f", {at}" if at else "")


# Why


def weight(box, across):
    """The share of free space that a child of a row (`across`) or column takes, as `weight` of layout.blood says."""
    return box.grow or float((box.w if across else box.h)[0] == "Fill")


def side(box, across, line):
    """Why a box is as wide (`across`) or as high as it is, in one sentence."""
    word, size = ("w", box.wide) if across else ("h", box.high)
    pad = box.pad[0] + box.pad[2] if across else box.pad[1] + box.pad[3]
    kind, value = box.w if across else box.h
    least, most = box.offered[0:2] if across else box.offered[2:4]
    up = box.up
    if not up:
        return "it fills the window"
    along = up.kind == "Row" and across or up.kind in ("Column", "Scroll") and not across
    row = up.kind.lower()
    if kind == "Px" and abs(size - value) < SLACK:
        return f"`{word}: .Px({px(value)})`"
    share = weight(box, across) if along else 0
    if share and most < NO_END and least > most - SLACK:
        all = sum(weight(c, across) for c in up.children)
        return (f"it takes {'all' if all == share else f'{px(share)} of {px(all)} shares'} of what the other children of the {row} leave free"
                f", through `{'grow: ' + px(box.grow) if box.grow else word + ': .Fill'}`" + (f". `{word}: .{kind}` does not count then" if box.grow and kind in ("Px", "Least") else ""))
    if least > 0 and abs(size - least) < SLACK and least > most - SLACK and kind != "Fill":
        why = "`cross: .Stretch` of the " + row if up.cross == "Stretch" and not along else f"its {row}"
        return f"{why} makes it {px(least)}" + (f", although it says `{word}: .Px({px(value)})`" if kind == "Px" else "")
    if kind == "Px":
        return f"it wants `{word}: .Px({px(value)})`, but its {row} has only {px(most)} left"
    inside = "its text" if box.kind == "Text" else "its content"
    if kind == "Fill" and most < NO_END:
        return f"`{word}: .Fill` takes the {px(most)} that its {row} offers"
    if kind == "Least" and abs(size - value) < SLACK:
        return f"`{word}: .Least({px(value)})`, and {inside} needs no more"
    why = f"{inside} needs {px(max(size - pad, 0))}" + (f", and {px(pad)} are padding" if pad else "")
    if kind == "Fill" or box.grow and along:
        ends = next((b for b in box.above() if b.kind == ("Side" if across else "Scroll")), None)
        said = f"`{word}: .Fill`" if kind == "Fill" else f"`grow: {px(box.grow)}`"
        return f"{why}. {said} does nothing here, because {'the scroll around it' if ends else f'its {row}'} has no end in this direction" + (f" ({line(ends)})" if ends and line(ends) else "")
    if across and box.kind == "Text" and any(box.text.encode()[a:b] != line.encode() for (a, b), line in zip(pairs(box.lines), box.text.split("\n"))):
        return f"its text wraps, because its {row} offers no more than {px(most)}"
    if most < NO_END and size > most - SLACK:
        return f"{why}; its {row} offers no more than {px(most)}"
    return why


def place(box):
    """Why it lies where it lies in its parent, in one sentence."""
    up = box.up
    if not up or up.kind not in ("Row", "Column", "Scroll", "Stack"):
        return ""
    across = up.kind == "Row"
    at = up.children.index(box)
    first = "the first" if at == 0 else f"number {at + 1} of {len(up.children)}"
    said = [f"it is {first} in its {up.kind.lower()}" + (f" with `gap: {px(up.gap)}`" if up.gap and at and up.kind != "Stack" else "")]
    if up.main != "Start":
        said.append(f"`main: .{up.main}`")
    if up.cross not in ("Start", "Stretch"):
        said.append(f"`cross: .{up.cross}` ({'height' if across or up.kind == 'Stack' else 'width'})")
    pad = up.pad[0], up.pad[1]
    if any(pad):
        said.append(f"padding {px(pad[0])},{px(pad[1])}")
    return ", ".join(said)


def why(app, item):
    """The box of an item of the screen and all it lies in, each with the reason for its size."""
    all, line = boxes(app), Lines(app.app)
    box = next((b for b in all if b.id == item.id), None)
    if not box:
        raise Problem("its box is not drawn")
    out = [title(box, line), f"  wide: {side(box, True, line)}", f"  high: {side(box, False, line)}"]
    if said := place(box):
        out.append(f"  place: {said}")
    if box.kind == "Text":
        behind = background(all, box)
        out.append(f"  text: size {px(box.size)}{' bold' if box.bold else ''}, {len(box.lines) // 2} line{'s' * (len(box.lines) != 2)}, #{box.color >> 8:06x}"
                   + (f" on #{behind[0]:02x}{behind[1]:02x}{behind[2]:02x}, contrast {contrast(over(box.color, behind), behind):.1f}" if behind else ""))
    out.append("lies in")
    for up in box.above():
        style = [f"{n}: .{v}" for n, v in (("main", up.main), ("cross", up.cross)) if v != "Start"] + ([f"gap: {px(up.gap)}"] if up.gap else [])
        if any(up.pad):
            style.append("pad: " + ",".join(px(p) for p in up.pad))
        out.append(f"  {title(up, line)}" + (f" [{'; '.join(style)}]" if style else "")
                   + ("" if up.kind in ("Stack", "Layer") and not up.up else f"\n    wide: {side(up, True, line)}\n    high: {side(up, False, line)}"))
    return "\n".join(out)


# What looks wrong


def parts(color):
    return color >> 24, color >> 16 & 255, color >> 8 & 255, color & 255


def over(color, behind):
    """A colour laid over an opaque one."""
    *rgb, a = parts(color)
    return tuple(round(c * a / 255 + b * (255 - a) / 255) for c, b in zip(rgb, behind))


def light(rgb):
    r, g, b = (c / 255 / 12.92 if c <= 10 else ((c / 255 + 0.055) / 1.055) ** 2.4 for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(one, other):
    a, b = sorted((light(one), light(other)), reverse=True)
    return (a + 0.05) / (b + 0.05)


def background(all, box):
    """The colour behind the middle of a text, or None when that is a picture or a drawing."""
    x, y = box.clip[0] + box.clip[2] / 2, box.clip[1] + box.clip[3] / 2
    rgb = None
    for b in all:
        cx, cy, cw, ch = b.clip
        if cx <= x < cx + cw and cy <= y < cy + ch:
            if b.kind == "Image":
                rgb = None
            elif b.bg & 255 == 255 or b.bg & 255 and rgb:
                rgb = over(b.bg, rgb or (0, 0, 0))
        if b is box:
            return rgb
    return rgb


def broken(box):
    """A word that a line break cuts in two, or nothing."""
    raw = box.text.encode()
    for (_, to), (start, _) in zip(pairs(box.lines), pairs(box.lines[2:])):
        if to == start and 0 < to < len(raw):
            word = re.search(rb"\S*$", raw[:to])[0] + re.match(rb"\S*", raw[to:])[0]
            text = word.decode(errors="replace")
            # Scripts without spaces break anywhere, and other text behind a hyphen.
            if b"-" not in word and all(ord(c) < 0xe00 or 0x10a0 <= ord(c) < 0x1780 for c in text):
                return text
    return ""


def pairs(numbers):
    return list(zip(numbers[::2], numbers[1::2]))


def decorated(box):
    return box.bg & 255 > 0 or box.border > 0 and box.border_color & 255 > 0


def card(box):
    """The visible card that fills a cell of a row, which may lie in plain boxes."""
    while not decorated(box):
        if len(box.children) != 1 or box.kind not in ("Stack", "Column", "Row"):
            return None
        box = box.children[0]
    return box if sum(b.kind == "Text" for b in box.below()) > 1 else None


def warnings(app):
    """What is wrong on this screen, as (kind, key, name, sentence, line of the app). The key stays when the same thing is wrong again."""
    all, line, items = {b.id: b for b in boxes(app)}, Lines(app.app), app.items()
    found = []
    for said in filter(None, app.overflows().split("\n")):
        name = re.match(r'"(.*)" is ', said, re.S)[1]
        found.append(("wide" if " px too wide" in said else "tall", name, name, said, next((line(b) for b in all.values() if name in (b.test_id, b.label, b.text)), "")))
    before, nameless = "", 0
    for i in items:
        if i.role in host.CONTROLS and not i.name:
            after = f' after "{before}"' if before else ""
            nameless += 1
            found.append(("unnamed", f"{i.role} {nameless}", before, f"{i.role}{after} at {i.x:.0f},{i.y:.0f} has no name", line(all[i.id]) if i.id in all else ""))
        before = i.name or before
    if app.twins():
        found.append(("keys", "", "", "two items of one list have the same key", ""))
    return found + flaws(app)


def flaws(app):
    """What a person would see is wrong, as (kind, key, name, sentence, line of the app). It says nothing when it is not sure."""
    all, line, found = boxes(app), Lines(app.app), []
    lines, idle = {b.id: b for b in all}, {i.id for i in app.items() if i.role in host.CONTROLS and not i.flags & host.TAPS and i.role != "field"}
    told = {i.id for i in app.items()}
    # What lies behind a dialog is not told, and is dim on purpose.
    off = lambda box: any(b.id in idle for b in box.above()) or box.id not in told and not any(b.id in told for b in box.above())
    still = [b for b in all if b.seen and not b.inert and b.alpha == 1 and all_still(b)]

    def add(kind, box, text):
        found.append((kind, shown(box), (box.text or shown(box)).strip('"'), text, line(box)))

    for box in all:
        if box.wide < 1 and box.up and box.up.kind == "Row" and box.up.seen and not box.inert and all_still(box) and (box.w[0] == "Px" and box.w[1] > SLACK or box.text.strip()):
            add("squeezed", box, f"{shown(box)} cannot be seen, because the row has no room left for it")
    for box in still:
        cut = box.kind == "Text" and broken(box)
        if cut:
            add("word", box, f'the word "{cut}" breaks in two, because its text has only {px(box.wide)} px')
        # Text that is on its way in, or that belongs to a switched off button, may be faint.
        if box.kind == "Text" and box.text.strip() and box.color & 255 > 128 and not off(box):
            behind = background(all, box)
            if behind:
                much, large = contrast(over(box.color, behind), behind), box.size >= 24 or box.bold and box.size >= 18.6
                if much < (READABLE_LARGE if large else READABLE) - 0.05:
                    add("faint", box, f"{shown(box)} is hard to read: contrast {much:.1f} of #{box.color >> 8:06x} on #{behind[0]:02x}{behind[1]:02x}{behind[2]:02x}, "
                        f"needed are {READABLE_LARGE if large else READABLE}")
        if box.up and box.up.kind == "Row" and box.w[0] == "Px" and box.wide < box.w[1] - SLACK:
            add("squeezed", box, f"{box.kind.lower()} {shown(box)} is squeezed to {px(box.wide)} of {px(box.w[1])} px".replace("  ", " "))
        # A narrow page at the left of a wide window. In a chat, say, short boxes at one side are meant.
        if box.kind == "Narrow" and box.up and box.up.kind == "Column" and box.up.cross == "Start" and box.rect[0] - box.up.rect[0] < 64 \
                and box.up.wide - box.wide > WIDE / 4 and box.up.wide >= WIDE and box.high > all[0].high / 2:
            add("left", box, f"what `ui.at_most` holds is {px(box.wide)} px wide and sits at the left of {px(box.up.wide)} px")
        if box.kind == "Row" and len(box.children) > 1:
            cards = [c for c in map(card, box.children) if c and c.seen]
            tops = {round(c.rect[1]) for c in cards}
            heights = [c.high for c in cards]
            if len(cards) > 1 and len(tops) == 1 and len({(c.bg, c.radius) for c in cards}) == 1 and max(heights) - min(heights) > SLACK:
                low = min(cards, key=lambda c: c.high)
                grid = any(c.up is not box for c in cards)
                found.append(("uneven", shown(low), shown(low).strip('"'), f"cards side by side are not equally high: {', '.join(f'{shown(c)} {px(c.high)}' for c in cards)}",
                              line(low if grid and box.cross == "Stretch" else box)))
    taps = [i for i in app.items() if i.flags & host.TAPS and not i.flags & host.AWAY and i.role != "row"]
    for i in taps:
        if (i.w < LEAST_TOUCH - SLACK or i.h < LEAST_TOUCH - SLACK) and i.role != "link" and i.id in lines:
            box = lines[i.id]
            squeezed = box.up and box.up.kind == "Row" and box.offered[1] < LEAST_TOUCH and not box.grow
            add("squeezed" if squeezed else "small", box, f'{i.role} "{i.name}" is only {px(i.w)}x{px(i.h)} px large, ' + ("because the row has no more room" if squeezed else "too small for a finger"))
    seen = collections.Counter()
    # One line of the app makes the same mistake in each item of a list.
    same = lambda f: (f[0], f[4] or f[1])
    return [f for f in found if not seen.update([same(f)]) and seen[same(f)] == 1]


def all_still(box):
    return all(not b.inert and b.alpha == 1 for b in box.above())


FIX = {
    "tall": "give the box `h: .Least(..)` or `.Hug` instead of `.Px(..)`, or put its content into `ui.scroll`",
    "wide": "use `ui.wrap` instead of `ui.row`, give the text a line of its own, or `TextStyle.lines` for an ellipsis",
    "unnamed": "call `ui.label(\"..\")` right before it",
    "keys": "give each item of the list its own `ui.key(..)`",
    "crash": "the steps below lead there",
    "word": "make room for it: `grow: 1.0` for a long text beside it, `ui.wrap` instead of `ui.row`, or a smaller size",
    "faint": "take both colours from the theme, such as `th.text` on `th.surface`, or change one of them",
    "squeezed": "give the text beside it `grow: 1.0`, so that it wraps instead",
    "uneven": "`cross: .Stretch` for the row; in a `ui.grid` it is `h: .Fill` for the card",
    "left": "`cross: .Center` for the column around it, or `ui.page`, which does all of it",
    "small": "`h: .Least(flodd.TOUCH)` and some padding",
}
