"""Writes what a desktop build of an app is made with, for the build scripts of platform/linux and platform/macos:

    python3 platform/desktop/pack.py APP FOLDER

app.h has the names of the app and says whether it has a database, files.c puts its fonts and pictures into the program, and icon.png is its icon. The name
that people see and the id come from `flodd.json`, or the name from `web/manifest.json`, and the icon from `web/icon.png`. An
app without them is called like its package. Prints the name and the id, a line for each."""
import json
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
ASSETS = ROOT / "assets"
sys.path[:0] = [str(ROOT / "tools"), str(ROOT / "platform/fonts")]
from about import about, links  # noqa: E402
from letters import fonts_of  # noqa: E402
from parts import has_database  # noqa: E402


# What `window` in flodd.json can ask for, see "Native feel" in docs/guide.md.
WINDOW = ("under_title_bar", "glass")


def files(app):
    """The fonts and the pictures whose full names stand in the app's source, as on Android."""
    source = "".join(p.read_text() for p in (ROOT / "examples" / app).glob("*.blood"))
    pictures = [p for p in sorted(ASSETS.iterdir()) if p.suffix in (".png", ".jpg") and p.name in source]
    if not pictures and "ui.image(" in source:
        print(f"{app} calls ui.image, but no picture was packed: no file name from assets/ stands in full in examples/{app}/*.blood. "
              "An app that only fetches its pictures needs none.", file=sys.stderr)
    return [fonts_of(app), *pictures]


def text(s):
    return json.dumps(s, ensure_ascii=False)


def main(app, folder):
    out = pathlib.Path(folder)
    web = ROOT / "examples" / app / "web"
    manifest = web / "manifest.json"
    facts = about(app)
    title = facts.get("title") or (json.loads(manifest.read_text())["name"] if manifest.is_file() else app.capitalize())
    own = facts.get("id") or f"dev.flodd.{app}"
    (out / "app.h").write_text(f"#define APP {text(app)}\n#define TITLE {text(title)}\n#define APP_ID {text(own)}\n" + "#define DATABASE\n" * has_database(app)
                               + ("#define LINKS " + " ".join(text(one + "\0").replace("\\u0000", "\\0") for one in links(app)) + "\n" if links(app) else "")
                               + "".join(f"#define {name.upper()}\n" for name in WINDOW if facts.get("window", {}).get(name)))
    all_files = files(app)
    # Apple's linker moves each label on its own. `.alt_entry` keeps the end of a file behind its bytes.
    parts = ['#include "desk.h"', "#ifdef __APPLE__", '#define PLACE ".section __TEXT,__const\\n"', '#define NAME "_"',
             '#define END(id) ".alt_entry _" #id "_end\\n"', "#else",
             '#define PLACE ".section .rodata\\n"', '#define NAME ""', '#define END(id) ""', "#endif",
             '#define FILE_IN(id, path) extern const uint8_t id[], id##_end[]; '
             '__asm__(PLACE ".globl " NAME #id "\\n.globl " NAME #id "_end\\n" NAME #id ":\\n.incbin \\"" path "\\"\\n" END(id) NAME #id "_end:\\n.byte 0\\n.text\\n")']
    parts += [f"FILE_IN(file{i}, {text(str(p))});" for i, p in enumerate(all_files)]
    rows = "".join(f"{{{text(p.name)}, file{i}, file{i}_end}}, " for i, p in enumerate(all_files))
    parts.append(f"const DeskFile desk_files[] = {{{rows}{{0}}}};")
    (out / "files.c").write_text("\n".join(parts) + "\n")
    icon = web / "icon.png"
    if icon.is_file():
        shutil.copyfile(icon, out / "icon.png")
    print(title)
    print(own)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
