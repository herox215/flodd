#!/usr/bin/env python3
"""Checks the PARTS of an app against what it shows: tools/parts.py APP [TARGET]

An app names its parts in examples/APP/embed.blood, see packages/flodd/parts.blood. Every part has a
function `needs_NAME` that all its blocks go through, and a finished program holds it only when `view`
can reach it. So a part that is missing stops the build here, and one too many is named with a hint, but not to an app
that has everything when a build script gives a TARGET. `--fill` as the first word writes the right PARTS into the file instead, for apps that `flodd` builds.

It writes to the standard output what the app uses of packages/flodd/device.blood, found in the same way by `device_NAME`. The
build scripts then add only that to the host."""
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
FLODD = ROOT / "packages" / "flodd"
LINE = r"^const PARTS: flodd\.Parts = flodd\.Parts \{([^}]*)\}$"


def known():
    """All parts, which are the fields of `Parts` but for `checks`, which development builds add."""
    body = re.search(r"pub struct Parts \{(.*?)\n\}", (FLODD / "parts.blood").read_text(), re.S)[1]
    names = set(re.findall(r"^    (\w+): bool", body, re.M)) - {"checks"}
    markers = set(re.findall(r"fn needs_(\w+)\(", "".join(f.read_text() for f in FLODD.glob("*.blood"))))
    if names != markers:
        sys.exit(f"A part and its function `needs_NAME` do not match in packages/flodd: {', '.join(sorted(names ^ markers))}")
    return names


def named(app, names):
    """The parts that the app says it has."""
    file = ROOT / "examples" / app / "embed.blood"
    line = re.search(LINE, file.read_text(), re.M)
    fields = line and re.sub(r"\.\.flodd\.Parts\.none\(\)", "", line[1])
    pairs = line and re.findall(r"(\w+): (true|false)", fields)
    if not line or re.sub(r"(\w+): (true|false)|[\s,]", "", fields) or {p[0] for p in pairs} - names:
        sys.exit(f"{file.relative_to(ROOT)}: write PARTS as `flodd.Parts {{ }}`, or as "
                 "`flodd.Parts { icons: true, ..flodd.Parts.none() }` with the parts that the app has.")
    start = set() if "none()" in line[1] else names
    return (start | {n for n, on in pairs if on == "true"}) - {n for n, on in pairs if on == "false"}


def shown(app, target):
    """The parts that `view` can reach and what the app uses of the device, from the symbols of the finished program."""
    out = ROOT / "out" / "parts" / f"{app}.{target}"
    out.parent.mkdir(parents=True, exist_ok=True)
    command = ["blood", "build", app, "--opt", "z", "--lto", "full", "--symbols", "--target", target, "--emit", "cdylib", "-o", str(out)]
    built = subprocess.run(command, cwd=ROOT, capture_output=True, text=True)
    if built.returncode:
        sys.exit(built.stdout + built.stderr)
    code = out.read_bytes()
    return [{n.decode() for n in re.findall(rb"flodd\.%s_([a-z]+)" % kind, code)} for kind in (b"needs", b"device")]


def has_database(app):
    """Whether an app names a database, for hosts that are built without a look at the finished program."""
    return any("flodd.Database" in p.read_text() for p in (ROOT / "examples" / app).glob("*.blood"))


def fill(app):
    """Gives an app just the parts that it shows."""
    needs, _ = shown(app, "wasm32-unknown-unknown")
    file = ROOT / "examples" / app / "embed.blood"
    parts = "".join(f"{name}: true, " for name in sorted(needs))
    file.write_text(re.sub(LINE, f"const PARTS: flodd.Parts = flodd.Parts {{ {parts}..flodd.Parts.none() }}", file.read_text(), flags=re.M))


def main(app, target=None):
    names = known()
    has = named(app, names)
    needs, device = shown(app, target or "wasm32-unknown-unknown")
    print(*sorted(device))
    if needs - has:
        sys.exit(f"{app} shows {', '.join(sorted(needs - has))}, which its PARTS in examples/{app}/embed.blood leave out. "
                 f"Add {', '.join(f'`{n}: true`' for n in sorted(needs - has))} there.")
    if has - needs and not (target and has == names):
        print(f"{app} never shows {', '.join(sorted(has - needs))}. It gets smaller without them in its PARTS, examples/{app}/embed.blood.", file=sys.stderr)


if __name__ == "__main__":
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    if sys.argv[1] == "--fill":
        fill(sys.argv[2])
    else:
        main(*sys.argv[1:])
