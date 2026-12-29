"""Copies this workspace's Blood files to a folder and adds files to one app, so that a build can have
exports that others don't pay for. Only changed files are written, which keeps the next build fast.

    python3 platform/overlay.py APP FOLDER FILE...    each FILE has `namespace APP`
"""
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PARTS = ("packages", "examples")


def write(path, data):
    if path.is_file() and path.read_bytes() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def sources():
    yield from (ROOT / "workspace.blood", ROOT / "package.lock")
    for part in PARTS:
        yield from (ROOT / part).rglob("*.blood")


def package(app):
    for part in PARTS:
        if (ROOT / part / app / "package.blood").is_file():
            return pathlib.Path(part, app)
    raise SystemExit(f"there is no package {app}")


def mark_overflows(embed):
    """Switches `Parts.checks` on in the source of an app's exports."""
    start = b"const PARTS: flodd.Parts = flodd.Parts { "
    if embed.count(start) != 1:
        raise SystemExit("embed.blood: write PARTS as `const PARTS: flodd.Parts = flodd.Parts { .. }`")
    return embed.replace(start, start + b"checks: true, ").replace(b"checks: true, }", b"checks: true }")


# A block at the start of a statement: `ui.text(` in a line of its own, or right behind a brace or the names of a closure.
STATEMENT = re.compile(rb"(^[ ]*|\{ (?:mut \w+(?:, \w+)* => )?)ui\.([a-z]\w*)(?=[<(])")
# In a file, room for this many lines.
LINES = 100000


def number_blocks(app, files):
    """Has each box remember the line of the app that made it, for the tools that explain a screen. Answers the files in the order
    of their numbers. Neither the app nor the framework know of it, so only the copy for development has the field and its calls."""
    def once(name, old, new):
        path = pathlib.Path("packages/flodd", name)
        if files[path].count(old) != 1:
            raise SystemExit(f"platform/overlay.py: `{old.decode().strip()}` of {name} has moved")
        files[path] = files[path].replace(old, new)

    once("tree.blood", b"    priv epoch: u32 = 0\n", b"    priv epoch: u32 = 0\n    source: u32 = 0\n")
    once("build.blood", b"    priv epoch: u32 = 0\n", b"    priv epoch: u32 = 0\n    source: u32 = 0\n")
    once("build.blood", b"].epoch = ui.epoch\n", b"].epoch = ui.epoch\n    ui.tree.nodes[n.to_u64()].source = ui.source\n")
    once("inspect.blood", b"source: 0,", b"source: t.nodes[i].source,")
    files[pathlib.Path("packages/flodd/inspect.blood")] += b"\npub fn Ui.from_line<Msg>(mut ui: Ui<Msg>, line: u32) { ui.source = line }\n"
    # Not what only asks something, such as `ui.window()`.
    blocks = set(re.findall(rb"^pub fn Ui\.(\w+)<\w+[^(]*>\(mut ui:", b"".join(v for p, v in files.items() if p.parent.name == "flodd"), re.M))
    own = app_files(app, files)
    for number, path in enumerate(own):
        lines, before = files[path].split(b"\n"), b"{"
        for i, line in enumerate(lines):
            code = line.split(b"//")[0].rstrip()
            # After an operator or a comma the line goes on with an expression.
            starts = re.search(rb"([{});\]\"'\w]|\{[^{}]*=>)$", before) and not re.search(rb"\b(else|return|in|is)$", before)
            place = b"ui.from_line(%d); " % (number * LINES + i + 1)
            if starts or not line.lstrip().startswith(b"ui."):
                lines[i] = STATEMENT.sub(lambda m: m[1] + place * (m[2] in blocks) + b"ui." + m[2], line)
            before = code or before
        files[path] = b"\n".join(lines)


def app_files(app, files):
    """The app's own sources, in the order in which `number_blocks` counts them."""
    own = package(app)
    return sorted(p for p in files if p.parent == own and not p.name.startswith("embed") and not p.name.endswith("_tests.blood"))


def lay(app, folder, extra, change=None):
    folder = pathlib.Path(folder)
    files = {p.relative_to(ROOT): p.read_bytes() for p in sources()}
    for path in extra:
        text = pathlib.Path(path).read_text().replace("namespace APP", f"namespace {app}")
        files[package(app) / pathlib.Path(path).name] = text.encode()
    if any(pathlib.Path(path).name == "embed_dev.blood" for path in extra):
        embed = package(app) / "embed.blood"
        files[embed] = mark_overflows(files[embed])
    if change:
        change(app, files)
    fresh = not folder.exists()
    for name, data in files.items():
        write(folder / name, data)
    for part in PARTS:
        for old in (folder / part).rglob("*.blood"):
            if old.relative_to(folder) not in files:
                old.unlink()
    if fresh:
        subprocess.run(["blood", "pkg", "fetch"], cwd=folder, check=True, stdout=subprocess.DEVNULL)


if __name__ == "__main__":
    if len(sys.argv) < 4:
        raise SystemExit(__doc__)
    lay(sys.argv[1], sys.argv[2], sys.argv[3:])
