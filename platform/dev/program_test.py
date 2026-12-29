"""Changes the code of a running app in a terminal, and picks one of several phones. Needs blood and tmux:

    python3 platform/dev/program_test.py
"""
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import dev  # noqa: E402

SOURCE = dev.ROOT / "examples" / "hello"
SCREEN = "flodd-program-test"


def tmux(*words):
    return subprocess.run(["tmux", *words], capture_output=True, text=True, check=True).stdout


def shows(*texts, seconds=60):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        screen = tmux("capture-pane", "-p", "-t", SCREEN)
        if all(text in screen for text in texts):
            return
        time.sleep(0.1)
    raise AssertionError(f"never saw {texts}, but:\n{screen}")


def terminal():
    # A copy, so that a test that fails leaves no change behind.
    app = dev.ROOT / "examples" / "reloaded"
    shutil.copytree(SOURCE, app)
    for path in app.glob("*.blood"):
        path.write_text(path.read_text().replace("namespace hello", "namespace reloaded").replace('name: "hello"', 'name: "reloaded"'))
    file = app / "hello.blood"
    source = file.read_text()
    try:
        tmux("new-session", "-d", "-s", SCREEN, "-x", "90", "-y", "24", f"cd {dev.ROOT} && {sys.executable} platform/dev/dev.py reloaded --terminal; sleep 60")
        shows("Count: 0", "Add one")
        tmux("send-keys", "-t", SCREEN, "Tab", "Enter")
        shows("Count: 1")
        file.write_text(source.replace("Add one", "Add more"))
        shows("Count: 1", "Add more")
        file.write_text(source + "\nfn broken( {")
        shows("Count: 1", "hello.blood:", "fn broken( {")
        file.write_text(source)
        shows("Count: 1", "Add one")
        assert "broken" not in tmux("capture-pane", "-p", "-t", SCREEN)
    finally:
        subprocess.run(["tmux", "kill-session", "-t", SCREEN], capture_output=True)
        shutil.rmtree(app)


def phones():
    with tempfile.TemporaryDirectory() as folder:
        adb = pathlib.Path(folder, "adb")
        adb.write_text("""#!/bin/sh
case "$*" in
  "devices -l") cat "$LIST" ;;
  "-s emulator-5554 emu avd name") printf 'Pixel_9\\r\\nOK\\r\\n' ;;
esac
""")
        adb.chmod(0o755)
        listed = pathlib.Path(folder, "list")
        os.environ |= {"PATH": f"{folder}:{os.environ['PATH']}", "LIST": str(listed)}
        emulator = "emulator-5554 device product:sdk model:sdk_gphone64 transport_id:1\n"
        phone = "39XY device usb:1 product:akita model:Pixel_8a\n"

        def choice(lines, wish=None):
            listed.write_text("List of devices attached\n" + lines + "\n")
            try:
                return dev.choose(wish)[0]
            except RuntimeError as err:
                return str(err)

        sys.stdin = open(os.devnull)  # nobody to ask
        assert choice(phone) == "39XY"
        assert choice(emulator) == "emulator-5554"
        assert "--device" in choice(emulator + phone) and "39XY  Pixel 8a" in choice(emulator + phone)
        assert choice(emulator + phone, "8a") == "39XY"
        assert choice(emulator + phone, "emulator-5554") == "emulator-5554"
        assert "several" in choice(emulator + phone, "pixel")
        assert "no device" in choice(phone, "tablet")
        assert "allow this computer" in choice("39XY unauthorized usb:1\n")
        assert "no phone" in choice("")


if __name__ == "__main__":
    phones()
    terminal()
    print("ok")
