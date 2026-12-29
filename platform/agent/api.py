"""Looks up what an app can call, in the sources of packages/flodd.

    flodd api            every block and call in one line each
    flodd api WORD...    those whose name contains a word, with all of their documentation, and types with their fields
"""
import re
import sys

from host import ROOT

# What an app calls the first parameter, by its type.
GIVEN = {"Ui": "ui", "Work": "w", "Drawing": "d"}
# Files for hosts and renderers. A word still finds what is in them.
INNER = set("app decode edit font gestures grain history hover index keep keep_derive kern overflow paint pixels runs said script "
            "selection snapshot table tree words".split())


def documented():
    """(file, kind, name, documentation, source) of each public item, with the whole body of a type."""
    for path in sorted((ROOT / "packages" / "flodd").glob("*.blood")):
        text = path.read_text()
        # What only hosts and renderers use lies in namespaces of its own.
        if path.name.endswith("_tests.blood") or not re.search(r"^namespace flodd$", text, re.M):
            continue
        for m in re.finditer(r"((?:^///.*\n)*)(?:^@.*\n)*^pub (fn|struct|enum|const) ([\w.]+)(.*)", text, re.M):
            doc = " ".join(line[3:].strip() for line in m[1].splitlines())
            source = m[2] + " " + m[3] + m[4]
            if m[2] == "fn" and source.endswith("("):
                source += re.sub(r"\n\s*body", ", body", text[m.end():text.index("{\n", m.end())]).strip()
            if m[2] in ("struct", "enum") and source.endswith("{"):
                source += text[m.end():text.index("\n}", m.end()) + 2]
            yield path.stem, m[2], m[3], doc, source


def call(name, source):
    """How an app writes the call, such as `ui.button(label: str, th: Theme, msg: Msg)`."""
    source = re.sub(r"^fn [\w.]+(<[^(]*>)?", "", source)
    depth = end = 0
    for end, c in enumerate(source):
        depth += (c == "(") - (c == ")")
        if depth == 0:
            break
    inside = source[1:end].replace("move ", "")
    answer = re.match(r"( -> [^{]*[^{ ])?( fails \{[^}]*\})?", source[end + 1:])[0]
    block = re.search(r"(?:^|, )(?:body|send|row): \(([^()]*)\) -> (\(\)|Msg)$", inside)
    if block:
        inside = inside[:block.start()]
        given = ", ".join({"mut Ui<Msg>": "mut ui", "mut Drawing": "mut d"}.get(p, p) for p in block[1].split(", "))
        answer += f" {{ {given} => {'..' if block[2] == '()' else 'Msg'} }}"
    owner, _, method = name.rpartition(".")
    first = owner and re.match(rf"(mut )?\w+: {owner}(<[^>]*>)?(, |$)", inside)
    if first:
        return f"{GIVEN.get(owner, owner.lower())}.{method}({inside[first.end():]}){answer}"
    return f"flodd.{name}({inside}){answer}"


def main(args):
    if "-h" in args or "--help" in args:
        print(__doc__.strip())
        return 0
    found, types = 0, []
    for file, kind, name, doc, source in documented():
        if not args:
            if file in INNER:
                continue
            if kind == "fn":
                first = re.split(r"(?<=\.) ", doc)[0]
                print(call(name, source) + (f"  // {first}" if first else ""))
            elif kind in ("struct", "enum"):
                types.append(name)
        elif any(word.lower().removeprefix("ui.").removeprefix("flodd.") in name.lower() for word in args):
            found += 1
            print((f"// {doc}\n" if doc else "") + (call(name, source) if kind == "fn" else source) + "\n")
    if not args:
        icons = (ROOT / "packages" / "flodd" / "icons.blood").read_text()
        print("types, see `flodd api NAME`:", ", ".join(types))
        print("flodd.icons:", ", ".join(re.findall(r"^pub const (\w+)", icons, re.M)))
    if args and not found:
        print(f"nothing public is named {' or '.join(args)}; `flodd api` lists everything")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
