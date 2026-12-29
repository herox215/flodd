"""The command `flodd` for agents that have no shell, as a server of the Model Context Protocol on stdin and stdout.

    flodd mcp [FOLDER]      # a client starts it, for example with {"mcpServers": {"flodd": {"command": "flodd", "args": ["mcp", "/home/me/apps"]}}}

It creates, changes, uses and checks the apps in FOLDER, by default the folder in which it starts, and pictures come as images. Files outside of
FOLDER stay out of reach. Each tool is a command of `flodd` and prints the same, so AGENTS.md holds for both.
"""
import atexit
import base64
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import threading

ROOT = pathlib.Path(__file__).resolve().parents[2]
VERSIONS = ("2025-06-18", "2025-03-26", "2024-11-05")
MOST = 60_000  # characters of one answer
HIDDEN = {".flodd", "build", ".git", "out"}
ABOUT = """Flodd is a UI framework in the language Blood. Read `guide` before you write code: it explains both in one page.
Then: `create` an app, change it with `write` and `edit`, use it with `run` after each change, and finish when `check` ends with ok.
`run` prints what each step changed and the screen as text; one picture at the end is enough."""


class Wrong(Exception):
    """What the agent did wrong, in words for it."""


def text(about):
    return {"type": "string", "description": about}


def tool(about, needs=(), **fields):
    return {"description": about, "inputSchema": {"type": "object", "properties": fields, "required": list(needs)}}


APP = text("The folder of the app, below the folder of this server; `.` is that folder itself.")
STEPS = {"type": "array", "items": {"type": "string"}, "description": "Such as `tap Add one`, `type Milk`, `key Enter`, `expect Milk`; `steps` lists all."}
TOOLS = {
    "guide": tool("How to write an app with Flodd, and the language Blood in short. Read this first.",
                  topic=text("A heading of the detailed guide, such as `Databases`. `list` names them all.")),
    "steps": tool("Lists the steps that `run` and `use` play."),
    "api": tool("Looks up blocks, calls and types by name, with documentation and an example. Names of Flutter and the web work too. Without words it lists everything.",
                words={"type": "array", "items": {"type": "string"}}),
    "create": tool("Makes a new app in a folder that has none yet.", ["app", "name"], app=APP, name=text("The name that people see."), description=text("One sentence."),
                   platforms=text("With commas between them: web, android, macos, linux, terminal.")),
    "files": tool("Lists the files of an app.", ["app"], app=APP),
    "read": tool("Shows a file with the numbers of its lines.", ["app", "file"], app=APP, file=text("Such as `app.blood`.")),
    "write": tool("Writes a whole file.", ["app", "file", "text"], app=APP, file=text("Such as `app.blood`."), text=text("All of its content.")),
    "edit": tool("Replaces a piece of a file that occurs exactly once.", ["app", "file", "old", "new"], app=APP, file=text("Such as `app.blood`."), old=text("What is there now."),
                 new=text("What takes its place.")),
    "run": tool("Starts the app anew without a window, plays steps, and prints what each changed and then the screen. It answers in about a second.", ["app"], app=APP, steps=STEPS,
                picture={"type": "string", "enum": ["window", "page", "none"], "description": "Adds an image of the window, or of the whole page at 320, 390 and 1280 px side by side."},
                size=text("The window, 390x720 by default."), large={"type": "boolean", "description": "The largest text."},
                save=text("Keeps steps that work as a test of this name.")),
    "check": tool("Compiles, lints and tests the app, uses it by itself in three windows, and prints what to fix. The app is done when this ends with ok.", ["app"], app=APP),
    "test": tool("Plays the saved tests.", ["app"], app=APP, names={"type": "array", "items": {"type": "string"}}),
    "dev": tool("Shows the app in the browser at the address that it answers, with every saved change, until this server ends.", ["app"], app=APP, port={"type": "integer"}),
    "use": tool("Plays steps in the app that `dev` shows, as it is right now. The page must be open in a browser.", ["app"], app=APP, steps=STEPS,
                picture={"type": "string", "enum": ["window", "none"]}),
    "build": tool("Builds the app for its platforms into its folder `build`.", ["app", "kind"], app=APP, kind={"type": "string", "enum": ["debug", "release"]}),
}


class Server:
    def __init__(self, base):
        self.base = pathlib.Path(base).resolve()
        self.shown = {}
        atexit.register(lambda: [p.terminate() for p in self.shown.values()])

    def inside(self, *parts):
        """A path below the folder of the server, also behind links."""
        path = self.base.joinpath(*parts).resolve()
        if path != self.base and self.base not in path.parents:
            raise Wrong(f"{parts[-1]} lies outside of {self.base}")
        return path

    def app(self, given):
        path = self.inside(given["app"])
        if not (path / "flodd.json").is_file():
            apps = [str(p.parent.relative_to(self.base)) for p in sorted(self.base.glob("*/flodd.json"))]
            raise Wrong(f"there is no app in {given['app']}" + (f", only in {', '.join(apps)}" if apps else "; `create` makes one"))
        return path

    def file(self, given):
        app = self.app(given)
        path = self.inside(app, given["file"])
        if app not in path.parents or HIDDEN & set(path.relative_to(app).parts):
            raise Wrong(f"{given['file']} is not a file of the app")
        return path

    def flodd(self, folder, *words):
        env = {k: v for k, v in os.environ.items() if not k.startswith("FLODD_")}
        done = subprocess.run([str(ROOT / "flodd"), *words], cwd=folder, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True)
        said = "\n".join(filter(None, (done.stdout.rstrip(), done.stderr.rstrip())))
        return cut(said), done.returncode != 0

    def played(self, command, given):
        """`run` and `use`: what they print, and the pictures."""
        folder, steps, words = self.app(given), given.get("steps", []), [command]
        if not isinstance(steps, list) or not all(isinstance(s, str) for s in steps):
            raise Wrong("steps is a list of texts")
        if any(s.startswith("-") for s in steps):
            raise Wrong("options such as size and large are fields beside steps")
        for name in ("size", "save"):
            if given.get(name):
                words += [f"--{name}", str(given[name])]
        if given.get("large"):
            words.append("--large")
        with tempfile.TemporaryDirectory() as place:
            files, played = [], []
            wish = {"window": ["shot"], "page": ["page"]}.get(given.get("picture"), [])
            for step in steps + wish:
                kind, _, rest = step.strip().partition(" ")
                if kind in ("shot", "page"):
                    files.append(pathlib.Path(place, f"{len(files)}.png"))
                    # A name for the file is of no use here, but the widths of a page are.
                    widths = " ".join(w for w in rest.split() if w.isdigit())
                    step = f"{kind} {files[-1]} {widths}".strip()
                played.append(step)
            said, failed = self.flodd(folder, *words, *played)
            said = "\n".join(line for line in said.split("\n") if place not in line)
            images = [{"type": "image", "data": base64.b64encode(f.read_bytes()).decode(), "mimeType": "image/png"} for f in files if f.exists()]
        return [{"type": "text", "text": said}, *images], failed

    def call(self, name, given):
        """Answers the content and whether it went wrong."""
        lacks = [n for n in TOOLS[name]["inputSchema"]["required"] if n not in given]
        if lacks:
            raise Wrong(f"{name} needs {', '.join(lacks)}")
        if name in ("run", "use"):
            return self.played(name, given)
        said, failed = getattr(self, "do_" + name)(given)
        return [{"type": "text", "text": said}], failed

    def do_guide(self, given):
        if not given.get("topic"):
            return (ROOT / "AGENTS.md").read_text(), False
        parts = re.split(r"(?m)^(?=## )", (ROOT / "docs" / "guide.md").read_text())[1:]
        names = [p.split("\n", 1)[0][3:] for p in parts]
        for part, title in zip(parts, names):
            if given["topic"].lower() in title.lower():
                return cut(part), False
        return "The detailed guide has: " + ", ".join(names), given["topic"] != "list"

    def do_steps(self, _):
        said, failed = self.flodd(ROOT, "run", "-h")
        return "\n".join(said.split("\n")[7:]), failed

    def do_api(self, given):
        words = [str(w) for w in given.get("words", [])]
        return self.flodd(ROOT, "api", *words)

    def do_create(self, given):
        folder = self.inside(given["app"])
        folder.mkdir(parents=True, exist_ok=True)
        words = ["create", "--name", given["name"], "--description", given.get("description", "")]
        return self.flodd(folder, *words, *(["--platforms", given["platforms"]] if given.get("platforms") else []))

    def do_files(self, given):
        folder = self.app(given)
        found = [p for p in sorted(folder.rglob("*")) if p.is_file() and not HIDDEN & set(p.relative_to(folder).parts)]
        return cut("\n".join(f"{p.relative_to(folder)}  {p.stat().st_size} bytes" for p in found)), False

    def do_read(self, given):
        try:
            return cut("\n".join(f"{n:4} {line}" for n, line in enumerate(self.file(given).read_text().split("\n"), 1))), False
        except UnicodeDecodeError:
            raise Wrong(f"{given['file']} is not text") from None

    def do_write(self, given):
        path = self.file(given)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(given["text"])
        return f"wrote {given['file']}", False

    def do_edit(self, given):
        path = self.file(given)
        text = path.read_text()
        count = text.count(given["old"]) if given["old"] else 0
        if count != 1:
            raise Wrong(f"`old` occurs {count} times in {given['file']}, it must be there exactly once")
        path.write_text(text.replace(given["old"], given["new"]))
        return f"changed {given['file']}:{text[:text.index(given['old'])].count(chr(10)) + 1}", False

    def do_check(self, given):
        return self.flodd(self.app(given), "check")

    def do_test(self, given):
        return self.flodd(self.app(given), "test", *map(str, given.get("names", [])))

    def do_build(self, given):
        return self.flodd(self.app(given), "build", given["kind"])

    def do_dev(self, given):
        folder = self.app(given)
        old = self.shown.get(folder)
        if old and old.poll() is None:
            return old.said, False
        words = ["--port", str(given["port"])] if given.get("port") else []
        # A signal must reach dev.py and not only the command that started it.
        process = subprocess.Popen([str(ROOT / "flodd"), "dev", *words], cwd=folder, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        self.shown[folder], lines, ready = process, [], threading.Event()

        def listen():
            for line in process.stdout:
                if not ready.is_set():
                    lines.append(line.rstrip())
                if "http://" in line:
                    ready.set()
            ready.set()

        threading.Thread(target=listen, daemon=True).start()
        ready.wait(120)
        process.said = "\n".join(lines)
        return process.said, process.poll() is not None


def cut(said):
    return said if len(said) <= MOST else said[:MOST] + f"\n.. and {len(said) - MOST} more characters"


def answer(server, method, params):
    if method == "initialize":
        wish = params.get("protocolVersion")
        return {"protocolVersion": wish if wish in VERSIONS else VERSIONS[0], "capabilities": {"tools": {}}, "serverInfo": {"name": "flodd", "version": "1"}, "instructions": ABOUT}
    if method == "ping":
        return {}
    if method == "tools/list":
        return {"tools": [{"name": name, **about} for name, about in TOOLS.items()]}
    if method == "tools/call":
        if params.get("name") not in TOOLS:
            raise LookupError(f"no tool {params.get('name')}")
        try:
            content, failed = server.call(params["name"], params.get("arguments") or {})
        except (Wrong, OSError) as p:
            content, failed = [{"type": "text", "text": str(p)}], True
        return {"content": content, "isError": failed}
    raise LookupError(f"no method {method}")


def main(args):
    if "-h" in args or "--help" in args:
        print(__doc__.strip())
        return 0
    server = Server(pathlib.Path(os.environ.get("FLODD_HERE", ""), *args[:1]))
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            asked = json.loads(line)
            method = asked["method"]
        except (ValueError, KeyError, TypeError):
            reply = {"id": None, "error": {"code": -32700, "message": "a line is one request of JSON-RPC"}}
        else:
            if "id" not in asked:
                continue  # a notification
            try:
                reply = {"id": asked["id"], "result": answer(server, method, asked.get("params") or {})}
            except LookupError as p:
                reply = {"id": asked["id"], "error": {"code": -32601, "message": str(p)}}
            except Exception as p:  # one bad call must not end the server
                reply = {"id": asked["id"], "error": {"code": -32603, "message": f"{type(p).__name__}: {p}"}}
        print(json.dumps({"jsonrpc": "2.0", **reply}, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
