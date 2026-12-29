"""The state of an app as text, from the bytes that `@derive(flodd.Keep)` writes, see packages/flodd/keep.blood."""
import struct

SHORT = 60  # characters of a value in a list of changes


class Named(dict):
    """A struct, or a variant of an enum with `name`."""

    name = ""


def part(raw, at):
    size, = struct.unpack_from("<I", raw, at)
    return raw[at + 4:at + 4 + size], at + 4 + size


def read(raw):
    """The value in these bytes: numbers, text, lists and `Named`."""
    if not raw:  # a `flodd.Secret` keeps nothing of what it holds
        value = Named()
        value.name = "secret"
        return value
    kind, body = raw[:1], raw[1:]
    number = int.from_bytes(body, "little")
    if kind == b"u":
        return number
    if kind == b"i":
        return -(number >> 1) - 1 if number & 1 else number >> 1
    if kind == b"f":
        return struct.unpack("<d", number.to_bytes(8, "little"))[0]
    if kind == b"s":
        return body.decode(errors="replace")
    at, parts = 0, []
    while at < len(body):
        got, at = part(body, at)
        parts.append(got)
    if kind == b"l":
        return [read(p) for p in parts]
    name = parts[0].decode()
    if name in ("true", "false") and len(parts) == 1:
        return name == "true"
    value = Named((k.decode(), read(v)) for k, v in zip(parts[1::2], parts[2::2]))
    value.name = name
    return value


def text(value):
    """As Blood writes it, in one line."""
    if isinstance(value, bool):
        return str(value).lower()
    if isinstance(value, float):
        return f"{value:.6g}"
    if isinstance(value, str):
        return '"' + value.replace("\n", "\\n") + '"'
    if isinstance(value, list):
        return "[" + ", ".join(map(text, value)) + "]"
    if isinstance(value, Named) and value.name:
        inside = ", ".join(text(v) for v in value.values())
        return f".{value.name}" + (f"({inside})" if inside else "")
    if isinstance(value, Named):
        return "{ " + ", ".join(f"{k}: {text(v)}" for k, v in value.items()) + " }"
    return str(value)


def lines(value, indent="  "):
    """A state with a field in each line, and lists of structs with an item in each."""
    out = []
    for name, v in value.items():
        if isinstance(v, list) and v and isinstance(v[0], Named) and not v[0].name:
            out += [f"{indent}{name}: {len(v)}"] + [f"{indent}  {i}: {text(x)}" for i, x in enumerate(v)]
        else:
            out.append(f"{indent}{name}: {text(v)}")
    return out


def short(value):
    said = text(value)
    return said if len(said) <= SHORT else said[:SHORT - 2] + ".."


def changes(old, new, name=""):
    """What differs, one `field: old -> new` for each place."""
    if old == new and getattr(old, "name", "") == getattr(new, "name", ""):
        return []
    if isinstance(old, Named) and isinstance(new, Named) and old.name == new.name and old.keys() == new.keys():
        return [c for k in new for c in changes(old[k], new[k], f"{name}.{k}" if name else k)]
    if isinstance(old, list) and isinstance(new, list):
        if len(old) == len(new):
            return [c for i, (a, b) in enumerate(zip(old, new)) for c in changes(a, b, f"{name}[{i}]")]
        if new[:len(old)] == old:
            return [f"{name}[{i}] added {short(new[i])}" for i in range(len(old), len(new))]
        gone = [i for i, v in enumerate(old) if v not in new]
        if len(old) - len(gone) == len(new):
            return [f"{name}[{i}] removed {short(old[i])}" for i in gone]
    return [f"{name}: {short(old)} -> {short(new)}"]


def at(value, path):
    """The value at `items[0].name`. KeyError says which names there are."""
    for key in path.replace("[", ".").replace("]", "").split("."):
        if isinstance(value, list) and key.isdigit() and int(key) < len(value):
            value = value[int(key)]
        elif isinstance(value, list) and key in ("len", "len()"):
            value = len(value)
        elif isinstance(value, dict) and key in value:
            value = value[key]
        else:
            has = ", ".join(value) if isinstance(value, dict) else (f"0 to {len(value) - 1}, len" if value else "no items, len") if isinstance(value, list) else "nothing in it"
            raise KeyError(f"there is no `{key}`; it has {has}")
    return value
