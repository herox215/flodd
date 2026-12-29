"""Uses an app from several libraries in the same random way: compare.py LIBRARY... [SEED]. Everything they answer has to be equal."""
import ctypes
import hashlib
import pathlib
import random
import sys

FONTS = (pathlib.Path(__file__).resolve().parents[3] / "assets" / "WorkSans.fonts").read_bytes()
WORDS = ["a", "Milk", "ß€", "\n", "hello world ", "שלום", "😀", "x" * 300]
STEPS, ROOM = 1500, 200000
u32, u64, size, real, data = ctypes.c_uint32, ctypes.c_uint64, ctypes.c_size_t, ctypes.c_float, ctypes.c_char_p
buffer = ctypes.c_void_p
CALLS = {  # platform/flodd_core.h
    "open": (u64, real, real, real, data, size), "close": (None, u64), "size": (u64, u64),
    "event": (u32, u64, u32, u32, real, real, real, ctypes.c_double), "text": (None, u64, data, size),
    "frame": (u32, u64, ctypes.c_double, buffer, size, buffer, size), "work": (u64, u64, buffer, size),
    "semantics": (u32, u64, buffer, size, buffer, size, buffer, size),
}


class App:
    def __init__(self, library):
        core = ctypes.CDLL(library)
        for name, (answer, *takes) in CALLS.items():
            call = getattr(core, "fl_" + name)
            call.restype, call.argtypes = answer, takes
            setattr(self, name, call)
        self.host = self.open(390, 844, 2, FONTS, len(FONTS))
        self.pixels, self.damage = (u32 * (1700 * 1700))(), (u32 * 64)()
        self.words, self.bytes, self.info = (u32 * ROOM)(), (ctypes.c_uint8 * ROOM)(), (u32 * 64)()

    def shown(self, now):
        extent = self.size(self.host)
        count = (extent >> 32) * (extent & 0xFFFFFFFF)
        answer = self.frame(self.host, now, self.pixels, count, self.damage, 64)
        return answer, hashlib.sha256(memoryview(self.pixels)[:count]).digest()

    def read(self):
        answer = self.semantics(self.host, self.words, ROOM, self.bytes, ROOM, self.info, 64)
        return answer, bytes(self.words), bytes(self.bytes)

    def orders(self):
        length = self.work(self.host, self.bytes, ROOM)
        return length, bytes(self.bytes)


def main(libraries, seed):
    apps, rnd, now = [App(library) for library in libraries], random.Random(seed), 1000.0

    def every(use):
        answers = [use(app) for app in apps]
        if any(answer != answers[0] for answer in answers):
            sys.exit(f"{' and '.join(libraries)} differ in step {step} of seed {seed}")

    def event(kind, id=0, a=0, b=0, c=0):
        every(lambda app: app.event(app.host, kind, id, a, b, c, now))

    for step in range(STEPS):
        now += rnd.choice([1, 8, 16, 16, 16, 40, 300])
        do, x, y = rnd.random(), rnd.random() * 390, rnd.random() * 844
        if do < 0.35:  # a press, sometimes a drag
            event(1, 1, x, y)
            for _ in range(rnd.choice([0, 0, 0, 3, 6])):
                x, y, now = x + rnd.uniform(-60, 60), y + rnd.uniform(-90, 90), now + 8
                event(2, 1, x, y)
                every(lambda app: app.shown(now))
            now += rnd.choice([20, 60, 700])
            event(rnd.choice([3, 3, 3, 4]), 1, x, y)
        elif do < 0.45:
            event(5, rnd.choice([0, 4, 8]), x, y, rnd.uniform(-300, 300))
        elif do < 0.6:
            event(6, rnd.randrange(21), rnd.choice([0, 1]))
        elif do < 0.75:
            text = rnd.choice(WORDS).encode()
            every(lambda app: app.text(app.host, text, len(text)))
        elif do < 0.78:
            event(7, 0, rnd.choice([390, 600, 320, 844]), rnd.choice([844, 500, 390]), rnd.choice([1, 1.5, 2]))
        elif do < 0.8:
            event(11, 0, rnd.choice([1, 1.3, 2]))
        elif do < 0.87:
            event(12, 0, x, y)
        elif do < 0.95:
            every(App.read)
        else:
            every(App.orders)
        for _ in range(rnd.choice([1, 1, 3])):
            every(lambda app: app.shown(now))
            now += 16
    every(lambda app: app.close(app.host))
    print(f"ok: {' and '.join(pathlib.Path(library).name for library in libraries)} are the same in {STEPS} steps")


if __name__ == "__main__":
    given = sys.argv[1:]
    main([name for name in given if not name.isdigit()], next((int(name) for name in given if name.isdigit()), 1))
