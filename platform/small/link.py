#!/usr/bin/env python3
"""Links a released app smaller than Blood does by itself. It stands between Blood and clang: BLOOD_CC is a script that calls this
file. The script's name has to begin with clang, and ld.lld has to be beside it, or Blood does not optimise the app as a whole.

    FLODD_CLANG    the clang to use, with llvm-link, llvm-dis and llvm-as beside it, as in the NDK of Android
    FLODD_LINK     a file with more arguments for the link, one in each line, such as the C files of the host
    FLODD_THREADS  not empty when the core is used by several threads at once
    FLODD_SMALL    0 leaves the runtime as it is, to find out whether an error comes from here

Blood hands over all of the app as LLVM bitcode. What a released app cannot use goes out of it here, before the linker optimises
everything as one program, the C code of the host included:

- The heap of Blood's runtime, with its caches for many threads, its guards and its profiler, gives way to heap.c.
- A trap ends the app at once, as any crash does. The words for it and the way back to the caller go.
- Variables of a thread become plain ones, because the core runs on one.

Only the runtime this was written for is changed, which its names tell: each ends in a hash of its code. With another one the app
gets the runtime as it is, and is larger."""
import hashlib
import os
import pathlib
import re
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
# What heap.c has, by the names in std.rt.
HEAP = set(re.findall(r"^AS \w+ (\w+)\(", (HERE / "heap.c").read_text(), re.M))
# The hashes of these functions together, in Blood 0.0.25. `link.py --known FILE.ll` prints it for another version, after a look at its std.rt.
KNOWN = "f149dd5828317c10"
NAME = r'@("[^"]+"|[\w.$]+)'
DEFINE = re.compile(r"^define (?:[^@]*? )?(void|ptr|i\d+|\{[^}]*\}) " + NAME + r"\((.*)\) [^()]*\{$")
HASH = re.compile(r"\$[0-9a-f]{32}$")
TRAP = re.compile(r"__blood_trap_(?!guard_reset)\w+$|__blood_rt_trap$|__blood_fail$")
# Around each call from the host: what a trap or a thread would have needed.
EMPTY = {"__blood_trap_guard_reset", "__blood_export_enter", "__blood_export_leave", "__blood_arena_thread_attach"}
# These parts of the runtime know how the old heap keeps its blocks, so nothing may reach them any more.
OLD_HEAP = re.compile(r"blood\$std\.rt\.(slab|cache|block|guard|rt_guard|prof|rt_prof|box|ring|rt_scrub|buf_(?!alloc|free|grow|regrow|copy))")
# How LLVM makes the app small once it is compressed, which is what a person downloads. Each was measured with several apps:
# `-mllvm` options that LLVM does not list, so another version may refuse them. The app is then linked without
# the last one, which only the clang of Android knows, or without all.
FLAGS = [
    # Repeated instructions stay where they are: a function for them shortens the file, but deflate finds repeats by itself, and better.
    "-enable-machine-outliner=never",
    # Instructions stay in the order of the source, in which they repeat more often.
    "-enable-misched=0", "-enable-post-misched=0", "-disable-block-placement", "-disable-machine-licm",
    # Large values are copied less, because LLVM looks further for the place where they come from.
    "-memssa-check-limit=2000",
    "-enable-merge-functions", "-inline-threshold=-10", "-split-spill-mode=size", "-vectorize-slp=0", "-regalloc-enable-advisor=release",
]
LINKER = ["--icf=all", "-O2", "--no-eh-frame-hdr"]
# Blood writes no tables to unwind the stack with, so those of the host's C code alone lead nowhere. A crash still names its function.
COMPILER = ["-fno-asynchronous-unwind-tables", "-fno-unwind-tables"]
STOP = ["  call void @llvm.trap()", "  unreachable"]


def runtime(name):
    """The name of a function in std.rt without its hash, or nothing."""
    return HASH.sub("", name).removeprefix("blood$std.rt.") if name.startswith("blood$std.rt.") else ""


def fingerprint(lines):
    names = (m[2].strip('"') for m in map(DEFINE.match, lines) if m)
    return hashlib.sha256("\n".join(sorted(n for n in names if runtime(n) in HEAP)).encode()).hexdigest()[:16]


def parameters(text):
    """The type and the name of each parameter. Commas inside of brackets belong to an attribute."""
    parts = re.split(r",\s*(?![^(]*\))", text) if text else []
    return [(part.split()[0], part.split()[-1]) for part in parts]


def call_heap(result, params, function):
    """The body that calls `function` of heap.c, which takes and answers only 64-bit numbers. Several results come through its
    first parameter. Answers the declaration too."""
    fields = [f.strip() for f in result[1:-1].split(",")] if result[0] == "{" else []
    body, given = ["entry:"], []
    if fields:
        body.append(f"  %out = alloca [{len(fields)} x i64], align 8")
        given.append("ptr %out")
    for kind, name in params:
        if kind.startswith("i") and kind != "i64":
            body.append(f"  %wide.{name[1:]} = zext {kind} {name} to i64")
            kind, name = "i64", f"%wide.{name[1:]}"
        given.append(f"{kind} {name}")
    answer = "i64" if result == "i64" else "void"
    body.append(f"  {'%r = ' if answer == 'i64' else ''}call {answer} @{function}({', '.join(given)})")
    if fields:
        whole = "poison"
        for i, kind in enumerate(fields):
            body += [f"  %at.{i} = getelementptr inbounds i64, ptr %out, i64 {i}", f"  %part.{i} = load {kind}, ptr %at.{i}, align 8",
                     f"  %whole.{i} = insertvalue {result} {whole}, {kind} %part.{i}, {i}"]
            whole = f"%whole.{i}"
        body.append(f"  ret {result} {whole}")
    elif answer == "i64":
        body.append("  ret i64 %r")
    elif result == "i8":  # what Blood answers when a function has no result
        body.append("  ret i8 0")
    elif result == "void":
        body.append("  ret void")
    else:
        sys.exit(f"platform/small/link.py: {function} answers {result}, which heap.c cannot")
    return body, f"declare {answer} @{function}({', '.join(g.split()[0] for g in given)})"


def new_body(name, result, params, declared):
    """What to put in place of the body of a function, or nothing."""
    if TRAP.match(name):
        return STOP
    if name in EMPTY:
        return ["  ret void"]
    short = runtime(name)
    if short in HEAP:
        body, line = call_heap(result, parameters(params), short)
        declared.add(line)
        return body
    if short == "rt_sanitize_flags":  # "looked at the environment, and nothing is on"
        return [f"  ret i64 {1 << 31}"]
    if short == "buf_free_sized_rare_sentinel":  # chains of boxes and strings for C, which a core does not have
        return STOP
    return None


def plain_variables(text):
    """Variables of a thread as those of the program."""
    text = re.sub(r"\bthread_local(\(\w+\))? ", "", text)
    return re.sub(r"(%\S+) = (?:tail )?call [^\n]*@llvm\.threadlocal\.address\.p0\(ptr [^\n@]*" + NAME + r"\)", r"\1 = getelementptr i8, ptr @\2, i64 0", text)


def shrink(lines, one_thread):
    out, declared, at = [], set(), 0
    while at < len(lines):
        m = DEFINE.match(lines[at]) if lines[at].startswith("define") else None
        body = new_body(m[2].strip('"'), m[1], m[3], declared) if m else None
        out.append(lines[at])
        at += 1
        if body is not None:
            while lines[at] != "}":
                at += 1
            out += body
    text = "\n".join(out + sorted(declared))
    # The first answer of setjmp. The second comes after a trap, which ends the app now.
    text = re.sub(r"(%\S+) = (?:tail )?call i32 @_setjmp\([^\n]*", r"\1 = add i32 0, 0", text)
    if one_thread:
        text = plain_variables(text)
    return text.replace('"frame-pointer"="non-leaf"', '"frame-pointer"="none"').replace('"probe-stack"="inline-asm" ', "")


def reached(text):
    """All functions that a call from the host can lead to."""
    uses = {m[1].strip('"'): set(n.strip('"') for n in re.findall(NAME, m[2])) for m in re.finditer(r"^define [^\n]*?" + NAME + r"\((.*?)^\}", text, re.S | re.M)}
    uses |= {m[1].strip('"'): set(n.strip('"') for n in re.findall(NAME, m[2])) for m in re.finditer("^" + NAME + " = (.*)$", text, re.M)}
    seen = {name for name in uses if name.startswith("fl_")}
    todo = list(seen)
    while todo:
        new = uses.get(todo.pop(), set()) - seen
        seen |= new
        todo += new
    return seen


def link(clang, args):
    tool = lambda name, *more: subprocess.run([clang.with_name(name), *more], check=True)
    out = args[args.index("-o") + 1]
    listed = next(a[1:] for a in args if a.startswith("@"))
    objects = [w.strip('"') for w in pathlib.Path(listed).read_text().split() if w.strip('"').endswith(".o")]
    machine = [o for o in objects if pathlib.Path(o).read_bytes()[:2] != b"BC"]
    if len(machine) * 2 > len(objects):
        sys.exit("platform/small/link.py: Blood gave machine code instead of bitcode. Is ld.lld beside BLOOD_CC?")
    more = pathlib.Path(os.environ["FLODD_LINK"]).read_text().splitlines() + machine
    one_thread = not os.environ.get("FLODD_THREADS")
    with tempfile.TemporaryDirectory() as folder:
        whole, text, small = (f"{folder}/{name}" for name in ("whole.bc", "app.ll", "app.o"))
        tool("llvm-link", *(o for o in objects if o not in machine), "-o", whole)
        tool("llvm-dis", whole, "-o", text)
        lines = pathlib.Path(text).read_text().split("\n")
        extra = []
        if os.environ.get("FLODD_SMALL") == "0":
            print("platform/small: the runtime stays as it is, because FLODD_SMALL is 0.", file=sys.stderr)
        elif fingerprint(lines) == KNOWN:
            new = shrink(lines, one_thread)
            left = sorted(n for n in reached(new) if OLD_HEAP.match(n))
            if left:
                sys.exit(f"platform/small/link.py: the app still reaches the old heap through {left[0]}. FLODD_SMALL=0 builds it with Blood's own.")
            pathlib.Path(text).write_text(new)
            extra = [str(HERE / "heap.c")] + ["-DTHREADS"] * (not one_thread)
        else:
            print(f"platform/small: this Blood has another runtime than {KNOWN} in link.py, so the app keeps its heap and is larger.", file=sys.stderr)
        tool("llvm-as", text, "-o", small)
        target = [a for a in args if a.startswith("--target=")]
        whole_link = [clang, *target, small, *extra, *more, "-o", out]
        library = ["-nostartfiles"] * ("-shared" in more)  # a program needs them
        tuned = lambda flags: [*COMPILER, *library, *(f"-Wl,{flag}" for flag in LINKER), *(f"-Wl,-mllvm,{flag}" for flag in flags)]
        for tuning in ([tuned(FLAGS), tuned(FLAGS[:-1]), []] if extra else [[]]):
            done = subprocess.run([*whole_link, *tuning], capture_output=True, text=True)
            if done.returncode == 0:
                break
        if extra and not tuning:
            print("platform/small: this clang refused FLAGS of link.py, so the app is larger.", file=sys.stderr)
        print(done.stderr, end="", file=sys.stderr)
        if done.returncode:
            sys.exit(done.returncode)


def main(args):
    if args[0] == "--known":
        print(fingerprint(pathlib.Path(args[1]).read_text().split("\n")))
        return
    clang = pathlib.Path(os.environ["FLODD_CLANG"])
    if "-shared" in args and any(a.startswith("@") for a in args):
        link(clang, args)
    else:
        os.execv(clang, [str(clang), *args])


if __name__ == "__main__":
    main(sys.argv[1:])
