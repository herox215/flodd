"""Adds to what the compiler says what somebody needs to put it right: how Flodd's calls on that line look, and names of Flodd that
do not exist anywhere in the app. The compiler stops at the first mistake of a function, so this saves some rounds."""
import difflib
import re

import api
import host

MOST = 8  # lines of hints
# What an app has under other names than a public function of the framework.
OTHERS = {"insets", "labels", "hover", "tree", "key", "icons", "about", "embed", "scan", "Keep"}


def known():
    """How each call of an app looks, and the fields of each struct, by name."""
    calls, fields = {}, {}
    for _, kind, name, _, source in api.documented():
        if kind == "fn":
            calls[name] = api.call(name, source)
        else:
            head, _, body = source.partition("{")
            inside = [line.strip().rstrip(",") for line in body.rsplit("}", 1)[0].split("\n") if line.strip() and not line.strip().startswith("///")]
            calls[name] = f"{head}{{ {', '.join(inside)} }}" if body else source
        if kind == "struct":
            fields[name] = re.findall(r"^\s*(\w+):", source, re.M) or re.findall(r"[{,] (\w+):", source)
    return calls, fields


def uses(line, calls):
    """The names of `calls` that a line of code uses."""
    for owner, name in re.findall(r"\b(ui|w|flodd|d|th)\.([\w.]+)", line):
        name = name.rstrip(".")
        full = {"ui": f"Ui.{name}", "w": f"Work.{name}", "d": f"Drawing.{name}", "th": f"Theme.{name}"}.get(owner, name)
        if full in calls:
            yield full


def like(name, names):
    """What of `names` was most likely meant."""
    # `card_row` is not there, but `card` is.
    said, meant = api.translated(name)
    if known := [n for pair in meant for n in pair if n in names]:
        return known
    near = difflib.get_close_matches(name, names, 3, 0.6) + [n for n in names if len(n) > 3 and (n in name or name in n)]
    return list(dict.fromkeys(near))[:3]


def unknown(app, calls, fields):
    """Names of Flodd in the app that do not exist, as (file, line, what, names that do)."""
    icons = re.findall(r"^pub const (\w+)", (host.ROOT / "packages" / "flodd" / "icons.blood").read_text(), re.M)
    blocks = {n.removeprefix("Ui."): n for n in calls if n.startswith("Ui.")}
    own = {name for path in host.sources(app) for name in re.findall(r"fn (?:flodd\.)?Ui\.(\w+)", path.read_text())}
    for path in host.sources(app):
        if path.name.startswith("embed"):
            continue
        for number, line in enumerate(path.read_text().split("\n"), 1):
            line = re.sub(r'"(?:[^"\\]|\\.)*"', '""', line.split("//")[0])
            if reserved := re.search(r"\bfn (?:\w+\.)?(copy|clone)\b", line):
                yield path.name, number, f"Blood reserves the name `{reserved[1]}`", ["duplicate"]
            if re.search(r"^\s*guard\b", line):
                yield path.name, number, "there is no `guard`", ["let .Some(v) = x else { return }", "if !fits { return }"]
            for name in re.findall(r"\bui\.(\w+)\(", line):
                if name not in blocks and name not in own and name not in OTHERS:
                    yield path.name, number, f"there is no `ui.{name}`", [calls[blocks[n]] for n in like(name, blocks)]
            for owner, name in re.findall(r"\bflodd\.([A-Z]\w*)\.([a-z]\w*)", line):
                if owner in calls and f"{owner}.{name}" not in calls:
                    yield path.name, number, f"there is no `flodd.{owner}.{name}`", [c for n, c in calls.items() if n.startswith(owner + ".") and f"-> {owner}" in c][:4]
            for name in re.findall(r"\bflodd\.icons\.(\w+)", line):
                if name not in icons:
                    yield path.name, number, f"there is no `flodd.icons.{name}`", [", ".join(like(name, icons) or icons)]
            for name, inside in re.findall(r"\bflodd\.(\w+) \{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}", line):
                inside = re.sub(r"\{[^{}]*\}|\([^()]*\)", "", inside)
                for field in re.findall(r"(?:^|,)\s*(\w+):", inside):
                    if name in fields and field not in fields[name]:
                        yield path.name, number, f"`flodd.{name}` has no field `{field}`", [calls[name]]


def add(app, said):
    """What the compiler said, with the hints below it."""
    try:
        calls, fields = known()
    except OSError:
        return said
    # A mistake in the app also shows where Flodd calls it.
    parts = re.split(r"(?m)^(?=\[\w+\] )", said)
    own = [p for p in parts if not re.search(r"\((?:\S*/)?embed\w*\.blood\) at", p)]
    if len(own) < len(parts) and (missing := set(re.findall(r"unbound_name: (view|on|State|Msg) is not bound", said))):
        own.append("".join(f"the app has no `{name}` of its own; app.blood in `examples/starter` shows what Flodd calls\n" for name in sorted(missing)))
    out, seen = ["".join(own).rstrip()], set()
    for name, number, what, better in unknown(app, calls, fields):
        out.append(f"{name}:{number}: {what}" + (". There is " + " and ".join(f"`{b}`" for b in better) if better else ""))
    sources = {p.name: p.read_text().split("\n") for p in host.sources(app)}
    for file, number in re.findall(r"--> (?:\S*/)?([\w.]+):(\d+):", "".join(own)):
        line = sources.get(file, [""])[min(int(number), len(sources.get(file, [""]))) - 1]
        for name in uses(line, calls):
            if name not in seen and len(seen) < MOST and calls[name] not in "\n".join(out):
                seen.add(name)
                out.append(f"api: {calls[name]}")
    return "\n".join(out)
