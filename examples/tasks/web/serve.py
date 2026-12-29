#!/usr/bin/env python3
"""Opens a built website on this computer, and on an Android phone at its USB cable:

    python3 examples/tasks/web/serve.py out/tasks [PORT]

Browsers install apps only from https and from localhost, so the phone gets the page as its own localhost, through adb.
"""
import functools
import http.server
import os
import pathlib
import shutil
import subprocess
import sys


class Files(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm", ".js": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, *_):
        pass


def main(folder, port="8123"):
    if not pathlib.Path(folder, "index.html").exists():
        sys.exit(f"{folder} has no index.html")
    server = http.server.ThreadingHTTPServer(("127.0.0.1", int(port)), functools.partial(Files, directory=folder))
    print(f"http://localhost:{port}/  (Ctrl and C ends it)", flush=True)
    sdk = pathlib.Path(os.environ.get("ANDROID_HOME") or pathlib.Path.home() / "Library/Android/sdk", "platform-tools/adb")
    adb = shutil.which("adb") or (str(sdk) if sdk.exists() else None)
    phone = adb and subprocess.run([adb, "reverse", f"tcp:{port}", f"tcp:{port}"], capture_output=True).returncode == 0
    print("The same address works on the phone." if phone else "No phone with USB debugging found.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    main(*sys.argv[1:])
