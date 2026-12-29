"""Plays steps in an app and prints what is on its screen, without a browser or a phone.

    flodd run APP [OPTION...] [STEP...]
    flodd run tasks 'tap New task' 'type Buy milk' 'key Enter' 'shot out/tasks.png'

Each call starts the app anew, with an empty storage and its own clock, so the same steps give the same screen.
It prints the screen after the last step. A step is one argument:

    tap NAME            hold NAME            set NAME 0.5 (a slider)
    type TEXT           into the focused field; `tap` a field first
    key KEY             Enter, Escape, Back, Backspace, SelectAll, Left, Undo, .. see KEYS in host.py
    scroll NAME 300     moves a list or page by pixels, up with a minus; without NAME the first one
    find NAME           scrolls until it is in sight
    wait 4000           lets time pass, in milliseconds; timers fire only so
    open notes/5        opens an address in the app
    size 844x390        changes the window
    restart             starts the app again with what it saved
    expect TEXT         fails unless a name or text on the screen contains it; `gone TEXT` is the opposite
    shot FILE.png       saves a picture          see    prints the screen here too

NAME is a name as printed, part of one, `#id`, or `X,Y`. A role before it, as in `tap button Delete`, leaves out the
others, and `Delete@2` is the second match.

Options:
    --size WxH          the window, 390x720 by default
    --large             the largest text, `Theme.text_size` 24
    --rects             prints places and sizes
    --net               sends real requests; otherwise the app is offline
    --reply PART=FILE   answers requests whose URL contains PART with a file
    --save NAME         keeps the steps as a test when they work, see `flodd test -h`
"""
import os
import pathlib
import sys

import host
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


def screen(app, rects=False):
    items, depth, out = app.items(), {}, []
    for n, i in enumerate(items):
        depth[n] = depth.get(i.parent, -1) + 1
        # A row says nothing by itself.
        if i.role == "row" and not i.name:
            depth[n] -= 1
            continue
        out.append("  " * depth[n] + line_of(i, rects))
    return "\n".join(out)


def find(app, name, wanted=lambda i: True):
    """The one item that `name` means."""
    items = [i for i in app.items() if wanted(i)]
    base, _, number = name.rpartition("@")
    nth = int(number) if base and number.isdigit() else 0
    text = base if nth else name
    role, _, rest = text.partition(" ")
    if rest and role in host.ROLES and not any(text.lower() in i.name.lower() for i in items):
        items, text = [i for i in items if i.role == role], rest
    if text.startswith("#"):
        found = [i for i in items if i.test_id == text[1:]]
    else:
        low = text.lower()
        # The name of a row starts with its first text.
        found = next(filter(None, ([i for i in items if fits(i.name)] for fits in (
            lambda n: n == text, lambda n: n.lower() == low, lambda n: n.lower().startswith(low + ", "), lambda n: low in n.lower()))), [])
        # A button and the text beside it often share a name.
        found = [i for i in found if i.role in host.CONTROLS] or found
    if nth:
        found = found[nth - 1:nth]
    if len(found) > 1:
        raise Problem(f"{len(found)} match {quote(text)}, add @1, @2, ..:\n" + "\n".join(f"  {line_of(i)}" for i in found[:8]))
    if not found:
        raise Missing(f"nothing on the screen is named {quote(text)}")
    return found[0]


def bring(app, item):
    """Scrolls an item into sight and answers it at its new place."""
    if item.flags & host.AWAY:
        app.act(item.id, host.SHOW)
        app.settle()
        for i in app.items():
            if i.id == item.id:
                return i
    return item


def tap(app, name):
    x, comma, y = name.partition(",")
    if comma and x.strip().isdigit() and y.strip().isdigit():
        app.touch(float(x), float(y))
        return
    i = bring(app, find(app, name))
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


def shows(app, text):
    return any(text in part for i in app.items() for part in (i.name, i.content))


def play(app, step):
    """Carries out one step. Answers the app, which `restart` replaces."""
    word, _, rest = step.strip().partition(" ")
    if word == "tap":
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
            raise Problem("no field is focused, `tap` one first")
        app.type(rest)
    elif word == "key":
        names = {k.lower(): n for n, k in enumerate(host.KEYS)}
        if rest.lower() not in names:
            raise Problem(f"no key {quote(rest)}, there are {', '.join(host.KEYS)}")
        app.event(host.KEY, names[rest.lower()])
    elif word == "scroll":
        name, _, by = rest.rpartition(" ")
        i = scroller(app, name)
        if not i:
            raise Problem("nothing here scrolls")
        app.act(i.id, host.SCROLL, i.value + number(by))
    elif word == "find":
        seek(app, rest)
    elif word == "wait":
        app.settle(number(rest))
    elif word == "open":
        app.visit_address(rest)
    elif word == "size":
        app.resize(*size(rest))
    elif word == "restart":
        app = app.restart()
    elif word in ("expect", "gone"):
        if shows(app, rest) != (word == "expect"):
            raise Missing(f"{quote(rest)} is {'not ' if word == 'expect' else ''}on the screen")
    elif word == "shot":
        path = here(rest)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(app.picture())
        app.told.append(f"saved {rest}")
    elif word == "reply":
        raise Problem("`reply` belongs into a test, see `flodd test -h`; here there is --reply")
    elif word != "see":
        raise Problem(f"no step {quote(word)}, `flodd run -h` lists them")
    app.settle()
    return app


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


def report(app, rects):
    """The screen, what the app did outside of it, and what is wrong with it."""
    print(f"{app.w:.0f}x{app.h:.0f}" + (f" {quote(app.title)}" if app.title else "") + (f" address {quote(app.place)}" if app.place else ""))
    print(screen(app, rects))
    for line in app.told:
        print(f"> {line}")
    app.told.clear()
    for left in sorted({round(at - app.now) for at, _ in app.timers.values()}):
        print(f"> a timer fires in {left} ms, see `wait`")
    for *_, line in app.warnings():
        print(f"! {line}")


def main(args):
    if not args or "-h" in args or "--help" in args:
        print(__doc__.strip())
        return 0
    name, *args = args
    window, large, rects, net, replies, steps, keep = (390.0, 720.0), False, False, False, [], [], ""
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
            elif word.startswith("--"):
                raise Problem(f"no option {word}, see `flodd run -h`")
            else:
                steps.append(word)
        if keep and (large or net):
            raise Problem("a test has text of normal size and no network, so --save goes without --large and --net")
        library = host.build(name, large)
        app = host.App(name, library, *window, net=net, replies=[(part, file.read_bytes()) for part, file in replies])
        for n, step in enumerate(steps):
            try:
                app = play(app, step)
            except Problem as p:
                raise Problem(f"step {n + 1} `{step}`: {p}") from None
            if step.strip() == "see" and n + 1 < len(steps):
                report(app, rects)
                print()
        report(app, rects)
        if keep:
            print(f"> saved {test.save(name, keep, steps, window, replies)}")
    except (Problem, OSError) as p:
        if app and "crashed" not in str(p):
            report(app, rects)
        print(p, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
