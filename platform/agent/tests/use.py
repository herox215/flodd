#!/usr/bin/env python3
"""Tests `flodd use` and `flodd test --on` in real apps: python3 platform/agent/tests/use.py [android|linux|macos|terminal|web]...
Needs blood, a Mac for macos, xvfb and the files of GTK for linux, tmux for terminal, and playwright and node for web. For android
it needs what platform/android/build.sh does, adb, and a phone or an emulator, which ANDROID_SERIAL names when there are several."""
import json
import os
import pathlib
import shutil
import signal
import subprocess
import sys
import tempfile
import time

ROOT = pathlib.Path(__file__).resolve().parents[3]
APP = "used"  # a copy of an example, so that a test that fails leaves no change behind
SCREEN = "flodd-use-test"
BROWSER = """
const { chromium } = require("playwright")
chromium.launch().then(async b => {
  const page = await b.newPage()
  await page.goto(process.argv[1])
  process.stdin.on("end", () => b.close()).resume()
})
"""


def flodd(tool, *words):
    done = subprocess.run([ROOT / "flodd", tool, APP, *words], cwd=ROOT, capture_output=True, text=True)
    return done.returncode, done.stdout + done.stderr


def use(kind, *steps):
    return flodd("use", "--on", kind, *steps)


def check(kind, *steps, code=0, parts=()):
    got, out = use(kind, *steps)
    assert got == code and all(part in out for part in parts), f"{kind} {steps}: {got}\n{out}"


def steps(kind, file):
    source = file.read_text()
    check(kind, parts=['text "Count: 0"'])
    check(kind, "tap Add one", "tap Add one", parts=['text "Count: 2"', 'button "Add one"'])
    check(kind, "tap Add one", "tap Add one", "state", "why Add one", "expect state.count is 4", parts=["state count: 3 -> 4", '~ text "Count: 3" -> "Count: 4"', "  count: 4", "in its column"] + [".blood:"] * (kind != "terminal"))
    check(kind, "restart", "tap Add one", "tap Add one")
    check(kind, "tap Nothing", "--wait", "0", code=1, parts=['step 1 `tap Nothing`: nothing on the screen is named "Nothing"', "Count: 2"])
    for step, why in (("key Mod+K", 'no key "Mod+K"'), ("hear Hi", "its real server"), ("system dark", "its real system")):
        check(kind, step, code=1, parts=[f"step 1 `{step}`: ", why])
    # A step after a change is for the new code.
    file.write_text(source.replace("Add one", "Add more"))
    check(kind, "tap Add more", parts=['text "Count: 3"'])
    file.write_text(source + "\nfn broken( {")
    check(kind, "tap Add more", code=1, parts=['text "Count: 4"', "the newest does not compile", "hello.blood:"])
    file.write_text(source.replace("s.count += 1", "{ let none: Vec<u64> = []; s.count = none[s.count] }"))
    check(kind, "tap Add one", code=1, parts=["the app crashed"])
    file.write_text(source)
    check(kind, "restart", parts=['text "Count: 0"'])
    if kind == "terminal":
        check(kind, "shot out/used.png", code=1, parts=["has no picture"])
    else:
        with tempfile.TemporaryDirectory() as folder:
            shot = pathlib.Path(folder, "a.png")
            check(kind, f"shot {shot}")
            assert shot.read_bytes().startswith(b"\x89PNG")


def tests(kind, file):
    """What was tried out becomes a test, which finds an empty app each time and leaves alone what the person saved."""
    add = ("tap New note", "type Milk", "key Enter")
    check(kind, *add, "expect 1 shown of 1", "see")
    check(kind, "--save", "milk", parts=[f"saved examples/{APP}/tests/milk.steps"])
    saved = file.parent / "tests" / "milk.steps"
    assert saved.read_text().endswith("\n".join(add) + "\nexpect 1 shown of 1\n"), saved.read_text()
    check(kind, "restart", "expect Milk", *add, "expect 2 shown of 2")
    (saved.parent / "wrong.steps").write_text("# A comment\n\n" + "\n".join(add) + "\nrestart\nexpect 2 shown of 2\n")
    (saved.parent / "alone.steps").write_text("open notes/5\n")
    code, out = flodd("test", "--on", kind)
    assert code == 1 and "1 of 2 failed" in out and "tests/wrong.steps:7: `expect 2 shown of 2`" in out and '  text "Milk"' in out and "left out" in out, out
    code, out = flodd("test", "milk", "--on", kind)
    assert code == 0 and "ok, 1 passed" in out, out
    check(kind, parts=["2 shown of 2"])
    # The steps in the app count from when it was opened.
    check(kind, "--save", "nothing", code=1, parts=["not saved: a test needs a step that says"])


def tmux(*words):
    return subprocess.run(["tmux", *words], capture_output=True, text=True)


def adb(serial, *words):
    return subprocess.run(["adb", "-s", serial, *words], capture_output=True, text=True).stdout


def main(kinds):
    # What the copies save on this computer goes here.
    with tempfile.TemporaryDirectory() as home:
        os.environ["XDG_DATA_HOME"] = home
        for example, play in (("hello", steps), ("notes", tests)):
            session(kinds, example, play)


def session(kinds, example, play):
    app = ROOT / "examples" / APP
    if app.exists():
        raise SystemExit(f"{app} is in the way")
    # An app saves here on a Mac, whatever XDG_DATA_HOME says.
    mac = [pathlib.Path.home() / "Library" / "Application Support" / "flodd" / APP] if "macos" in kinds else []
    for path in mac:
        if path.exists():
            raise SystemExit(f"{path} is in the way")
    shutil.copytree(ROOT / "examples" / example, app)
    for path in app.glob("*.blood"):
        path.write_text(path.read_text().replace(f"namespace {example}", f"namespace {APP}").replace(f'name: "{example}"', f'name: "{APP}"'))
    dev = [sys.executable, "platform/dev/dev.py", APP]
    try:
        for kind in kinds:
            started, page, phone = None, None, None
            if kind == "linux":
                started = subprocess.Popen(["xvfb-run", "-a", *dev, "--window"], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            elif kind == "macos":
                started = subprocess.Popen([*dev, "--window"], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            elif kind == "android":
                started = subprocess.Popen([*dev, "--android"], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            elif kind == "terminal":
                tmux("new-session", "-d", "-s", SCREEN, "-x", "90", "-y", "24", f"cd {ROOT} && XDG_DATA_HOME={os.environ['XDG_DATA_HOME']} {' '.join(dev)} --terminal")
            else:
                started = subprocess.Popen([*dev, "--port", "8291"], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            try:
                session = ROOT / "out" / "dev" / f"{APP}-{kind}" / "session.json"
                end = time.monotonic() + (120 if kind == "android" else 20)
                while not session.exists():
                    assert time.monotonic() < end, f"{kind} did not start"
                    time.sleep(0.05)
                if kind == "android":
                    phone = json.loads(session.read_text())
                if kind == "web":
                    check(kind, code=1, parts=["no page shows the app. Open http://localhost:8291"])
                    root = subprocess.run(["npm", "root", "-g"], capture_output=True, text=True, check=True).stdout.strip()
                    page = subprocess.Popen(["node", "-e", BROWSER, "http://localhost:8291"], env={**os.environ, "NODE_PATH": root}, stdin=subprocess.PIPE)
                    time.sleep(3)
                play(kind, app / f"{example}.blood")
                print(f"{kind}, {example}: ok", flush=True)
            finally:
                if page:
                    page.stdin.close()
                    page.wait()
                if started:
                    os.killpg(started.pid, signal.SIGTERM)
                    started.wait()
                if kind == "terminal":
                    tmux("kill-session", "-t", SCREEN)
                if phone:
                    # With all that it saved, so that the next example starts with nothing.
                    adb(phone["serial"], "uninstall", phone["package"])
            end = time.monotonic() + 5
            while session.exists() and time.monotonic() < end:
                time.sleep(0.05)
            code, out = use(kind)
            assert code == 1 and "no app runs on" in out, out
            for left in (app / "tests", pathlib.Path(os.environ["XDG_DATA_HOME"], "flodd"), *mac):
                shutil.rmtree(left, ignore_errors=True)
    finally:
        for path in (app, *mac):
            shutil.rmtree(path, ignore_errors=True)


if __name__ == "__main__":
    main(sys.argv[1:] or ["linux", "terminal", "web"])
