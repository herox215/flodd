"""An app that `flodd dev` shows right now, with the same calls as host.App, so that the steps of run.py work in it too. Each request
goes into the app itself, not through the mouse or the keyboard of the system, so a person can go on with their work.

A request is a file: a number of the caller, and then what packages/flodd/drive.blood reads. The answer begins with the same number
and 1 if the app has stopped with an error."""
import base64
import contextlib
import fcntl
import itertools
import json
import struct
import subprocess
import sys
import time

import host
from host import Missing, Problem

sys.path.insert(0, str(host.ROOT / "platform" / "dev"))
import session  # noqa: E402

LOOK, EVENT, ACTION, TYPE, TOUCH, SHOT, STATE, BOXES = range(8)
ANSWER = 5.0  # seconds that a running app has for an answer
MOVING = 3.0  # how long something may move before a step ends anyway
BUILD = 180.0  # the first build of an app, or that of a change


class Near:
    """An app on this computer, or in its browser."""

    def __init__(self, folder, facts):
        self.kind = facts["kind"]
        self.folder = folder / ("asks" if self.kind == "web" else "news")
        self.address = facts.get("address")

    def ask(self, body, gone):
        (self.folder / "answer").unlink(missing_ok=True)
        session.put(self.folder, "ask", body)
        got = session.wait_for(self.folder / "answer", ANSWER, gone)
        if got is None:
            (self.folder / "ask").unlink(missing_ok=True)
        return got

    def silent(self):
        return f"no page shows the app. Open {self.address} in a browser" if self.kind == "web" else "the app does not answer"

    def picture(self, live):
        if self.kind == "terminal":
            raise Problem("an app in a terminal has no picture; `flodd run` can take one")
        if self.kind == "web":
            return live.request(SHOT)
        (self.folder / "shot.png").unlink(missing_ok=True)
        session.put(self.folder, "shoot", b"")
        got = session.wait_for(self.folder / "shot.png", ANSWER)
        if not got:
            raise Problem("the window gave no picture")
        return got


class Phone:
    """An app on a phone or an emulator, in whose own folder only this computer can write, through adb."""

    HOME = "code_cache/flodd"
    ANSWER = 15  # a slow phone may still be opening the app
    OPENING = 1.5  # seconds that a picture waits for the screen to stand still, which it never does in some apps

    def __init__(self, facts):
        self.serial, self.package = facts["serial"], facts["package"]

    def adb(self, *command, check=True):
        run = subprocess.run(["adb", "-s", self.serial, *command], capture_output=True)
        if run.returncode and check:
            raise Problem(f"adb {command[0]}: {(run.stdout + run.stderr).decode(errors='replace').strip()}")
        return run.stdout

    def ask(self, body, gone):
        text = base64.b64encode(body).decode()
        # The app makes the folder when it starts, which it may still be doing.
        steps = (f"mkdir -p {self.HOME} && cd {self.HOME} && rm -f answer && echo {text} | base64 -d > ask-part && mv ask-part ask && "
                 f"while [ ! -f answer ] && [ $SECONDS -lt {self.ANSWER} ]; do sleep 0.02; done; cat answer 2>/dev/null; rm -f ask answer")
        return self.adb("exec-out", f"run-as {self.package} sh -c '{steps}'")

    def silent(self):
        return "the app does not answer. Is it open on the phone, and the screen on?"

    def picture(self, live):
        """Once two in a row are the same: the app answers while the system still fades its window in."""
        end, before = time.monotonic() + self.OPENING, b""
        while True:
            got = self.adb("exec-out", "screencap", "-p")
            if got == before or time.monotonic() > end:
                return got
            before = got

    # What an app saves. While tests run, that of the person lies in KEPT, which also outlives a test that was killed.
    SAVED, KEPT = "files databases shared_prefs", "flodd-kept"

    def restart(self, store):
        self.adb("shell", "am", "force-stop", self.package)
        steps = {
            "test": f"[ -d {self.KEPT} ] || {{ mkdir {self.KEPT}; for i in {self.SAVED}; do [ ! -e $i ] || mv $i {self.KEPT}/; done; }}; rm -rf {self.SAVED}",
            "own": f"[ ! -d {self.KEPT} ] || {{ rm -rf {self.SAVED}; for i in {self.SAVED}; do [ ! -e {self.KEPT}/$i ] || mv {self.KEPT}/$i .; done; rmdir {self.KEPT}; }}",
        }
        if store:
            self.adb("shell", f"run-as {self.package} sh -c '{steps[store]}'")
        self.adb("shell", "am", "start", "-n", f"{self.package}/dev.flodd.FloddActivity")


class Live:
    """The running app. It has the clock of the real world, and does its requests, timers and storage by itself."""

    numbers = itertools.count(int(time.time() * 1000) & 0x7fffffff)
    seen_at = {}  # as in host.App

    def __init__(self, folder, facts):
        self.folder, self.facts, self.kind = folder, facts, facts["kind"]
        self.link = Phone(facts) if self.kind == "android" else Near(folder, facts)
        self.app, self.title, self.place, self.now = facts["app"], "", "", 0.0
        self.timers, self.told, self.clip, self.began = {}, [], "", None

    def gone(self):
        """What is wrong when no answer can come any more, else nothing."""
        try:
            code = session.read(self.folder)["stopped"]
        except (OSError, ValueError):
            return "`flodd dev` has ended, see what it said"
        return f"the app crashed and ended with {code}; its message stands where it was started" if code else ""

    def request(self, kind, id=0, a=0.0, b=0.0, c=0.0, text=b""):
        number = next(self.numbers) & 0xffffffff
        got = self.link.ask(struct.pack("<2IQ3f", number, kind, id, a, b, c) + text, self.gone)
        if not got or len(got) < 8 or struct.unpack_from("<I", got)[0] != number:
            raise Problem(self.gone() or self.link.silent())
        if got[4]:
            raise Problem(f"the app crashed: {got[8:].decode(errors='replace')}")
        return got[8:]

    def use(self, *request, **more):
        """Carries out a request and takes over the screen after it. Answers its bits."""
        raw = self.request(*request, **more)
        bits, moving, self.w, self.h, self.twin_count, count, *sizes = struct.unpack_from("<2I2f5I", raw)
        texts, at = [], 36 + count * 72
        for size in sizes:
            texts.append(raw[at:at + size])
            at += size
        self.moving = bool(moving)
        self.list = host.items_of(memoryview(raw)[36:], count, texts[0])
        self.large = texts[1].decode(errors="replace")
        # The clipboard of the system belongs to the person, so what the steps copy stays here.
        if bits & host.COPY:
            self.clip = texts[2].decode(errors="replace")
        if bits & host.PASTE:
            self.type(self.clip)
        return bits & host.USED

    # The calls of host.App

    def items(self):
        return self.list

    def overflows(self):
        return self.large

    def twins(self):
        return self.twin_count

    def boxes(self):
        return self.request(BOXES)

    def state(self):
        return self.request(STATE)

    def event(self, kind, a=0.0, b=0.0, c=0.0, id=0):
        return self.use(EVENT, kind, float(a), float(b), float(c))

    def act(self, id, kind, value=0.0):
        return self.use(ACTION, id, float(kind), float(value))

    def touch(self, x, y):
        self.use(TOUCH, 0, float(x), float(y))

    def type(self, text):
        self.use(TYPE, text=text.encode())

    def press(self, name):
        names = {k.lower(): n for n, k in enumerate(host.KEYS)}
        if name.lower() not in names:
            raise Problem(f'no key "{name}", there are {", ".join(host.KEYS)}; shortcuts of the app work in `flodd run`')
        self.event(host.KEY, names[name.lower()])

    def settle(self, least=0.0):
        """Goes on until two looks in a row see the same and nothing moves, and at least `least` milliseconds."""
        start = time.monotonic()
        until, late = start + least / 1000, start + least / 1000 + MOVING
        while True:
            before = getattr(self, "list", None)
            self.use(LOOK)
            now = time.monotonic()
            if self.list == before and not self.moving and now >= until or now >= late:
                return
            time.sleep(0.02)

    def picture(self):
        return self.link.picture(self)

    @contextlib.contextmanager
    def turn(self):
        """One after the other, when several agents use the app."""
        with open(self.folder / "turn", "w") as turn:
            fcntl.flock(turn, fcntl.LOCK_EX)
            yield

    def done(self, step):
        """Remembers a step that worked, for `--save`."""
        with open(self.folder / "steps", "a") as file:
            file.write(json.dumps(step) + "\n")

    def all_done(self):
        """The steps since the app was opened."""
        path = self.folder / "steps"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def restart(self, store=""):
        """Opens the app again. `store` is "test" for an empty storage beside that of the person, "own" for theirs, and "" for the
        one that it has."""
        if store:
            (self.folder / "steps").unlink(missing_ok=True)
        if self.kind == "android":
            self.link.restart(store)
        else:
            session.put(self.folder, "restart", store.encode())
            end = time.monotonic() + ANSWER
            while (self.folder / "restart").exists():
                if time.monotonic() > end or self.gone():
                    raise Problem("the app did not start again")
                time.sleep(0.02)
        self.list = None
        return self

    def resize(self, w, h):
        raise Problem("a running app keeps its size; `flodd run --size` takes any")

    def pages(self, widths):
        raise Problem("`page` works in `flodd run`; `shot` takes the window of the running app")

    def hear(self, text):
        raise Problem("a running app hears only its real server; `flodd run` can play one")

    def look_around(self, words):
        raise Problem("a running app follows its real system; `flodd run` can play another")

    def visit_address(self, address):
        raise Problem("a running app opens addresses only from its system; `flodd run` can")


def pick(app, wish):
    """The session to use, and nothing to choose when only one runs."""
    found = [(folder, facts) for folder, facts in session.sessions() if app in ("", facts["app"]) and wish in (None, facts["kind"])]
    if len(found) == 1:
        return found[0]
    if found:
        raise Problem("several apps run, pick one with --on: " + ", ".join(f"{facts['kind']}" + ("" if app else f" ({facts['app']})") for _, facts in found))
    raise Problem(f"no app runs{f' on {wish}' if wish else ''}. Start it with `flodd dev{f' {wish}' if wish and wish != 'web' else ''}` in the background, and leave that running")


def connect(app, wish):
    """The running app, once it has the newest code. Answers it and what is wrong with that code."""
    from dev import Files  # only here, because it needs more of the build

    folder, facts = pick(app, wish)
    files, end = Files(facts["app"], facts["source"] or None), time.monotonic() + BUILD
    while True:
        if facts["digest"] == session.digest(files.stamps(set(facts["kinds"]))):
            break
        if time.monotonic() > end:
            raise Problem("the newest change is not built yet")
        time.sleep(0.05)
        try:
            facts = session.read(folder)
        except (OSError, ValueError):
            raise Problem("`flodd dev` has ended, see what it said") from None
    return Live(folder, facts), facts["trouble"]


def patiently(play, app, step, seconds):
    """Plays a step. What is not on the screen may still come, such as after a request."""
    end = time.monotonic() + seconds
    while True:
        try:
            return play(app, step)
        except Missing:
            if time.monotonic() > end:
                raise
            time.sleep(0.1)
            app.settle()
