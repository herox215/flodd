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
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "out" / "agent"
sys.path.insert(0, str(ROOT / "platform"))
import overlay  # noqa: E402
from database import Database  # noqa: E402

# The numbers of packages/flodd/embed.blood, embed_work.blood and reader.blood.
DOWN, UP, WHEEL, KEY, RESIZE, AROUND = 1, 3, 5, 6, 7, 13
KEYS = ("Backspace Delete Left Right Home End Enter Escape Back SelectAll Copy Cut Paste WordLeft WordRight "
        "Up Down Top Bottom Undo Redo").split()
USED, COPY, PASTE = 1, 2, 4
# A tenth of a second of a microphone that hears nothing.
SILENCE = b"RIFF" + struct.pack("<I", 836) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, 8000, 8000, 1, 8) + b"data" + struct.pack("<I", 800) + b"\x80" * 800
# When an app starts here, a Wednesday.
START = datetime.datetime(2026, 1, 7, 9, 0)
ANIMATING, AGAIN = 2, 64
FETCH, TIMER, LOAD, SAVE, REMOVE, FORGET, DECODE = range(1, 8)
OPEN, ADDRESS, VISIT, TEXTS, SHARE, FILE, PHOTO, NOTE, QUERY, CHANGE, PLACE, SCAN, NOW, \
    PICK, CLIP, BUZZ, AWAKE, SOUND, SOCKET, TELL, SHORTCUTS, RETURNED, ONLINE, VIEWS, \
    SECRET, PROVE, ENTER, RECORD, RECORDED, STREAM, TALK, FULL = range(10, 42)
DONE, OFFLINE, MISSING, REFUSED, PIECE = 0, 1, 3, 5, 100
TAP, SET, SCROLL, SHOW, FOCUS, HOLD = range(1, 7)
ROLES = ("auto hidden text heading status button checkbox switch choice slider progress field image group scroll list "
         "row dialog link").split()
ON, TAPS, FOCUSED, AWAY, LINES, HOLDS = 1, 2, 4, 8, 16, 32
NIL = 0xffffffff
# What `fl_dev_seen` answers instead of the screen, see packages/flodd/drive.blood.
STATE, BOXES, STATS = 0x80000006, 0x80000007, 0x80000008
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


def change(large, numbered=False):
    """What differs in the copy of the sources that is built here."""
    def apply(app, files):
        if numbered:
            overlay.number_blocks(app, files)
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
    # A new file each time: a process may still have the old one.
    fresh = OUT / f"{name}.{os.getpid()}.so"
    # First with the lines that made each box. What the compiler says is about the sources as they are.
    for numbered in (True, False):
        overlay.lay(app, folder, [ROOT / "platform" / "dev" / "embed_dev.blood"], change(large, numbered))
        try:
            blood("build", app, "--dev", "--emit", "cdylib", "-o", str(fresh), cwd=folder)
        except Problem as p:
            if numbered:
                continue
            # The copy has the same lines as the sources.
            import hints  # needs this file

            raise Problem(hints.add(app, str(p).replace(f"{folder}/", ""))) from None
        fresh.replace(library)
        return library


def sources(app):
    return sorted((ROOT / overlay.package(app)).glob("*.blood"))


def pictures(app):
    """The files of assets/ that the app names, as the Android build packs them."""
    text = "".join(p.read_text() for p in sources(app))
    return [p for p in sorted((ROOT / "assets").iterdir()) if p.suffix in (".png", ".jpg", ".webp", ".gif") and p.name in text]


PAGE = 12000.0  # the highest page in a picture


def png(wide, high, pixels):
    line = wide * 4
    rows = b"".join(b"\0" + pixels[y * line:(y + 1) * line] for y in range(high))
    chunk = lambda kind, body: struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", wide, high, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows, 1)) + chunk(b"IEND", b"")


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

    decoder = judge = None  # `judge` answers what is wrong on a screen, see boxes.warnings
    seen_at = {}  # what it said of each width of `pages`
    counts, cost, before = False, None, (0, 0, 0)

    def __init__(self, app, library, w=390.0, h=720.0, address="", store=None, databases=None, net=False, replies=()):
        self.app, self.library, self.w, self.h, self.address = app, library, w, h, address
        self.store = {} if store is None else store
        self.databases = collections.defaultdict(Database) if databases is None else databases
        self.net, self.replies = net, replies
        self.now, self.clip, self.title, self.place = 0.0, "", "", address
        self.timers, self.told, self.pictures = {}, [], []
        self.began = None  # when the last step started its first timer, for `wait`
        self.secrets, self.takes = {}, set() # by name, and the recordings that run
        self.visit = None
        self.lines, self.shortcuts, self.returned = [], (0, []), 0
        self.around = {"dark": False, "still": False, "text": 1.0, "language": ""}
        self.lib = ctypes.CDLL(str(library))
        self.lib.blood_last_trap_msg.restype = ctypes.c_char_p
        fonts = (ROOT / "assets" / "WorkSans.fonts").read_bytes()
        self.handle = 0
        self.handle = self.call("fl_open", w, h, 1.0, *data(fonts), answer=ctypes.c_uint64)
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
        self.count()
        return bits & USED

    def act(self, id, kind, value=0.0):
        used = self.do("fl_action", ctypes.c_uint64(id), kind, float(value)) & USED
        self.count()
        return used

    def look_around(self, words):
        """Tells the app about its system, in words such as `dark`, `still`, `text 1.3` and `de-AT`. The others keep."""
        words = iter(words)
        for word in words:
            if word in ("dark", "light", "still", "moves"):
                self.around["dark" if word in ("dark", "light") else "still"] = word in ("dark", "still")
            elif word == "text":
                self.around["text"] = float(next(words))
            elif re.fullmatch("[a-z]{2}(-[A-Z]{2})?", word):
                self.around["language"] = word
            else:
                raise ValueError(word)
        letters = [ord(letter) & 31 for letter in self.around["language"].replace("-", "").ljust(4, "@")]
        language = letters[0] << 15 | letters[1] << 10 | letters[2] << 5 | letters[3]
        self.event(AROUND, -1, self.around["text"], language, id=self.around["dark"] * 4 | self.around["still"] * 8)

    def type(self, text):
        self.do("fl_text", *data(text.encode()))
        self.count()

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

    def hear(self, text):
        """The server says something over the line that was opened last."""
        if not self.lines:
            raise Problem("the app has no open line, see Work.connect")
        self.answer(self.lines[-1], 200, body=text.encode())

    def press(self, name):
        """A key, or a shortcut that the app listens for."""
        id, wanted = self.shortcuts
        if name in wanted:
            self.shortcuts = 0, []
            return self.answer(id, DONE, body=name.encode())
        names = {k.lower(): n for n, k in enumerate(KEYS)}
        if name.lower() not in names:
            raise Problem(f'no key "{name}", there are {", ".join([*KEYS, *wanted])}')
        self.event(KEY, names[name.lower()])

    # Time

    def frame(self, pixels=None):
        damage = (ctypes.c_int32 * 4)()
        size = len(pixels) if pixels else 0
        start = time.perf_counter()
        bits = self.do("fl_frame", ctypes.c_double(self.now), pixels, ctypes.c_size_t(size), damage, ctypes.c_size_t(4))
        if self.counts:
            took = (time.perf_counter() - start) * 1000
            self.before = 0, 0, 0
            self.count()
            self.cost[0], self.cost[4] = self.cost[0] + 1, max(self.cost[4], took)
        return bits

    def count(self):
        """Adds what the app did since the last look to `cost`. Input can build a screen too, and each frame begins to count anew."""
        if self.counts:
            now = struct.unpack("<3I", self.read("fl_dev_seen", STATS)[:12])
            for i, (new, old) in enumerate(zip(now, self.before)):
                self.cost[i + 1] += new - old
            self.before = now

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
        if kind in (FETCH, STREAM):
            self.fetch(id, ms, name, head, body, kind == STREAM)
        elif kind == TIMER:
            self.timers[id] = (self.now + ms, ms)
            if self.began is None:
                self.began = self.now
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
            self.takes.discard(id)
            if id in self.lines:
                self.lines.remove(id)
                self.told.append("closed the line")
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
        elif kind == CLIP:
            self.clip = body.decode()
            self.told.append(f'copied "{self.clip}"')
        elif kind == BUZZ:
            self.told.append("trembled")
        elif kind == AWAKE:
            self.told.append("keeps the screen on" if ms else "lets the screen go dark")
        elif kind == FULL:
            self.told.append("takes the whole screen" + (" on its side" if ms & 2 else "") if ms else "gives the whole screen back")
        elif kind == SOUND:
            # Nobody hears it, so it is over at once, but for one that goes on until it is stopped.
            self.told.append(f"played {name or f'{len(body)} bytes'}")
            if not head.endswith("1"):
                self.answer(id, DONE)
        elif kind == SOCKET:
            self.told.append(f"called {name}; `hear TEXT` lets the server say something")
            self.lines.append(id)
            self.answer(id, 101)
        elif kind == TELL:
            self.told.append(f"said {len(body)} bytes" if head else f'said "{body.decode()}"')
        elif kind == SHORTCUTS:
            self.shortcuts = id, body.decode().split()
        elif kind == RETURNED:
            self.returned = id
        elif kind == VIEWS:
            for line in body.decode().splitlines():
                numbers, url, _ = line.split("\t")
                flags = int(numbers.split()[1])
                said = f"shows {'the web page' if flags & 1 else 'the video'} {url}, which is an empty place in a picture of this host"
                if said not in self.told:
                    self.told.append(said)
        elif kind == TALK:
            if ms:
                self.told.append(f'said "{body.decode()}" to the web page {name}')
        elif kind == SECRET:
            if ms == 0:
                self.answer(id, DONE if name in self.secrets else MISSING, body=self.secrets.get(name, b""))
            else:
                self.told.append(f"kept the secret {name}" if ms == 1 else f"forgot the secret {name}")
                if ms == 1:
                    self.secrets[name] = body
                else:
                    self.secrets.pop(name, None)
                self.answer(id, DONE)
        elif kind == PROVE:
            self.told.append(f'asked the person to prove who they are: "{name}", and they did')
            self.answer(id, DONE)
        elif kind == ENTER:
            back, state = "app:/signed-in", "state"
            address = name.replace("{back}", urllib.parse.quote(back, "")).replace("{state}", state).replace("{challenge}", "challenge")
            self.told.append(f"opened {address} to sign in, and came back with the code `code`")
            self.answer(id, DONE, f"Back: {back}\nVerifier: verifier".encode(), f"{back}?code=code&state={state}".encode())
        elif kind == RECORD:
            self.takes.add(id)
        elif kind == RECORDED:
            if ms in self.takes:
                self.takes.remove(ms)
                self.told.append("recorded nothing but silence")
                self.answer(ms, DONE, b"Type: audio/wav", SILENCE)
        elif kind == ONLINE:
            self.answer(id, DONE)
        elif kind in (SHARE, FILE, PHOTO, NOTE, PLACE, SCAN, PICK):
            what = {PICK: "choose a file", SHARE: "share", FILE: "share a file", PHOTO: "take a photo", NOTE: "notify", PLACE: "tell the place", SCAN: "scan a code"}[kind]
            self.told.append(f"asked to {what}: refused, this host has no device")
            self.answer(id, REFUSED)

    def fetch(self, id, ms, url, head, body, pieces=False):
        def give(code, heads, got):
            """Nothing takes time here, so an answer in pieces has only one."""
            self.answer(id, code, heads, b"" if pieces else got)
            if pieces and got:
                self.answer(id, PIECE, body=got)
            if pieces:
                self.answer(id, DONE)
        method, *lines = head.split("\n")
        for part, reply in self.replies:
            if part in url:
                self.told.append(f"{method} {url}: 200 from --reply")
                return give(200, b"", reply)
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
        give(code, "\n".join(f"{k}: {v}" for k, v in heads.items()).encode(), got)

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

    def boxes(self):
        """What packages/flodd/inspect.blood says of each box, as JSON."""
        return self.read("fl_dev_seen", BOXES)

    def state(self):
        """The bytes of the app's state, see state.py."""
        return self.read("fl_dev_seen", STATE)

    def twins(self):
        return self.do("fl_dev_twins")

    def restart(self):
        """The app from the start, with what it saved."""
        self.close()
        new = App(self.app, self.library, self.w, self.h, store=self.store, databases=self.databases, net=self.net, replies=self.replies)
        new.told, new.counts, new.cost = self.told, self.counts, self.cost
        new.around = self.around
        new.look_around([])
        return new

    def picture(self):
        """The screen as a PNG."""
        return png(*self.pixels(2.0))

    def pixels(self, scale):
        """Width, height and pixels of the screen, with so many of them for each of the app's."""
        w, h = self.w, self.h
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
        return wide, high, bytes(pixels)

    def pages(self, widths):
        """The whole page in windows of these widths, each as high as all of its content, side by side as a PNG."""
        w, h, shots = self.w, self.h, []
        self.seen_at = {}
        for width in widths:
            self.resize(width, h)
            self.settle()
            # What scrolls gets the room for all of it, which can take more than once.
            for _ in range(4):
                more = max((i.reach for i in self.items() if i.role == "scroll" and i.parent == NIL or i.role in ("scroll", "list")), default=0.0)
                if more <= 0 or self.h + more > PAGE:
                    break
                self.resize(width, self.h + more)
                self.settle()
            shots.append(self.pixels(1.0))
            self.seen_at[width] = self.judge(self) if self.judge else []
        self.resize(w, h)
        self.settle()
        gap = 24
        high, total = max(s[1] for s in shots), sum(s[0] for s in shots) + gap * (len(shots) - 1)
        rows = []
        for y in range(high):
            parts = [s[2][y * s[0] * 4:(y + 1) * s[0] * 4] if y < s[1] else b"\x80\x80\x80\xff" * s[0] for s in shots]
            rows.append((b"\x80\x80\x80\xff" * gap).join(parts))
        return png(total, high, b"".join(rows))

    def decode(self, id, level, w, h):
        if App.decoder is None:
            library = OUT / "decoder.so"
            blood("build", "decoder", "--emit", "cdylib", "-o", str(library))
            App.decoder = ctypes.CDLL(str(library))
        file = self.read("fl_file", id)
        pixels = (ctypes.c_uint32 * (w * h))()
        good = App.decoder.fl_decode(*data(file), level, pixels, ctypes.c_size_t(w * h))
        self.do("fl_pixels", id, pixels, ctypes.c_size_t(w * h if good else 0))
