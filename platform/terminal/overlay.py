"""Makes the workspace of a terminal build, which `build.sh` calls: a copy as `platform/overlay.py` makes it, in which
the app has the terminal's `main` and its pictures, and everything lies on whole cells.

    python3 platform/terminal/overlay.py APP FOLDER
"""
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import overlay  # noqa: E402
sys.path.insert(0, str(overlay.ROOT / "tools"))
from parts import has_database  # noqa: E402

# A cell in the points that apps count in.
CELL = {"CELL_W": 8, "CELL_H": 16}


def swap(text, old, new):
    if text.count(old) != 1:
        raise SystemExit(f"expected once: {old}")
    return text.replace(old, new)


def literal(data):
    return 'b"' + "".join(f"\\x{b:02x}" for b in data) + '"'


def pictures(app):
    """Those that the app names, as on Android."""
    source = "".join(p.read_text() for p in (overlay.ROOT / overlay.package(app)).glob("*.blood"))
    assets = overlay.ROOT / "assets"
    return [p for p in sorted(assets.iterdir()) if p.suffix in (".png", ".jpg") and p.name in source]


def add_databases(files):
    """Gives the terminal's host the SQLite of the system."""
    console = pathlib.Path("packages/console")
    files[console / "sqlite.blood"] = (HERE / "database.blood").read_bytes()
    for part in ("database.c", "database.h", "worker.c", "worker.h"):
        files[console / "sqlite" / part] = (overlay.ROOT / "platform/database" / part).read_bytes()
    link = 'ffi: Ffi { symbols: ["flodd_worker_*"], common: Link { c_sources: ["sqlite/database.c", "sqlite/worker.c"], libs: ["sqlite3"], ld_flags: ["-pthread"] } }'
    files[console / "package.blood"] = swap(files[console / "package.blood"].decode(), "    deps: [", f"    {link}\n    deps: [").encode()


def change(app, files):
    cells = pathlib.Path("packages/flodd/cells.blood")
    text = files[cells].decode()
    for name, size in CELL.items():
        text = swap(text, f"pub const {name}: f32 = 0.0", f"pub const {name}: f32 = {size}.0")
    files[cells] = text.encode()
    package = overlay.package(app) / "package.blood"
    needs = 'Dep { name: "flodd" }'
    text = swap(files[package].decode(), needs, needs + '\n        Dep { name: "console", caps: [.Env, .Fs, .Net], allow_ffi: true }'
                '\n        Dep { name: "terminal", source: .Blood, caps: [.Env], allow_ffi: true }')
    # Only a package's entry may call what it exports.
    files[package] = re.sub(r"(?m)^    entry: .*\n", "", text).replace("    deps: [", f'    entry: "{app}.terminal.main"\n    deps: [', 1).encode()
    main = overlay.package(app) / "embed_terminal.blood"
    text = files[main].decode().replace("APP", app)
    if has_database(app):
        add_databases(files)
        text = swap(text, "console.Databases.None", "console.Databases.System, console.Sqlite")
    calls = "\n    ".join(f'let _ = host.picture("{p.name}", {literal(p.read_bytes())}, {app}.PARTS)' for p in pictures(app))
    names = ", ".join(f'"{p.name}"' for p in pictures(app))
    files[main] = swap(text, "    PICTURES\n", f"    {calls}\n").replace("NAMES", names).encode()


def lay(app, folder, reload=False):
    """With `reload` the app makes room for its next version, see packages/console/changes.blood."""
    if reload:
        overlay.lay(app, folder, [HERE / "dev/embed_terminal.blood", HERE.parent / "dev/embed_dev.blood"], change)
    else:
        overlay.lay(app, folder, [HERE / "embed_terminal.blood"], change)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    lay(sys.argv[1], sys.argv[2])
