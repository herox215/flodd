"""Copies this workspace's Blood files to a folder and adds files to one app, so that a build can have
exports that others don't pay for. Only changed files are written, which keeps the next build fast.

    python3 platform/overlay.py APP FOLDER FILE...    each FILE has `namespace APP`
"""
import pathlib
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
