#!/usr/bin/env python3
"""Hot reload: builds an app after every change to the code and shows it with its state kept.

    python3 platform/dev/dev.py [APP] [--port N]    in the browser: open the address it prints
    python3 platform/dev/dev.py [APP] --android     on a phone or an emulator; --device picks one of several
    python3 platform/dev/dev.py [APP] --window      in a window of Linux or macOS
    python3 platform/dev/dev.py [APP] --terminal    in this terminal

A change that does not compile shows its error, and the app goes on as it was. The browser needs blood
and wasm-ld; only this computer can open the page. The others need what their build.sh in platform/ needs, and
Android also adb. Only on the web a change to other files than Blood's shows too; start the others again after one.

`flodd dev` starts this in the folder .flodd of an app, see packages/command/dev.blood. `--source` is then the app's own
folder: its files are watched, and `flodd stage` brings .flodd up to date after a change.

`flodd use` plays steps in the app that this shows, see session.py.
"""
import argparse
import atexit
import base64
import hashlib
import http.server
import json
import mimetypes
import os
import pathlib
import queue
import re
import secrets
import shutil
import signal
import subprocess
import sys
import threading
import time
import webbrowser

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent))
sys.path.insert(0, str(ROOT / "tools"))
import overlay  # noqa: E402
import session  # noqa: E402
from about import about  # noqa: E402
from terminal import overlay as terminal  # noqa: E402

LOOK = 0.02  # seconds between two looks at the files, or ten times as long as a look takes
BLOOD = {".blood"}
PAGE = BLOOD | {".js", ".html", ".vert", ".frag", ".py", ".fonts", ".png", ".jpg", ".json"}
PORT = 8123
PARENT = os.getppid()  # who started this; when that has ended, even during the first build, this ends too


class Files:
    """The files that an app is made of."""

    def __init__(self, app, source=None):
        self.app = app
        self.source = source and pathlib.Path(source).resolve()

    def stamps(self, kinds):
        folders = [self.source] if self.source else [ROOT / f for f in ("packages", "examples", "assets", "platform/gpu", "platform/dev")]
        found = {}
        for top in folders:
            for folder, inner, names in os.walk(top):
                if folder == str(self.source):
                    inner[:] = [i for i in inner if not i.startswith(".") and i != "build"]
                for name in names:
                    path = pathlib.Path(folder, name)
                    if path.suffix in kinds:
                        try:
                            found[path] = path.stat().st_mtime_ns
                        except FileNotFoundError:
                            pass  # an editor is just replacing it
        return found

    def watch(self, live, seen, changed, restart=None, running=lambda: True):
        """Calls `changed` whenever a file differs from `seen`, until the app or the program that started this one has ended. It
        answers what is wrong with the change, which `live` keeps. `restart` is for the step of that name, see Live.restart in live.py."""
        kinds = live.kinds
        pause = LOOK
        while True:
            time.sleep(pause)
            if os.getppid() != PARENT or not running():
                return
            wish = live.folder / "restart"
            if restart and wish.exists():
                restart(wish.read_text())
                live.stopped(0)
                wish.unlink()
            start = time.monotonic()
            now = self.stamps(kinds)
            pause = max(LOOK, 10 * (time.monotonic() - start))
            if now != seen:
                # An editor may still be writing, or saving several files.
                while now != seen:
                    seen = now
                    time.sleep(LOOK)
                    now = self.stamps(kinds)
                live.shows(seen, changed())

    def bring(self):
        """Copies the app to where it is built. Raises RuntimeError with what is wrong."""
        if self.source:
            run = subprocess.run([pathlib.Path(os.environ["FLODD_HOME"], "out", "flodd"), "stage"], cwd=self.source, capture_output=True, text=True)
            if run.returncode:
                raise RuntimeError((run.stdout + run.stderr).strip())

    def own(self, text):
        """What a program said, with the paths that the person knows."""
        return text.replace(f"examples/{self.app}/", "") if self.source else text


def find_ndk():
    """The newest NDK, as platform/android/build.sh finds it."""
    ndks = pathlib.Path(os.environ.get("ANDROID_HOME", ""), "ndk").glob("*/")
    newest = max(ndks, key=lambda p: [int(n) for n in re.findall(r"\d+", p.name)], default=None)
    if newest:
        os.environ.setdefault("ANDROID_NDK_HOME", str(newest))


def forget(work, env):
    if work.is_dir():
        subprocess.run(["blood", "daemon", "stop"], cwd=work, env=env, capture_output=True)


def compile_app(app, folder, target, *options):
    """Builds the app with the calls for hot reload. Raises RuntimeError with what the compiler says."""
    work = folder / "app"
    # Blood then keeps what it knows of the app from one build to the next. That process ends with this one, or by itself after five
    # minutes without a build.
    env = {"BLOOD_DAEMON": "1", **os.environ, "NO_COLOR": "1"}
    atexit.unregister(forget)
    atexit.register(forget, work, env)  # each environment has a process of its own
    # With the line of the app that made each box, for `flodd use`. What the compiler says is about the sources as they are.
    for change in (overlay.number_blocks, None):
        overlay.lay(app, work, [HERE / "embed_dev.blood"], change)
        run = subprocess.run(["blood", "build", app, "--dev", "--emit", "cdylib", *options, "-o", str(target)],
                             cwd=work, env=env, capture_output=True, text=True)
        if not run.returncode:
            break
    if run.returncode:
        raise RuntimeError((run.stdout + run.stderr).strip())


class Android:
    """Installs a development build and gives it each new version of the core, see platform/dev/core.c."""

    def __init__(self, app, files):
        self.app = app
        self.files = files
        self.package = f"{about(app).get('id') or f'dev.flodd.{app}'}.dev"
        self.out = ROOT / "out" / "dev" / f"{app}-android"

    def adb(self, *command):
        run = subprocess.run(["adb", *command], capture_output=True, text=True)
        if run.returncode:
            raise RuntimeError(f"adb {command[0]}: {(run.stdout + run.stderr).strip()}")

    def start(self):
        # As every later version, so that `flodd use` knows the lines of the first one too.
        core = self.compile()
        subprocess.run(["bash", ROOT / "platform" / "android" / "build.sh", self.app], env={**os.environ, "DEV": str(core)}, check=True)
        self.adb("install", "-r", str(ROOT / "out" / "android" / "flodd.apk"))
        # From now on. Clearing the log instead fails on some devices.
        log = subprocess.Popen(["adb", "logcat", "-T", "1", "-v", "raw", "-s", "Flodd"])
        try:
            self.adb("shell", "am", "start", "-n", f"{self.package}/dev.flodd.FloddActivity")
        except RuntimeError:
            log.terminate()
            raise
        print("the app opens", flush=True)
        return log

    def compile(self):
        core = self.out / "core.so"
        compile_app(self.app, self.out, core, "--target", "android-arm64")
        return core

    def send(self):
        start = time.monotonic()
        try:
            self.files.bring()
            core = self.compile()
            built = time.monotonic()
            self.adb("push", str(core), "/data/local/tmp/flodd-core.so")
            # Read-only, because newer Android versions load no library that the app could still change. Renamed
            # when it is complete. The running core stays loaded without its file.
            name = f"core-{time.time_ns() // 1_000_000}.so"
            steps = f"cd code_cache/flodd && cp /data/local/tmp/flodd-core.so part && chmod 500 part && rm -f core-*.so && mv part {name}"
            self.adb("shell", f"run-as {self.package} sh -c '{steps}'")
        except (RuntimeError, OSError) as err:
            why = self.files.own(str(err))
            print(why, file=sys.stderr, flush=True)
            return why
        done = time.monotonic()
        print(f"built in {(built - start) * 1000:.0f} ms, sent in {(done - built) * 1000:.0f} ms", flush=True)
        return ""

    def run(self):
        find_ndk()
        live = session.Session(self.app, "android", self.files, BLOOD, serial=os.environ["ANDROID_SERIAL"], package=self.package)
        log = None
        try:
            seen = self.files.stamps(BLOOD)
            log = self.start()
            live.shows(seen)
            self.files.watch(live, seen, self.send)
        finally:
            live.end()
            if log:
                log.terminate()


def devices():
    """The phones and emulators that adb can use, as (serial, what a person calls it)."""
    run = subprocess.run(["adb", "devices", "-l"], capture_output=True, text=True)
    if run.returncode:
        raise RuntimeError(f"adb devices: {run.stderr.strip()}")
    found, others = [], []
    for line in run.stdout.splitlines()[1:]:
        words = line.split()
        if len(words) < 2 or line.startswith("*"):
            continue
        facts = dict(w.split(":", 1) for w in words[2:] if ":" in w)
        name = facts.get("model", "").replace("_", " ")
        if words[0].startswith("emulator-"):
            asked = subprocess.run(["adb", "-s", words[0], "emu", "avd", "name"], capture_output=True, text=True)
            avd = asked.stdout.splitlines()[:1] if words[1] == "device" and not asked.returncode else []
            name = f"{avd[0].replace('_', ' ') if avd and avd[0] else name}, emulator".lstrip(", ")
        (found if words[1] == "device" else others).append((words[0], name if words[1] == "device" else words[1]))
    return found, others


def choose(wish):
    """The device to use. With several it asks a person, and tells everybody else the option."""
    found, others = devices()
    rows = [f"{serial}  {name}" for serial, name in found]
    if wish:
        exact = [d for d in found if wish == d[0]]
        fits = exact or [d for d in found if wish.lower().replace("_", " ") in f"{d[0]} {d[1]}".lower()]
        if len(fits) != 1:
            raise RuntimeError(f"{'no device is' if not fits else 'several devices are'} called {wish}. "
                               + ("Connected are:\n  " + "\n  ".join(rows) if rows else "None is connected."))
        return fits[0]
    if not found:
        why = [f"\n  {serial} is {state}" + (": allow this computer on its screen" if state == "unauthorized" else "") for serial, state in others]
        raise RuntimeError("no phone or emulator is connected. Start an emulator in Android Studio, or connect a phone with USB debugging." + "".join(why))
    if len(found) == 1:
        return found[0]
    if not (sys.stdin.isatty() and sys.stdout.isatty()):
        raise RuntimeError("several devices are connected. Pick one with --device:\n  " + "\n  ".join(rows))
    print("Several devices are connected:")
    for i, row in enumerate(rows):
        print(f"  {i + 1} {row}")
    while True:
        answer = input("Which one [1]: ").strip() or "1"
        if answer.isdigit() and 1 <= int(answer) <= len(found):
            return found[int(answer) - 1]


class Program:
    """An app that runs on this computer. `folder` is where it hears of changes: `trouble` says why the last one does not run."""

    def __init__(self, app, files, kind):
        self.app = app
        self.files = files
        self.kind = kind
        self.out = ROOT / "out" / "dev" / f"{app}-{kind}"
        self.folder = self.out / "news"
        self.child = None
        self.store = "own"

    def tell(self, trouble):
        """Says it to the app, or takes it back when it is empty."""
        self.put("trouble", trouble) if trouble else (self.folder / "trouble").unlink(missing_ok=True)

    def put(self, name, text=""):
        # Renamed when it is complete, because the app may look at any time.
        part = self.out / "part"
        part.write_text(text)
        part.replace(self.folder / name)

    def build(self):
        """Makes the next version. Answers what is wrong with the code, or nothing."""
        try:
            self.files.bring()
            self.compile()
        except (RuntimeError, OSError) as err:
            return self.files.own(str(err))
        return ""

    def open(self, program):
        self.program = program
        env = {**os.environ, "FLODD_DEV": str(self.folder)}
        if self.store == "test":
            # Where platform/desktop and packages/console look for the folder of the app.
            env["HOME" if sys.platform == "darwin" else "XDG_DATA_HOME"] = str(self.out / "saved")
        self.child = subprocess.Popen([program], env=env)

    def close(self):
        if self.child and self.child.poll() is None:
            self.child.terminate()
            self.child.wait()

    def restart(self, store):
        self.close()
        self.store = store or self.store
        if store:
            shutil.rmtree(self.out / "saved", ignore_errors=True)
        (self.folder / "state").unlink(missing_ok=True)  # what a terminal's old version left for the next
        self.open(self.program)

    def begin(self):
        """Builds until there is something to show."""
        shutil.rmtree(self.folder, ignore_errors=True)
        self.folder.mkdir(parents=True)
        self.seen = self.files.stamps(BLOOD)
        while trouble := self.build():
            print(trouble, file=sys.stderr, flush=True)
            while (now := self.files.stamps(BLOOD)) == self.seen:
                if os.getppid() != PARENT:
                    return False
                time.sleep(LOOK)
            self.seen = now
        return True

    def run(self):
        live = self.live = session.Session(self.app, self.kind, self.files, BLOOD)
        try:
            if self.begin():
                self.start()
                live.shows(self.seen)
                self.files.watch(live, self.seen, self.send, self.restart, self.running)
        finally:
            live.end()
            self.close()


class Window(Program):
    """The window of platform/linux or platform/macos, in which core.c takes the new versions."""

    def __init__(self, app, files):
        self.system = "macos" if sys.platform == "darwin" else "linux"
        super().__init__(app, files, self.system)

    def compile(self):
        new = self.out / "core.so"
        compile_app(self.app, self.out, new)
        old = list(self.folder.glob("core-*.so"))
        new.replace(self.folder / f"core-{time.time_ns() // 1_000_000}.so")
        for path in old:
            path.unlink()

    def start(self):
        made = subprocess.run(["bash", ROOT / "platform" / self.system / "build.sh", self.app], env={**os.environ, "RELOAD": "1"}, capture_output=True, text=True)
        if made.returncode:
            raise RuntimeError((made.stdout + made.stderr).strip())
        out = ROOT / "out" / self.system / self.app
        self.open(next(out.glob(f"*.app/Contents/MacOS/{self.app}")) if self.system == "macos" else out / self.app)
        print("the window opens", flush=True)

    def send(self):
        start = time.monotonic()
        trouble = self.build()
        if trouble:
            print(trouble, file=sys.stderr, flush=True)
        else:
            print(f"built in {(time.monotonic() - start) * 1000:.0f} ms", flush=True)
        # A title has one line.
        place = re.search(r"\S+\.blood:\d+", trouble)
        self.tell(trouble and f"Not reloaded: {place[0] if place else trouble.splitlines()[0]}")
        return trouble

    def running(self):
        return self.child.poll() is None


class Terminal(Program):
    """The program of platform/terminal. It ends for each new version, which goes on from its state. Nothing is
    printed while it has the screen."""

    RENEWED = 75  # see packages/console/changes.blood

    def __init__(self, app, files):
        super().__init__(app, files, "terminal")
        self.program = self.out / self.app

    def compile(self):
        work = self.out / "app"
        terminal.lay(self.app, work, reload=True)
        run = subprocess.run(["blood", "build", f"{self.app}.terminal.main", "--dev", "-o", str(self.out / "new")],
                             cwd=work, env={**os.environ, "NO_COLOR": "1"}, capture_output=True, text=True)
        if run.returncode:
            raise RuntimeError((run.stdout + run.stderr).strip())
        (self.out / "new").replace(self.folder / "next")

    def start(self):
        (self.folder / "next").replace(self.program)
        self.open(self.program)

    def send(self):
        trouble = self.build()
        self.tell(trouble)
        if not self.child:
            if trouble:
                print(trouble, file=sys.stderr, flush=True)
            else:
                self.start()
        return trouble

    def running(self):
        code = self.child.poll() if self.child else None
        if code is None:
            return True
        self.child = None
        if code == self.RENEWED:
            self.start()
        elif code == 0:
            return False
        else:
            print(f"The app stopped with {code}. It starts again after the next change.", file=sys.stderr, flush=True)
            self.live.stopped(code)
        return True


class Page:
    """The newest version that compiled, and everyone who wants to hear of the next one."""

    def __init__(self, app, files):
        self.app = app
        self.files = files
        self.out = ROOT / "out" / "dev" / f"{app}-web"
        self.site = self.out / "site"
        self.made_from = None  # what the page was made from, without the module
        self.news = {"version": 0}
        self.listeners = []  # the page that was opened last is at the end
        self.asks = self.out / "asks"
        self.keys = {}  # what an answer has to know, so that no other page can give one
        self.lock = threading.Lock()

    def run(self):
        start = time.monotonic()
        try:
            self.files.bring()
            compile_app(self.app, self.out, self.out / "app.wasm", "--target", "wasm32-unknown-unknown")
            self.make()
        except (RuntimeError, OSError) as err:
            why = self.files.own(str(err))
            print(why, file=sys.stderr, flush=True)
            self.tell({"version": self.news["version"], "error": why})
            return why
        took = round((time.monotonic() - start) * 1000)
        print(f"built in {took} ms", flush=True)
        self.tell({"version": self.news["version"] + 1, "took": took})
        return ""

    def make(self):
        """Puts the page together, or only gives it the new module when nothing else of it has changed."""
        module = self.out / "app.wasm"
        code = b"".join(p.read_bytes() for p in (ROOT / "examples" / self.app).glob("*.blood"))
        now = self.files.stamps(PAGE - BLOOD), set(re.findall(rb'"[^"\n]*\.(?:png|jpg)"', code))
        if now == self.made_from:
            data = module.read_bytes()
            old, = self.site.glob(f"{self.app}.*.wasm")
            new = f"{self.app}.{hashlib.sha256(data).hexdigest()[:10]}.wasm"
            old.unlink()
            (self.site / new).write_bytes(data)
            page = self.site / "index.html"
            page.write_text(page.read_text().replace(old.name, new))
            return
        self.made_from = None
        # A process of its own, so that changes to the script count too.
        maker = ROOT / "examples" / "tasks" / "web" / "page.py"
        made = subprocess.run([sys.executable, maker, self.app, module, f"{self.site}/"], capture_output=True, text=True)
        if made.returncode:
            raise RuntimeError(made.stderr.strip())
        self.made_from = now

    def tell(self, news):
        with self.lock:
            self.news = news
            for q in self.listeners:
                q.put(news)

    def restart(self, store):
        with self.lock:
            for q in self.listeners:
                q.put({"restart": True, "store": store})

    def listen(self):
        q = queue.Queue()
        with self.lock:
            self.listeners.append(q)
            q.put(self.news)
        return q

    def leave(self, q):
        with self.lock:
            self.listeners.remove(q)

    def pass_on(self):
        """Brings the requests of `flodd use` to the page."""
        while True:
            time.sleep(0.01)
            ask = self.asks / "ask"
            with self.lock:
                if not self.listeners or not ask.exists():
                    continue
                key = secrets.token_hex(16)
                self.keys = {key: None}
                self.listeners[-1].put({"ask": base64.b64encode(ask.read_bytes()).decode(), "key": key})
                ask.unlink()

    def answer(self, key, body):
        with self.lock:
            if key not in self.keys:
                return False
            self.keys.clear()
        session.put(self.asks, "answer", body)
        return True


def handler(build):
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def send(self, body, kind):
            self.send_response(200)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?")[0]
            if path == "/":
                self.send((HERE / "dev.html").read_bytes(), "text/html; charset=utf-8")
            elif path.startswith("/app/"):
                self.app(path.removeprefix("/app/") or "index.html")
            elif path.startswith("/test/"):
                # The app with a storage for tests, see dev.html.
                self.app(path.removeprefix("/test/") or "index.html", test=True)
            elif path == "/news":
                self.news()
            else:
                self.send_error(404)

        def do_POST(self):
            body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            if self.path == "/answer" and build.answer(self.headers.get("X-Key"), body):
                self.send(b"", "text/plain")
            else:
                self.send_error(404)

        def app(self, name, test=False):
            # Without the script that keeps an app for a start without a network, which would show old versions.
            path = build.site / name
            if "/" in name or name == "sw.js" or not path.is_file():
                self.send_error(404)
                return
            body = path.read_bytes()
            if name == "index.html":
                body = body.replace(b"<head>", b"<head>\n<script>parent.floddDev?.watch(window)</script>", 1)
            if test and name.startswith("database"):
                # The worker has no window in which dev.html could change the name of its folder.
                body = body.replace(b'getDirectoryHandle("flodd"', b'getDirectoryHandle("flodd-test"')
            self.send(body, mimetypes.guess_type(name)[0] or "application/octet-stream")

        def news(self):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            q = build.listen()
            try:
                while True:
                    try:
                        text = f"data: {json.dumps(q.get(timeout=15))}\n\n"
                    except queue.Empty:
                        text = ": still here\n\n"
                    self.wfile.write(text.encode())
                    self.wfile.flush()
            except OSError:
                pass
            finally:
                build.leave(q)

    return Handler


def serve(build, port):
    """Without a wish, the next port that nobody uses."""
    for one in [port] if port else range(PORT, PORT + 100):
        try:
            return http.server.ThreadingHTTPServer(("127.0.0.1", one), handler(build))
        except OSError as err:
            busy = err
    raise SystemExit(f"port {one}: {busy.strerror}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("app", nargs="?", default="tasks")
    parser.add_argument("--port", type=int)
    where = parser.add_mutually_exclusive_group()
    for place in ("android", "window", "terminal"):
        where.add_argument(f"--{place}", action="store_true")
    parser.add_argument("--device", metavar="NAME", help="the serial of a phone or emulator, or a part of its name")
    parser.add_argument("--source", metavar="FOLDER")
    parser.add_argument("--open", action="store_true", help="open the page in the browser")
    args = parser.parse_args()
    # So that the app ends too, when this is ended or its terminal is closed.
    for one in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(one, lambda *_: sys.exit(143))
    files = Files(args.app, args.source)
    if args.android or args.window or args.terminal:
        try:
            if args.android:
                # adb itself listens to it, in every call.
                os.environ["ANDROID_SERIAL"], name = choose(args.device or os.environ.get("ANDROID_SERIAL"))
                print(f"on {name or os.environ['ANDROID_SERIAL']}", flush=True)
            (Android if args.android else Window if args.window else Terminal)(args.app, files).run()
        except (KeyboardInterrupt, EOFError):
            pass
        except (RuntimeError, OSError, subprocess.CalledProcessError) as err:
            raise SystemExit(files.own(str(err)))
        return
    build = Page(args.app, files)
    server = serve(build, args.port)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    address = f"http://localhost:{server.server_port}"
    print(address, flush=True)
    if args.open:
        webbrowser.open(address)
    shutil.rmtree(build.asks, ignore_errors=True)
    build.asks.mkdir(parents=True)
    threading.Thread(target=build.pass_on, daemon=True).start()
    live = session.Session(args.app, "web", files, PAGE, address=address)
    try:
        seen = files.stamps(PAGE)
        live.shows(seen, build.run())
        files.watch(live, seen, build.run, build.restart)
    except KeyboardInterrupt:
        pass
    finally:
        live.end()


if __name__ == "__main__":
    main()
