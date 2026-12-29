#!/usr/bin/env python3
"""Checks the PARTS of an app against what it shows: tools/parts.py APP [TARGET]

An app names its parts in examples/APP/embed.blood, see packages/flodd/parts.blood. Every part has a
function `needs_NAME` that all its blocks go through, and a finished program holds it only when `view`
can reach it. So a part that is missing stops the build here, and one too many is named with a hint, but not to an app
that has everything when a build script gives a TARGET. `--fill` as the first word writes the right PARTS into the file instead, for apps that `flodd` builds.

It writes to the standard output what the app uses of packages/flodd/device.blood and work.blood, found in the same way by
`device_NAME`, and those of its parts that a host has code for. The build scripts then add only that to the host."""
import hashlib
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
FLODD = ROOT / "packages" / "flodd"
OF_HOSTS = {"texts", "pictures"}
LINE = r"^const PARTS: flodd\.Parts = flodd\.Parts \{([^}]*)\}$"


# What nearly every app shows, to begin with.
USUAL = {"icons", "texts", "translate"}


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


def sources(app, root=ROOT):
    """A sign of all that decides what an app shows."""
    files = sorted([*(root / "packages").rglob("*.blood"), *(root / "examples" / app).rglob("*.blood")])
    return hashlib.sha256(b"".join(str(p.relative_to(root)).encode() + p.read_bytes() for p in files)).hexdigest()


def shown(app, target, root=ROOT, program=False):
    """The parts that `view` can reach and what the app uses of the device, from the symbols of the finished program. They are the
    same on every system, so one look serves all builds until the sources change. With `program` it lies in out/parts afterwards."""
    out, seen = ROOT / "out" / "parts" / f"{app}.{target}", ROOT / "out" / "parts" / f"{app}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    sign = sources(app, root)
    if seen.is_file():
        last = json.loads(seen.read_text())
        if last["sources"] == sign and (not program or last.get("target") == target and out.is_file()):
            return [set(last["needs"]), set(last["device"])]
    command = ["blood", "build", app, "--opt", "z", "--lto", "full", "--symbols", "--target", target, "--emit", "cdylib", "-o", str(out)]
    built = subprocess.run(command, cwd=root, capture_output=True, text=True)
    if built.returncode:
        sys.exit(built.stdout + built.stderr)
    code = out.read_bytes()
    needs, device = [{n.decode() for n in re.findall(rb"flodd\.%s_([a-z]+)" % kind, code)} for kind in (b"needs", b"device")]
    seen.write_text(json.dumps({"sources": sign, "target": target, "needs": sorted(needs), "device": sorted(device)}))
    return [needs, device]


def has_database(app):
    """Whether an app names a database, for hosts that are built without a look at the finished program."""
    return any("flodd.Database" in p.read_text() for p in (ROOT / "examples" / app).glob("*.blood"))


def with_parts(text, names):
    """An embed.blood that has these parts and no others."""
    parts = "".join(f"{name}: true, " for name in sorted(names))
    return re.sub(LINE, f"const PARTS: flodd.Parts = flodd.Parts {{ {parts}..flodd.Parts.none() }}", text, flags=re.M)


def least(app, use):
    """Finds the parts that an app needs. `use` writes the embed.blood that it is given and answers the folder to build in. A build tells
    which parts it lacks, so one with those of the last time is mostly enough. Afterwards the program lies where `shown` puts it."""
    memory = ROOT / "out" / "parts" / f"{app}.names"
    text = (ROOT / "examples" / app / "embed.blood").read_text()
    has = set(memory.read_text().split()) & known() if memory.exists() else USUAL
    for _ in range(3):
        needs, _device = shown(app, "wasm32-unknown-unknown", use(with_parts(text, has)), True)
        if needs == has:
            break
        has = needs
    memory.write_text(" ".join(sorted(has)))


def fill(app):
    """Gives an app just the parts that it shows."""
    def use(text):
        (ROOT / "examples" / app / "embed.blood").write_text(text)
        return ROOT

    least(app, use)


def main(app, target=None):
    names = known()
    has = named(app, names)
    needs, device = shown(app, target or "wasm32-unknown-unknown", program=not target)
    print(*sorted(device | needs & OF_HOSTS))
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
