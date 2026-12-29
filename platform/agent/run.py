"""Plays steps in an app and prints what is on its screen, without a browser or a phone.

    flodd run APP [OPTION...] [STEP...]
    flodd run tasks 'tap New task' 'type Buy milk' 'key Enter' 'shot out/tasks.png'

Each call starts the app anew, with an empty storage and its own clock, so the same steps give the same screen.
It prints the screen after the last step. A step is one argument:

    tap NAME            hold NAME            set NAME 0.5 (a slider)
    type TEXT           into the focused field; `tap` a field first
    key KEY             Enter, Escape, Back, Backspace, SelectAll, Left, Undo, .. see KEYS in host.py; or a shortcut of the app, as Mod+K
    hear TEXT           the server says it over an open line, see Work.connect
    scroll NAME 300     moves a list or page by pixels, up with a minus; without NAME the first one
    find NAME           scrolls until it is in sight
    wait 4000           lets time pass, in milliseconds, from when the step before started a timer; timers fire only so
    open notes/5        opens an address in the app
    size 844x390        changes the window
    system dark de-AT   what the system says: dark or light, still or moves, text 1.3, a language
    restart             starts the app again with what it saved
    expect TEXT         fails unless a name or text on the screen contains it; `gone TEXT` is the opposite, for whole words
    expect NAME is on   or off, focused, 0.50 (a slider), "Milk" (what a field holds)
    expect state.dark is true          what the app knows, see the step `state`; `items.len`, `items[0].name`
    see                 prints the screen here too
    # WORDS             does nothing; `--save` keeps it as a comment
    state               prints what the app knows, by the names of its struct `State`
    why NAME            explains the size and the place of an element, with the lines of the app that it comes from
    shot FILE.png       saves a picture of the window
    page FILE.png       saves everything that scrolls as one picture, side by side at 320, 390 and 1280 px, or at sizes behind
                        FILE such as `390 1280`

NAME is a name as printed, part of one, `#id`, or `X,Y`. A role before it, as in `tap button Delete`, leaves out the
others, and `Delete@2` is the second match.

What it prints: each step with what it changed, `state` in the app and `+ - ~` on the screen, then the screen, then

    > what the app did outside of its screen
    ! what is wrong, as a person would see it: too large for its box, cards of unequal height, broken words, faint text, .. and the fix

Options:
    --size WxH          the window, 390x720 by default
    --large             the largest text, `Theme.text_size` 24
    --rects             prints places and sizes
    --all               prints a long screen whole, also what is out of sight
    --cost              prints how much work each step was: frames, and the boxes built, laid out and painted in them
    --json              prints everything as one JSON object
    --net               sends real requests; otherwise the app is offline
    --reply PART=FILE   answers requests whose URL contains PART with a file
    --save NAME         keeps the steps as a test when they work, see `flodd test -h`
"""
import collections
import difflib
import json
import os
import pathlib
import re
import sys

import boxes
import host
import state
import test
from host import Missing, Problem


def quote(s):
    return '"' + s.replace("\n", "\\n") + '"'


def line_of(i, rects=False):
    out = [i.role]
    if i.name:
        out.append(quote(i.name))
    if i.test_id:
        out.append("#" + i.test_id)
    if i.role in ("field", "link") and i.content:
        out.append(("= " if i.role == "field" else "to ") + quote(i.content))
    if i.role in ("checkbox", "switch", "choice"):
        out.append("on" if i.flags & host.ON else "off")
    if i.role in ("slider", "progress"):
        out.append(f"{i.value:.2f}")
    if i.role == "list":
        out.append(f"{i.row} rows")
    if i.reach > 0:
        out.append(f"scrolled {i.value:.0f} of {i.reach:.0f}")
    if i.flags & host.FOCUSED:
        out.append("focused")
    if i.flags & host.HOLDS:
        out.append("holds")
    if i.flags & host.AWAY:
        out.append("(out of sight)")
    if rects:
        out.append(f"at {i.x:.0f},{i.y:.0f} {i.w:.0f}x{i.h:.0f}")
    return " ".join(out)


FAR = 15  # so many lines out of sight are printed


def screen(app, rects=False, whole=True):
    items, depth, out = app.items(), {}, []
    away = 0 if whole else sum(bool(i.flags & host.AWAY) for i in items)
    for n, i in enumerate(items):
        depth[n] = depth.get(i.parent, -1) + 1
        # A row says nothing by itself.
        if i.role == "row" and not i.name:
            depth[n] -= 1
            continue
        if away > FAR and i.flags & host.AWAY:
            continue
        out.append("  " * depth[n] + line_of(i, rects))
    if away > FAR:
        out.append(f".. and {away} more out of sight, see --all")
    if whole:
        out += [f"  {quote(b.text.strip() or b.label)} (further away)" for b in far(app)]
    return "\n".join(out)


def bare(text):
    """A name without the quotes around it, as somebody may copy it from the screen."""
    return text[1:-1] if len(text) > 1 and text[0] == text[-1] == '"' else text


def find(app, name, wanted=lambda i: True, scroll=True):
    """The one item that `name` means."""
    items = [i for i in app.items() if wanted(i)]
    base, _, number = name.rpartition("@")
    nth = int(number) if base and number.isdigit() else 0
    text = base if nth else name
    role, _, rest = text.partition(" ")
    if role in host.ROLES and not any(text.lower() in i.name.lower() for i in items):
        items, text = [i for i in items if i.role == role], rest
        if not text and items and not nth:
            nth = len(items) == 1
    # As a warning calls what has no name.
    if after := re.fullmatch(r'(\w+) after "(.*?)"', name):
        before = next((n for n, i in enumerate(items) if i.name == after[2]), None)
        found = [i for i in items[before + 1:] if i.role == after[1]][:1] if before is not None else []
        if found:
            return found[0]
    if not any(text.lower() in i.name.lower() for i in items):
        text = bare(text)
    if text.startswith("#"):
        found = [i for i in items if i.test_id == text[1:]]
    else:
        low = text.lower()
        # The name of a row starts with its first text.
        found = next(filter(None, ([i for i in items if fits(i.name)] for fits in (
            lambda n: n == text, lambda n: n.lower() == low, lambda n: n.lower().startswith(low + ", "), lambda n: n.lower().startswith(low), lambda n: low in n.lower()))), [])
        # A button and the text beside it often share a name.
        found = [i for i in found if i.role in host.CONTROLS] or found
    if nth:
        found = found[nth - 1:nth]
    if len(found) > 1:
        raise Problem(f"{len(found)} match {quote(text)}, add @1, @2, ..:\n" + "\n".join(f"  {line_of(i)}" for i in found[:8]))
    if not found and scroll and reach(app, text):
        return find(app, name, wanted, False)
    if not found:
        raise Missing(f"nothing on the screen is named {quote(text)}{hidden(app, text) or near(items, text)}")
    return found[0]


def far(app):
    """The boxes that a person can scroll to and that lie too far away for a screen reader to be told yet."""
    all, told = boxes.boxes(app), {i.id for i in app.items()}
    dialog = next((i.id for i in reversed(app.items()) if i.role == "dialog"), None)
    names = lambda b: b.text.strip() or b.label or b.test_id
    return [b for b in all if names(b) and b.id not in told and not b.seen and not b.inert and not any(u.inert or u.label and u.id in told for u in b.above())
            and any(u.kind == "Scroll" for u in b.above()) and (dialog is None or any(u.id == dialog for u in b.above()))]


def reach(app, text):
    """Scrolls to what has this name far away. Answers whether there is such a thing."""
    low = text.lower()
    fits = (lambda b: b.test_id == text[1:]) if text.startswith("#") else lambda b: low in (b.label or b.text).lower()
    for b in sorted(filter(fits, far(app)), key=lambda b: (b.label or b.text).lower() != low):
        app.act(b.id, host.SHOW)
        app.settle()
        if any((f"#{i.test_id}" if text.startswith("#") else i.name).lower().find(low) >= 0 for i in app.items()):
            return True
    return False


def hidden(app, text):
    """Why a name that is in the app is not on the screen now."""
    if text and any(text.lower() in (box.text or "").lower() for box in boxes.boxes(app)):
        return ", because it lies behind what is open. Close that first"
    if any(i.role == "list" for i in app.items()):
        return near(app.items(), text) + f". A list has only the rows in sight; `find {text}` scrolls to others"
    return ""


def near(items, text):
    """What somebody may have meant who did not find this name."""
    names = {f"#{i.test_id}" if text.startswith("#") else i.name: i for i in items if (i.test_id if text.startswith("#") else i.name)}
    low = {n.lower(): i for n, i in names.items()}
    close = [low[n] for n in difflib.get_close_matches(text.lower(), low, 3, 0.55)]
    close = close or [i for i in names.values() if i.role in host.CONTROLS][:8]
    return ". There is " + ", ".join(line_of(i) for i in close) if close else ""


def bring(app, item):
    """Scrolls an item into sight, at least its middle, where a finger lands, and answers it at its new place."""
    outside = lambda i: not (0 <= i.x + i.w / 2 < app.w and 0 <= i.y + i.h / 2 < app.h)
    if item.flags & host.AWAY or outside(item):
        app.act(item.id, host.SHOW)
        app.settle()
        item = next((i for i in app.items() if i.id == item.id), item)
        if outside(item):
            raise Problem(f"the middle of {line_of(item)} lies outside the window, and nothing here scrolls it in")
    return item


def tap(app, name):
    x, comma, y = name.partition(",")
    if comma and x.strip().isdigit() and y.strip().isdigit():
        app.touch(float(x), float(y))
        return
    i = bring(app, find(app, name))
    if i.role != "field" and not i.flags & host.TAPS:
        # A field and the text above it often share a name.
        try:
            i = bring(app, find(app, name, lambda i: i.role == "field" or i.flags & host.TAPS, False))
        except Missing:
            pass
    if i.role == "field":
        app.act(i.id, host.FOCUS)
        return
    if not i.flags & host.TAPS:
        raise Problem(f"{line_of(i)} cannot be tapped")
    x, y = i.x + i.w / 2, i.y + i.h / 2
    # Another control can lie in its middle.
    over = [o for o in app.items() if o.id != i.id and o.flags & host.TAPS and o.x <= x < o.x + o.w and o.y <= y < o.y + o.h]
    if over:
        app.act(i.id, host.TAP)
    else:
        app.touch(x, y)


def scroller(app, name=""):
    return find(app, name, lambda i: i.reach > 0) if name else next((i for i in app.items() if i.reach > 0 and i.role in ("list", "scroll")), None)


def seek(app, name):
    """Scrolls the first list or page through until `name` is there."""
    at = scroller(app)
    if at:
        app.act(at.id, host.SCROLL, 0.0)
        app.settle()
    while True:
        try:
            return bring(app, find(app, name))
        except Problem:
            i = next((i for i in app.items() if at and i.id == at.id), None)
            if not i or i.value >= i.reach - 1:
                raise
            app.act(i.id, host.SCROLL, i.value + max(i.h * 0.8, 40.0))
            app.settle()


def shows(app, text, whole=False):
    parts = [part for i in app.items() for part in (i.name, i.content)] + [part for b in far(app) for part in (b.text, b.label)]
    if whole:
        # `$5` is not in `$500`.
        fits = re.compile((r"\b" if text[:1].isalnum() else "") + re.escape(text) + (r"\b" if text[-1:].isalnum() else "")).search
        return any(map(fits, parts))
    return any(text in part for part in parts)


def is_so(app, text):
    """Whether what `expect` wants to be on the screen is there. Raises Missing with what is there instead."""
    if shows(app, text) or shows(app, bare(text)):
        return
    if text.startswith("state."):
        path, _, wanted = text.removeprefix("state.").partition(" ")
        wanted = wanted.removeprefix("is ").removeprefix("= ").strip()
        try:
            got = state.text(state.at(state.read(app.state()), path))
        except KeyError as why:
            raise Problem(why.args[0]) from None
        if not wanted:
            raise Problem(f"say what it should be, as in `expect state.{path} is {got}`")
        some = re.fullmatch(r"\.Some\((.*)\)", got)
        if bare(wanted) not in (bare(got), some and bare(some[1])) and wanted != got.removeprefix("."):
            raise Missing(f"state.{path} is {got}" + (f"; its number of items is `state.{path}.len`" if got.startswith("[") else ""))
        return
    # `Dark mode is on`, or a line as the screen prints it: `switch "Dark mode" on`.
    name, _, wanted = text.rpartition(" is ")
    if not name and (line := re.fullmatch(r'((?:\w+ )?".*?"|\w* ?#\S+|".*?") (?:is )?(.+)', text)):
        name, wanted = line.groups()
    if name:
        i = find(app, name)
        has = line_of(i).removeprefix(i.role).replace(quote(i.name), "", 1).strip()
        words = has.removeprefix("#" + i.test_id).strip()
        value = re.fullmatch(r"[\d.]+", wanted) and i.role in ("slider", "progress")
        if not (wanted == words or wanted in words.split() or bare(wanted) == i.content != "" or value and abs(float(wanted) - i.value) < 0.005):
            raise Missing(f"{line_of(i)} is not {wanted}")
        return
    raise Missing(f"{quote(text)} is not on the screen{near([i for i in app.items() if i.role != 'row'], text) if len(text) > 2 else ''}")


host.App.judge = staticmethod(boxes.warnings)  # for `page`

STEPS = "tap hold set type key scroll find wait open size restart expect gone see state why shot page".split()
# These change nothing.
SOON = 60_000  # ms; a timer for midnight, say, is no news
LOOKS = ("expect", "gone", "see", "state", "why", "shot", "page")


class Before:
    """The app before a step, to say afterwards what the step changed."""

    MOST = 6  # lines of each kind

    def __init__(self, app):
        self.items = {i.id: i for i in app.items() if i.role != "row" or i.name}
        self.built = {box.id for box in boxes.boxes(app)}
        self.state = state.read(app.state())

    def changes(self, app):
        """Lines such as `state count: 0 -> 1`, `+ dialog "New"` and `~ text "0" -> "1"`."""
        new = Before(app)
        out = [f"state {c}" for c in state.changes(self.state, new.state)]
        # An item without a key can take over the place, and so the id, of the one before it. Only what reads differently counts.
        items, note = self.items, []
        opened, closed = [[i for i in a.items.values() if i.role == "dialog" and i.id not in b.items] for a, b in ((new, self), (self, new))]
        if closed and not opened:
            # What lay behind it is told again, but it is not new.
            items = getattr(app, "behind", {}) | items
        lost, found = less(items, new.items), less(new.items, items)
        if opened and not closed:
            app.behind = items
            if any(id in new.built for id in lost):
                note = ["the rest lies behind it"]
        elif closed and not opened:
            lost = {id: i for id, i in lost.items() if id in self.items or id in found}
        # What only came nearer or went further away is no news.
        found = {id: i for id, i in found.items() if id in items or id not in self.built}
        lost = {id: i for id, i in lost.items() if id in new.items or id not in new.built}
        other = [change for id in found if id in lost and (change := difference(lost[id], found[id]))]
        out += cut([f"+ {plain(i)}" for id, i in found.items() if id not in lost]) + cut([f"- {plain(i)}" for id, i in lost.items() if id not in found]) + cut(other)
        return out + note


def less(items, others):
    """Those whose line is not among the others."""
    left = collections.Counter(map(plain, others.values()))
    out = {}
    for id, i in items.items():
        if left[plain(i)]:
            left[plain(i)] -= 1
        else:
            out[id] = i
    return out


def cut(lines):
    more = len(lines) - Before.MOST
    return lines if more < 2 else lines[:Before.MOST] + [f"{lines[0][0]} {more} more"]


def plain(i):
    return line_of(i._replace(flags=i.flags & ~host.AWAY))


def difference(old, new):
    """What became of an item, or nothing. That it lost the focus goes without saying."""
    a, b = plain(old), plain(new)
    if a == b or a == b + " focused":
        return ""
    if (old.role, old.name, old.test_id) != (new.role, new.name, new.test_id):
        return f"~ {a} -> {b.removeprefix(new.role + ' ') if old.role == new.role else b}"
    head = plain(new._replace(content="", flags=0, value=0.0, reach=0.0)).removesuffix(" off").removesuffix(" 0.00")
    if new.role == "field" and old.content != new.content:
        return f"~ {head}: {quote(old.content)} -> {quote(new.content)}"
    a, b = a.removeprefix(head).strip(), b.removeprefix(head).strip()
    return f"~ {head}: {a} -> {b}" if a else f"~ {head}: {b}"


def play(app, step):
    """Carries out one step. Answers the app, which `restart` replaces."""
    word, _, rest = step.strip().partition(" ")
    if word not in LOOKS and word not in ("wait", "expect", "gone"):
        app.began = None
    if word.startswith("#"):
        pass
    elif word == "tap":
        tap(app, rest)
    elif word == "hold":
        i = bring(app, find(app, rest))
        if not app.act(i.id, host.HOLD):
            raise Problem(f"{line_of(i)} does nothing when held")
    elif word == "set":
        name, _, value = rest.rpartition(" ")
        i = bring(app, find(app, name, lambda i: i.role == "slider"))
        app.act(i.id, host.SET, number(value))
    elif word == "type":
        if not any(i.flags & host.FOCUSED for i in app.items()):
            fields = [line_of(i) for i in app.items() if i.role == "field"]
            raise Problem("no field is focused; a tap elsewhere takes the focus away. " + (f"`tap` one first ({', '.join(fields[:4])}), or let the app give it back with `ui.focus`" if fields else "There is none here"))
        app.type(rest)
    elif word == "key":
        app.press(rest)
    elif word == "hear":
        app.hear(rest)
    elif word == "scroll":
        name, _, by = rest.rpartition(" ")
        i = scroller(app, name)
        if not i:
            raise Problem("nothing here scrolls")
        app.act(i.id, host.SCROLL, i.value + number(by))
    elif word == "find":
        seek(app, rest)
    elif word == "wait":
        # From when the step before started a timer, not from when its movements ended.
        app.settle(max(0.0, number(rest) - (app.now - app.began)) if app.began is not None else number(rest))
        app.began = None
    elif word == "open":
        app.visit_address(rest)
    elif word == "size":
        app.resize(*size(rest))
    elif word == "system":
        try:
            app.look_around(rest.split())
        except (ValueError, StopIteration):
            raise Problem(f"`system` takes dark, light, still, moves, `text 1.3` and a language such as de-AT, not {quote(rest)}") from None
    elif word == "restart":
        app = app.restart()
    elif word in ("expect", "gone"):
        if word == "expect":
            is_so(app, rest)
        elif shows(app, bare(rest), True):
            raise Missing(f"{quote(bare(rest))} is on the screen")
    elif word == "shot":
        keep(app, rest, app.picture())
    elif word == "page":
        file, *widths = rest.split()
        keep(app, file, app.pages([number(w) for w in widths] or [320.0, 390.0, 1280.0]))
    elif word == "reply":
        raise Problem("`reply` belongs into a test, see `flodd test -h`; here there is --reply")
    elif word == "why":
        print(boxes.why(app, find(app, rest)))
    elif word == "state":
        print("\n".join(["state"] + state.lines(state.read(app.state()))))
    elif word != "see":
        known = difflib.get_close_matches(word, STEPS, 1)
        raise Problem(f"no step {quote(word)}{f', did you mean `{known[0]}`?' if known else ''} `flodd run -h` lists them")
    app.settle()
    return app


def keep(app, file, picture):
    path = here(file)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(picture)
    app.told.append(f"saved {file}")


def here(file):
    """A path as the caller means it, whose folder is not the one that this runs in."""
    return pathlib.Path(os.environ.get("FLODD_HERE", ""), file)


def number(text):
    try:
        return float(text)
    except ValueError:
        raise Problem(f"{quote(text)} is not a number") from None


def size(text):
    try:
        w, h = text.split("x")
        return float(w), float(h)
    except ValueError:
        raise Problem(f"write a size as 390x720, not {quote(text)}") from None


def report(app, rects, whole=True):
    """The screen, what the app did outside of it, and what is wrong with it."""
    print(f"{app.w:.0f}x{app.h:.0f}" + (f" {quote(app.title)}" if app.title else "") + (f" address {quote(app.place)}" if app.place else ""))
    print(screen(app, rects, whole))
    for line in app.told:
        print(f"> {line}")
    app.told.clear()
    for left in sorted({round(at - (app.now if app.began is None else app.began)) for at, _ in app.timers.values()}):
        if left <= SOON:
            print(f"> a timer fires with `wait {left}`")
    here = boxes.warnings(app)
    known = {(kind, where) for kind, _, _, _, where in here}
    for at, found in [("", here)] + [(f"at {width:.0f} px: ", found) for width, found in app.seen_at.items()]:
        for kind, _, _, line, where in found:
            if at and (kind, where) in known:
                continue
            known.add((kind, where))
            print(f"! {at}{line}" + (f" | {where}" if where else "") + f" | fix: {boxes.FIX[kind]}")
    app.seen_at = {}


def facts(app, steps):
    """Everything as one object, for programs."""
    items = [{"role": i.role, "name": i.name, "id": i.test_id, "parent": None if i.parent == host.NIL else i.parent, "rect": [round(n, 1) for n in (i.x, i.y, i.w, i.h)],
              "in_sight": not i.flags & host.AWAY, "can_tap": bool(i.flags & host.TAPS), "focused": bool(i.flags & host.FOCUSED)}
             | ({"on": bool(i.flags & host.ON)} if i.role in ("checkbox", "switch", "choice") else {})
             | ({"holds": i.content} if i.role == "field" else {"leads_to": i.content} if i.role == "link" else {})
             | ({"value": round(i.value, 3)} if i.role in ("slider", "progress") else {})
             | ({"scrolled": round(i.value), "of": round(i.reach)} if i.reach > 0 else {}) for i in app.items()]
    return {"size": [app.w, app.h], "title": app.title, "address": app.place, "steps": steps, "screen": items, "state": state.read(app.state()), "did": app.told,
            "problems": [{"kind": kind, "what": line, "where": where, "fix": boxes.FIX[kind]} for kind, _, _, line, where in boxes.warnings(app)]}


COSTS = ("frames", "built", "laid_out", "painted", "longest_ms")


def tell(step, changes, cost=None, took=0):
    """Prints a step with what it did."""
    if step.split(" ")[0] in LOOKS:
        return
    print(f"* {step}" + (f" ({took:.0f} ms, a timer runs)" if took else "") + ("" if changes else ": nothing changed"))
    for line in changes:
        print(f"    {line}")
    if cost:
        frames, built, laid, painted, ms = cost
        print(f"    cost {frames} frames, {built} boxes built, {laid} laid out, {painted} painted; the longest took {ms:.2f} ms in this slower build")


def main(args):
    if not args or "-h" in args or "--help" in args:
        print(__doc__.strip())
        return 0
    name, *args = args
    window, large, rects, net, replies, steps, keep = (390.0, 720.0), False, False, False, [], [], ""
    whole, cost, as_json, done = False, False, False, []
    app = None
    try:
        while args:
            word = args.pop(0)
            if word in ("--size", "--reply", "--save"):
                if not args:
                    raise Problem(f"{word} needs a value")
                value = args.pop(0)
                if word == "--size":
                    window = size(value)
                elif word == "--save":
                    keep = value
                else:
                    part, _, file = value.rpartition("=")
                    replies.append((part, here(file)))
            elif word == "--large":
                large = True
            elif word == "--rects":
                rects = True
            elif word == "--net":
                net = True
            elif word == "--all":
                whole = True
            elif word == "--cost":
                cost = True
            elif word == "--json":
                as_json = True
            elif word.startswith("--"):
                raise Problem(f"no option {word}, see `flodd run -h`")
            else:
                steps.append(word)
        if keep and (large or net):
            raise Problem("a test has text of normal size and no network, so --save goes without --large and --net")
        library = host.build(name, large)
        app = host.App(name, library, *window, net=net, replies=[(part, file.read_bytes()) for part, file in replies])
        app.counts = cost
        for n, step in enumerate(steps):
            before, start = Before(app), app.now
            app.cost = [0, 0, 0, 0, 0.0]
            try:
                app = play(app, step)
            except Problem as p:
                raise Problem(f"step {n + 1} `{step}`: {p}") from None
            changes = before.changes(app)
            done.append({"step": step, "changes": changes} | ({"cost": dict(zip(COSTS, app.cost))} if cost else {}))
            if not as_json and not step.startswith("#"):
                # Movements take time too, which matters to a timer.
                tell(step, changes, app.cost if cost else None, max(app.now - start, 0) if app.timers and not step.startswith("wait") else 0)
            if step.strip() == "see" and n + 1 < len(steps):
                report(app, rects, whole)
                print()
        if as_json:
            print(json.dumps(facts(app, done), ensure_ascii=False))
        else:
            report(app, rects, whole or not steps)
        if keep:
            print(f"> saved {test.save(name, keep, steps, window, replies)}")
    except (Problem, OSError) as p:
        if as_json:
            print(json.dumps({"error": str(p), "steps": done} | (facts(app, done) if app and "crashed" not in str(p) else {}), ensure_ascii=False))
        elif app and "crashed" not in str(p):
            report(app, rects, whole)
        print(p, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
