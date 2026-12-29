"""Plays the tests of an app and says which passed.

    flodd test                              # all of them, and the tests written in Blood, `*_tests.blood`
    flodd test NAME...                      # only those named
    flodd test [NAME...] --on PLATFORM      # in the real app that `flodd dev PLATFORM` shows: web, macos, linux, android, terminal

A test is a file tests/NAME.steps beside the app, with a step of `flodd run` in each line:

    # An item is still there after a restart.
    tap New item
    type Milk
    key Enter
    restart
    expect Milk

Lines that start with `#` are for the reader. `reply PART=FILE` answers requests whose URL contains PART with a file, whose path
starts at the test; it stands before all steps. To make a test from steps that work:

    flodd run --save NAME STEP...           # plays the steps and saves them
    flodd use --save NAME [STEP...]         # saves all that was done in the running app since it was opened

Both play the test once more from the start before they save it, and want an `expect` or `gone` in it.

`expect` also takes states: `expect Dark mode is on`, `expect state.dark is true`, see `flodd run -h`.

Each test starts with an app that has saved nothing. Without --on there is no window, no network and no waiting: time jumps to the
next timer when a text is not there yet. With --on the app opens again for each test, with a storage of its own, and at the end with
what the person had saved. There `size` changes nothing, and a test with `reply` or `open` is left out.
"""
import os
import pathlib
import re
import sys

import host
import run
from host import ROOT, Missing, Problem

PATIENCE = 3000.0  # how long a name or a text may take to come, in milliseconds
WINDOW = (390.0, 720.0)
QUIET = ("see", "shot", "page", "state", "why")  # steps that no test needs


def source(app):
    """Where the person keeps the app. A project is built in a copy, see packages/command/stage.blood."""
    return pathlib.Path(os.environ.get("FLODD_SOURCE") or ROOT / "examples" / app)


def files(app):
    return sorted((source(app) / "tests").glob("*.steps"))


def shown(path):
    """A path as the person knows it."""
    base = os.environ.get("FLODD_SOURCE") or ROOT
    return str(path.relative_to(base))


def read(path):
    """The replies of a test, and its steps as (line, step)."""
    replies, steps = [], []
    for number, line in enumerate(path.read_text().split("\n"), 1):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        word, _, rest = line.partition(" ")
        if word != "reply":
            steps.append((number, line))
            continue
        part, _, file = rest.rpartition("=")
        if steps:
            raise Problem(f"{shown(path)}:{number}: `reply` stands before all steps")
        try:
            replies.append((part, (path.parent / file).read_bytes()))
        except OSError as err:
            raise Problem(f"{shown(path)}:{number}: `{line}`: {err.strerror}") from None
    return replies, steps


def patiently(app, step):
    """Plays a step. What is not on the screen may still come with a timer, so time goes on to that."""
    end = app.now + PATIENCE
    while True:
        try:
            return run.play(app, step)
        except Missing:
            due = min((at for at, _ in app.timers.values()), default=end + 1)
            if due > end:
                raise
            app.settle(max(due - app.now, 0.0))


def play(path, start, patient):
    """Plays one test in the app that `start` opens. Answers what went wrong, or nothing, and the screen then."""
    app = None
    try:
        replies, steps = read(path)
        app = start(replies)
        for number, step in steps:
            try:
                app = patient(app, step)
            except Problem as p:
                raise Problem(f"{shown(path)}:{number}: `{step}`: {p}") from None
    except Problem as p:
        why = str(p)
        return why if why.startswith(shown(path)) else f"{shown(path)}: {why}", run.screen(app) if app and "crashed" not in why else ""
    if hasattr(app, "close"):
        app.close()
    return "", ""


def fresh(app, library):
    return lambda replies: host.App(app, library, *WINDOW, replies=replies)


def results(app, library):
    """Plays all tests without a window. Answers (file, what went wrong) for each."""
    return [(shown(path), play(path, fresh(app, library), patiently)[0]) for path in files(app)]


def save(app, name, steps, window=WINDOW, replies=()):
    """Writes a test, once it passes from the start. Answers its file."""
    if not re.fullmatch(r"[\w-]+", name):
        raise Problem(f"a test has a name of letters, digits, - and _, not {run.quote(name)}")
    steps = [s.strip() for s in steps if s.split(" ")[0].strip() not in QUIET]
    if any("\n" in s for s in steps):
        raise Problem("not saved: a step of a test is one line")
    if not any(s.split(" ")[0] in ("expect", "gone") for s in steps):
        raise Problem("not saved: a test needs a step that says what must be on the screen, such as `expect Milk`")
    path = source(app) / "tests" / f"{name}.steps"
    if path.exists():
        raise Problem(f"not saved: {shown(path)} is there already. Change it, delete it or take another name")
    lines = [f"reply {part}={os.path.relpath(file, path.parent)}" for part, file in replies]
    if tuple(window) != WINDOW:
        lines.append(f"size {window[0]:.0f}x{window[1]:.0f}")
    new = not path.parent.exists()
    path.parent.mkdir(exist_ok=True)
    path.write_text("\n".join(lines + steps) + "\n")
    why, seen = play(path, fresh(app, host.build(app)), patiently)
    if why:
        path.unlink()
        if new:
            path.parent.rmdir()
        raise Problem(f"not saved, because the steps do not lead there when the app starts with nothing saved and without a network.\n{why}\n{seen}".rstrip())
    return shown(path)


def live_ones(app, wish, paths):
    """Plays tests in the running app. Answers (file, what went wrong, the screen, why it was left out) one by one."""
    import live

    running, trouble = live.connect(app, wish)
    if trouble:
        raise Problem(f"the app still has older code, because the newest does not compile:\n{trouble}")
    size = lambda step: step.split(" ")[0] == "size"

    def start(replies):
        running.restart("test")
        running.settle()
        return running

    with running.turn():
        try:
            for path in paths:
                try:
                    replies, steps = read(path)
                    words = ["reply"] * bool(replies) + [s.split(" ")[0] for _, s in steps]
                except Problem:
                    words = []  # `play` says it
                alone = next((w for w in words if w in ("reply", "open")), "")
                if alone:
                    yield path, "", "", f"`{alone}` works only without --on"
                    continue
                yield path, *play(path, start, lambda app, step: app if size(step) else live.patiently(run.play, app, step, PATIENCE / 1000)), ""
        finally:
            running.restart("own")


def units(apps):
    """Plays the tests that are written in Blood. Answers what went wrong, or nothing, and how many passed."""
    try:
        said = host.blood("test", *[f"examples/{app}" for app in apps])
    except Problem as p:
        return ("", 0) if "no matching tests" in str(p) else (str(p), 0)
    return "", int(re.search(r"passed=(\d+)", said)[1])


def headless(app, paths):
    library = host.build(app)
    for path in paths:
        yield path, *play(path, fresh(app, library), patiently), ""


def main(args):
    if "-h" in args or "--help" in args:
        print(__doc__.strip())
        return 0
    try:
        wish = None
        if "--on" in args:
            at = args.index("--on")
            if at + 1 == len(args):
                raise Problem("--on needs a platform")
            wish = args[at + 1]
            args = args[:at] + args[at + 2:]
        for word in args:
            if word.startswith("--"):
                raise Problem(f"no option {word}, see `flodd test -h`")
        apps = args[:1] or [p.parent.name for p in sorted((ROOT / "examples").glob("*/tests")) if any(p.glob("*.steps"))]
        names = {pathlib.PurePath(name).name.removesuffix(".steps") for name in args[1:]}
        passed = failed = 0
        if not names and not wish:
            why, done = units(args[:1])
            passed, failed = passed + done, failed + bool(why)
            if done:
                print(f"passed    {done} tests in *_tests.blood")
            if why:
                print(f"FAILED    {why}")
        for app in apps:
            paths = files(app)
            if lost := names - {path.stem for path in paths}:
                raise Problem(f"there is no test {', '.join(sorted(lost))}, only: {', '.join(path.stem for path in paths) or 'none'}")
            paths = [path for path in paths if not names or path.stem in names]
            if not paths:
                continue
            for path, why, seen, left in (live_ones(app, wish, paths) if wish else headless(app, paths)):
                passed, failed = passed + (not why and not left), failed + bool(why)
                print(f"left out  {shown(path)}: {left}" if left else f"FAILED    {why}" if why else f"passed    {shown(path)}", flush=True)
                if seen:
                    print("\n".join("          " + line for line in seen.split("\n")), flush=True)
        if not passed and not failed:
            raise Problem("no test was played. `flodd run --save NAME STEP...` makes one, see `flodd test -h`")
        print(f"{failed} of {passed + failed} failed" if failed else f"ok, {passed} passed")
        return 1 if failed else 0
    except (Problem, OSError) as p:
        print(p, file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
