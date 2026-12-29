"""An app without a window: it runs in this process, with a clock and a storage that only exist here, so the same
steps always lead to the same screen."""
import collections
import ctypes
import datetime
import os
import pathlib
import re
import shutil
import struct
import subprocess
import sys
import urllib.error
import urllib.request
import zlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "out" / "agent"
sys.path.insert(0, str(ROOT / "platform"))
import overlay  # noqa: E402
from database import Database  # noqa: E402

# The numbers of packages/flodd/embed.blood, embed_work.blood and reader.blood.
DOWN, UP, WHEEL, KEY, RESIZE = 1, 3, 5, 6, 7
KEYS = ("Backspace Delete Left Right Home End Enter Escape Back SelectAll Copy Cut Paste WordLeft WordRight "
        "Up Down Top Bottom Undo Redo").split()
USED, COPY, PASTE = 1, 2, 4
# When an app starts here, a Wednesday.
START = datetime.datetime(2026, 1, 7, 9, 0)
ANIMATING, AGAIN = 2, 64
FETCH, TIMER, LOAD, SAVE, REMOVE, FORGET, DECODE = range(1, 8)
OPEN, ADDRESS, VISIT, TEXTS, SHARE, FILE, PHOTO, NOTE, QUERY, CHANGE, PLACE, SCAN, NOW = range(10, 23)
DONE, OFFLINE, MISSING, REFUSED = 0, 1, 3, 5
TAP, SET, SCROLL, SHOW, FOCUS, HOLD = range(1, 7)
ROLES = ("auto hidden text heading status button checkbox switch choice slider progress field image group scroll list "
         "row dialog link").split()
ON, TAPS, FOCUSED, AWAY, LINES, HOLDS = 1, 2, 4, 8, 16, 32
NIL = 0xffffffff
CONTROLS = {"button", "checkbox", "switch", "choice", "slider", "field", "link"}

FRAME = 16.0  # milliseconds
PATIENCE = 3000.0  # how long something may move before a step ends anyway
LARGE = 24.0  # Theme.text_size of a build with large text


# Where the installer puts it, for a shell that does not know yet.
os.environ["PATH"] += os.pathsep + str(pathlib.Path.home() / ".blood" / "bin")


class Problem(Exception):
    """Something the caller did or the app did, in one line."""


class Missing(Problem):
    """Something is not on the screen. In a running app it can still come."""


Item = collections.namedtuple("Item", "id role flags parent x y w h value reach name content row test_id")


def blood(*command, cwd=ROOT):
    """Runs the compiler, and raises Problem with what it says when that fails."""
    if not shutil.which("blood"):
        raise Problem("blood is not installed, see https://blood-lang.org")
    run = subprocess.run(["blood", *command], cwd=cwd, env={**os.environ, "NO_COLOR": "1"}, capture_output=True, text=True)
    said = (run.stdout + run.stderr).strip()
    if run.returncode:
        raise Problem(said)
    return said


def change(large):
    """What differs in the copy of the sources that is built here."""
    def apply(app, files):
        # With every part, so that a missing one does not look like a crash. `check` compares them.
        embed = overlay.package(app) / "embed.blood"
        files[embed] = files[embed].replace(b", ..flodd.Parts.none() }", b" }")
        if large:
            path = pathlib.Path("packages/flodd/widgets.blood")
            old = b"    text_size: f32 = 16.0\n"
            if files[path].count(old) != 1:
                raise SystemExit("platform/agent/host.py: Theme.text_size has moved")
            files[path] = files[path].replace(old, f"    text_size: f32 = {LARGE}\n".encode())
    return apply


def build(app, large=False):
    """A library with the app and the calls of a development build."""
    name = app + ("-large" if large else "")
    folder = OUT / name
    library = OUT / f"{name}.so"
    overlay.lay(app, folder, [ROOT / "platform" / "dev" / "embed_dev.blood"], change(large))
    # A new file each time: a process may still have the old one.
    fresh = OUT / f"{name}.{os.getpid()}.so"
    try:
        blood("build", app, "--dev", "--emit", "cdylib", "-o", str(fresh), cwd=folder)
        fresh.replace(library)
    except Problem as p:
        # The copy has the same lines as the sources.
        raise Problem(str(p).replace(f"{folder}/", "")) from None
    return library


def sources(app):
    return sorted((ROOT / overlay.package(app)).glob("*.blood"))


def pictures(app):
    """The files of assets/ that the app names, as the Android build packs them."""
    text = "".join(p.read_text() for p in sources(app))
    return [p for p in sorted((ROOT / "assets").iterdir()) if p.suffix in (".png", ".jpg", ".webp", ".gif") and p.name in text]


def data(raw):
    return ctypes.c_char_p(raw), ctypes.c_size_t(len(raw))


def items_of(entries, count, text):
    """The list that flodd.embed.Host.semantics describes."""
    found = []
    for i in range(count):
        low, high, role, flags, parent, x, y, w, h, value, reach, *at = struct.unpack_from("<5I6f7I", entries, i * 72)
        cut = [text[a:a + n].decode(errors="replace") for a, n in (at[0:2], at[2:4], at[5:7])]
        found.append(Item(low | high << 32, ROLES[role], flags, parent, x, y, w, h, value, reach, cut[0], cut[1], at[4], cut[2]))
    return found


class App:
    """One run of an app. `replies` are pairs of a part of a URL and the body to answer with."""

    decoder = None

    def __init__(self, app, library, w=390.0, h=720.0, address="", store=None, databases=None, net=False, replies=()):
        self.app, self.library, self.w, self.h, self.address = app, library, w, h, address
        self.store = {} if store is None else store
        self.databases = collections.defaultdict(Database) if databases is None else databases
        self.net, self.replies = net, replies
        self.now, self.clip, self.title, self.place = 0.0, "", "", address
        self.timers, self.told, self.pictures = {}, [], []
        self.visit = None
        self.lib = ctypes.CDLL(str(library))
        self.lib.blood_last_trap_msg.restype = ctypes.c_char_p
        fonts = [(ROOT / "assets" / f"WorkSans-{n}.ttf").read_bytes() for n in ("Regular", "Bold")]
        self.handle = 0
        self.handle = self.call("fl_open", w, h, 1.0, *data(fonts[0]), *data(fonts[1]), answer=ctypes.c_uint64)
        if not self.handle:
            raise Problem(f"{app} does not open")
        for p in pictures(app):
            self.do("fl_picture", *data(p.name.encode()), *data(p.read_bytes()))
        self.settle()

    def close(self):
        self.do("fl_close")

    def call(self, name, *args, answer=ctypes.c_uint32):
        function = getattr(self.lib, name)
        function.restype = answer
        got = function(*(ctypes.c_float(a) if isinstance(a, float) else a for a in args))
        if self.lib.blood_last_trap_code():
            raise Problem(f"the app crashed: {self.lib.blood_last_trap_msg().decode()}")
        return got

    def do(self, name, *args, answer=ctypes.c_uint32):
        return self.call(name, ctypes.c_uint64(self.handle), *args, answer=answer)

    def read(self, name, *before, after=()):
        """Bytes from a call that answers their length and copies them when they fit."""
        size = 4096
        while True:
            room = ctypes.create_string_buffer(size)
            need = self.do(name, *before, room, ctypes.c_size_t(size), *after, answer=ctypes.c_uint64)
            if need <= size:
                return room.raw[:need]
            size = need

    # Input

    def event(self, kind, a=0.0, b=0.0, c=0.0, id=0):
        bits = self.do("fl_event", kind, id, float(a), float(b), float(c), ctypes.c_double(self.now))
        if bits & COPY:
            self.clip = self.read("fl_copied").decode()
        if bits & PASTE:
            self.type(self.clip)
        return bits & USED

    def act(self, id, kind, value=0.0):
        return self.do("fl_action", ctypes.c_uint64(id), kind, float(value)) & USED

    def type(self, text):
        self.do("fl_text", *data(text.encode()))

    def resize(self, w, h):
        self.w, self.h = w, h
        self.event(RESIZE, w, h, 1.0)

    def touch(self, x, y):
        self.event(DOWN, x, y)
        self.now += FRAME
        self.event(UP, x, y)

    def visit_address(self, address):
        self.place = address
        if self.visit is None:
            raise Problem("the app does not listen for addresses, see Work.visit")
        order, self.visit = self.visit, None
        self.answer(order, DONE, body=address.encode())

    # Time

    def frame(self, pixels=None):
        damage = (ctypes.c_int32 * 4)()
        size = len(pixels) if pixels else 0
        return self.do("fl_frame", ctypes.c_double(self.now), pixels, ctypes.c_size_t(size), damage, ctypes.c_size_t(4))

    def settle(self, least=0.0):
        """Goes on until nothing moves, and at least `least` milliseconds."""
        until, late = self.now + least, self.now + least + PATIENCE
        while True:
            self.work()
            bits = self.frame()
            self.work()
            if bits & AGAIN:
                continue
            moving = bits & ANIMATING
            if not moving and self.now >= until or self.now >= late:
                return
            step = self.now + FRAME
            if not moving:
                # Nothing happens before the next timer.
                step = max(self.now, min([until] + [at for at, _ in self.timers.values()]))
                step = step if step > self.now else self.now + 1.0
            self.now = step

    def work(self):
        """Carries out what the app ordered and what is due."""
        for _ in range(1000):
            due = [(at, id) for id, (at, _) in self.timers.items() if at <= self.now]
            if due:
                id = min(due)[1]
                del self.timers[id]
                self.answer(id, DONE)
            raw = self.read("fl_work")
            if raw:
                self.carry_out(raw)
            elif not due:
                return
        raise Problem("the app orders work without an end")

    def answer(self, id, code, head=b"", body=b""):
        self.do("fl_answer", id, code, *data(head), *data(body))

    def carry_out(self, raw):
        kind, id, ms = struct.unpack_from("<3I", raw)
        parts, at = [], 12
        for _ in range(3):
            size, = struct.unpack_from("<I", raw, at)
            parts.append(raw[at + 4:at + 4 + size])
            at += 4 + size
        name, head, body = parts[0].decode(), parts[1].decode(), parts[2]
        if kind == FETCH:
            self.fetch(id, ms, name, head, body)
        elif kind == TIMER:
            self.timers[id] = (self.now + ms, ms)
        elif kind == LOAD:
            self.answer(id, DONE if name in self.store else MISSING, body=self.store.get(name, b""))
        elif kind == SAVE:
            self.store[name] = body
            self.answer(id, DONE)
        elif kind == REMOVE:
            self.store.pop(name, None)
            self.answer(id, DONE)
        elif kind == FORGET:
            self.timers.pop(id, None)
        elif kind == DECODE:
            self.pictures.append((id, ms, *struct.unpack("<2I", body)))
        elif kind == OPEN:
            self.told.append(f"opened {name}")
        elif kind == ADDRESS:
            self.place, self.title = name, head
        elif kind == VISIT:
            self.visit = id
            if self.address is not None:
                address, self.address = self.address, None
                self.visit_address(address)
        elif kind in (QUERY, CHANGE):
            code, found, why = self.databases[name].order(parts[1], kind == CHANGE, ms, body)
            if code:
                self.told.append(f"the database {name} refused: {why}")
            self.answer(id, code, body=found)
        elif kind == NOW:
            t = START + datetime.timedelta(milliseconds=self.now)
            self.answer(id, DONE, body=f"{t.year} {t.month} {t.day} {t.hour} {t.minute}".encode())
        elif kind in (SHARE, FILE, PHOTO, NOTE, PLACE, SCAN):
            what = {SHARE: "share", FILE: "share a file", PHOTO: "take a photo", NOTE: "notify", PLACE: "tell the place", SCAN: "scan a code"}[kind]
            self.told.append(f"asked to {what}: refused, this host has no device")
            self.answer(id, REFUSED)

    def fetch(self, id, ms, url, head, body):
        method, *lines = head.split("\n")
        for part, reply in self.replies:
            if part in url:
                self.told.append(f"{method} {url}: 200 from --reply")
                return self.answer(id, 200, body=reply)
        if not self.net or not url.startswith(("http://", "https://")):
            self.told.append(f"{method} {url}: offline, use --net or --reply")
            return self.answer(id, OFFLINE)
        ask = urllib.request.Request(url, data=body or None, method=method, headers=dict(line.split(": ", 1) for line in lines if line))
        try:
            with urllib.request.urlopen(ask, timeout=max(ms, 1) / 1000) as r:
                code, heads, got = r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            code, heads, got = e.code, e.headers, e.read()
        except OSError as e:
            self.told.append(f"{method} {url}: {e}")
            return self.answer(id, OFFLINE)
        self.told.append(f"{method} {url}: {code}, {len(got)} bytes")
        self.answer(id, code, "\n".join(f"{k}: {v}" for k, v in heads.items()).encode(), got)

    # Output

    def items(self):
        """What a screen reader is told. Building the list can need another frame."""
        info = (ctypes.c_uint32 * 2)()
        words, text = 18 * 512, 1 << 16
        while True:
            entries, room = (ctypes.c_uint32 * words)(), ctypes.create_string_buffer(text)
            got = self.do("fl_semantics", entries, ctypes.c_size_t(words), room, ctypes.c_size_t(text), info, ctypes.c_size_t(2))
            if got == 1:
                break
            if got == 0:  # the same as last time
                return self.last
            words, text = max(words, info[0] * 18), max(text, info[1])
        self.last = items_of(memoryview(entries).cast("B"), info[0], room.raw)
        return self.last

    def overflows(self):
        return self.read("fl_dev_overflows").decode()

    def twins(self):
        return self.do("fl_dev_twins")

    def restart(self):
        """The app from the start, with what it saved."""
        self.close()
        new = App(self.app, self.library, self.w, self.h, store=self.store, databases=self.databases, net=self.net, replies=self.replies)
        new.told = self.told
        return new

    def warnings(self):
        """What is wrong on this screen, as (kind, key, name, sentence). The key stays when the same thing is wrong again."""
        found = [("wide" if " px too wide" in line else "tall", *[re.match(r'"(.*)" is ', line, re.S)[1]] * 2, line) for line in self.overflows().split("\n") if line]
        before, nameless = "", 0
        for i in self.items():
            if i.role in CONTROLS and not i.name:
                where = f' after "{before}"' if before else ""
                nameless += 1
                found.append(("unnamed", f"{i.role} {nameless}", before, f"{i.role}{where} at {i.x:.0f},{i.y:.0f} has no name"))
            before = i.name or before
        if self.twins():
            found.append(("keys", "", "", "two items of one list have the same key"))
        return found

    def picture(self):
        """The screen as a PNG."""
        w, h, scale = self.w, self.h, 2
        self.event(RESIZE, w, h, float(scale))
        size = self.do("fl_size", answer=ctypes.c_uint64)
        wide, high = size >> 32, size & NIL
        pixels = (ctypes.c_uint32 * (wide * high))()
        for _ in range(100):
            self.frame(pixels)
            self.work()
            if not self.pictures:
                break
            while self.pictures:
                self.decode(*self.pictures.pop(0))
                self.work()
        self.event(RESIZE, w, h, 1.0)
        raw, line = bytes(pixels), wide * 4
        rows = b"".join(b"\0" + raw[y * line:(y + 1) * line] for y in range(high))
        chunk = lambda kind, body: struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
        return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", wide, high, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 1)) + chunk(b"IEND", b"")

    def decode(self, id, level, w, h):
        if App.decoder is None:
            library = OUT / "decoder.so"
            blood("build", "decoder", "--emit", "cdylib", "-o", str(library))
            App.decoder = ctypes.CDLL(str(library))
        file = self.read("fl_file", id)
        pixels = (ctypes.c_uint32 * (w * h))()
        good = App.decoder.fl_decode(*data(file), level, pixels, ctypes.c_size_t(w * h))
        self.do("fl_pixels", id, pixels, ctypes.c_size_t(w * h if good else 0))
