"""Looks up what an app can call, in the sources of packages/flodd.

    flodd api            every block and call in one line each, by topic
    flodd api WORD...    those whose name contains a word, with all of their documentation and a use of it, and types with their
                         fields. Names of Flutter and the web work too: `flodd api FilledButton`, `flodd api modal`
"""
import difflib
import re
import sys

from host import ROOT

# What an app calls the first parameter, by its type.
GIVEN = {"Ui": "ui", "Work": "w", "Drawing": "d"}
# Files for hosts and renderers. A word still finds what is in them.
INNER = set("app inspect parts picture icon cells decode edit font gestures grain history hover index keep keep_derive kern overflow paint pixels runs said script "
            "selection snapshot table tree words".split())


# The files of packages/flodd by what somebody looks for. The rest comes at the end.
TOPICS = {
    "Layout": "page build layouts columns style geometry",
    "Controls": "widgets controls popups forms entry semantics",
    "Bars, cards and rows": "bars reorder",
    "Screens and dialogs": "layers swipe",
    "Pictures, links and drawing": "media web rich mark draw fade warp zoom",
    "Storage, network, time and device": "work database device dates",
}
# How others call things, beyond the names of Flutter, which stand in docs/flutter.md.
OTHER_NAMES = {
    "accordion": "expander", "a": "link_to", "anchor": "show", "autofocus": "focus", "scroll_to": "show", "scrollto": "show", "scrollintoview": "show", "jump": "show", "alert": "dialog", "avatar": "image", "bottomsheet": "sheet", "carousel": "pager", "center": "Align", "checkbox": "checkbox",
    "combobox": "suggestions", "container": "Style", "div": "column", "dropdown": "menu", "flex": "row", "gridview": "grid", "header": "app_bar", "hr": "divider", "img": "image",
    "input": "text_field", "li": "list", "link": "link_to", "listview": "list", "loader": "spinner", "margin": "Insets", "modal": "dialog", "navbar": "nav_bar", "navigate": "Routes", "padding": "Insets",
    "pill": "chip", "popover": "menu", "router": "Routes", "scrollview": "scroll", "searchbar": "search_field", "select": "menu_choice", "sidebar": "nav_rail", "spacer": "grow",
    "span": "text", "svg": "Icon", "tag": "chip", "textarea": "text_area", "toast": "snackbar", "toggle": "switch", "tooltip": "label", "date": "Moment", "clock": "Moment", "timer": "after",
    "http": "fetch", "localstorage": "load save", "margins": "Insets", "color": "Color", "dark": "Theme", "theme": "Theme", "font": "TextStyle", "responsive": "window",
}


def translated(word):
    """What Flodd has for a name of Flutter, as the line of docs/flutter.md says it, and for one of the web."""
    for line in (ROOT / "docs" / "flutter.md").read_text().split("\n"):
        cells = [c.strip() for c in line.strip("|").split("|")]
        if line.startswith("| ") and len(cells) == 2 and re.search(rf"(?<![\w.]){re.escape(word)}(?![\w])", cells[0], re.I):
            return cells[1], re.findall(r"`(?:ui|w|flodd)\.(\w+)|`([A-Z]\w+)`", cells[1])
    if word.lower() in OTHER_NAMES:
        return "", [(n, "") for n in OTHER_NAMES[word.lower()].split()]
    return "", []


def example(name):
    """How one of the examples uses a call, in a few lines, with its place."""
    owner, _, method = name.rpartition(".")
    given = GIVEN.get(owner, r"\w+")  # Python 3.9, which macOS has, takes no backslash inside of the braces
    start = re.compile(rf"^\s*(?:let [\w ]+= )?{given}\.{method}\(")
    best = None
    for path in sorted((ROOT / "examples").glob("*/*.blood")) if owner in GIVEN else []:
        lines = path.read_text().split("\n")
        for i, line in enumerate(lines):
            if not start.match(line):
                continue
            depth = end = 0
            for end in range(i, min(i + 7, len(lines))):
                depth += sum((c in "({[") - (c in ")}]") for c in re.sub(r'"(?:[^"\\]|\\.)*"', "", lines[end]))
                if depth <= 0:
                    break
            if depth <= 0 and (not best or end - i < len(best[1])):
                indent = len(line) - len(line.lstrip())
                best = f"{path.relative_to(ROOT)}:{i + 1}", [l[indent:] for l in lines[i:end + 1]]
    return best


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


def guide(word):
    """Up to four lines of the guide that have the word, each below its heading."""
    heading, found = "", []
    for line in (ROOT / "docs" / "guide.md").read_text().split("\n"):
        if line.startswith("#"):
            heading = line.strip("# ")
        elif re.search(rf"\b{re.escape(word.replace('_', ' '))}", line, re.I) and len(found) < 4:
            found.append(f"//     {heading}: {line.strip(' -|')[:200]}")
    return found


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
    all = list(documented())
    if not args:
        topic_of = {file: topic for topic, files in TOPICS.items() for file in files.split()}
        by_topic, types = {topic: [] for topic in [*TOPICS, "More"]}, []
        for file, kind, name, doc, source in all:
            if file in INNER:
                continue
            if kind == "fn":
                first = re.split(r"(?<=\.) ", doc)[0]
                by_topic[topic_of.get(file, "More")].append(call(name, source) + (f"  // {first}" if first else ""))
            elif kind in ("struct", "enum"):
                types.append(name)
        for topic, lines in by_topic.items():
            print("\n".join([f"## {topic}", *lines, ""]))
        icons = (ROOT / "packages" / "flodd" / "icons.blood").read_text()
        print("types, see `flodd api NAME`:", ", ".join(types))
        print("flodd.icons:", ", ".join(re.findall(r"^pub const (\w+)", icons, re.M)))
        return 0
    missing = 0
    for word in args:
        if word.lower().removeprefix("flodd.") in ("icons", "icon"):
            print("flodd.icons:", ", ".join(re.findall(r"^pub const (\w+)", (ROOT / "packages" / "flodd" / "icons.blood").read_text(), re.M)))
            print("// Any other is an SVG path in a constant of the app: `const BIKE: flodd.Icon = ..`, see \"Pictures and icons\" in docs/guide.md.\n")
            if word.lower().endswith("icons"):
                continue
        plain = re.sub(r"^(ui|flodd|w)\.|\(.*$", "", word)
        found = [e for e in all if plain.lower() in e[2].lower()]
        said, names = translated(plain) if not any(e[2].rpartition(".")[2].lower() == plain.lower() for e in found) else ("", [])
        if names:
            print(f"// {word} of Flutter: {said}\n" if said else f"// {word} is this in Flodd:\n")
            wanted = [a or b for a, b in names]
            found = sorted((e for e in all if e[2].rpartition(".")[2] in wanted), key=lambda e: wanted.index(e[2].rpartition(".")[2])) or found
        elif said:
            print(f"// {word} of Flutter: {said}\n")
            continue
        for file, kind, name, doc, source in sorted(found, key=lambda e: e[2].rpartition(".")[2].lower() != plain.lower()):
            print((f"// {doc}\n" if doc else "") + (call(name, source) if kind == "fn" else source))
            if kind == "fn" and (use := example(name)):
                print(f"// as in {use[0]}\n" + "\n".join("//     " + line for line in use[1]))
            print()
        if not found:
            missing += 1
            close = difflib.get_close_matches(plain.lower(), {e[2].rpartition(".")[2].lower(): e for e in all}, 5, 0.6)
            said = [line for line in guide(plain) if line]
            if said:
                print("\n".join([f"// {word} in docs/guide.md:", *said, ""]))
            print(f"nothing public is named {word}" + (f"; there is {', '.join(close)}" if close else "") + "; `flodd api` lists everything")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
