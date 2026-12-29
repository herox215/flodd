#!/usr/bin/env python3
"""Links a released app for the web smaller than Blood does by itself. It stands between Blood and wasm-ld: BLOOD_WASM_LD is a script that
calls this file.

    FLODD_WASM_LD    the wasm-ld to use, with llvm-link, llvm-dis and llvm-as beside it
    FLODD_SMALL      0 changes nothing, to find out whether an error comes from here

Blood hands over all of the app as LLVM bitcode, and here goes out of it what a released app cannot use:

- A trap stops the module at once, without a note about where it was. A build with DEV=1 has that.
- The memory around each call of the page for arenas and traps, and what makes variables the ones of a thread.
- What Blood repeats at each change of a Vec becomes a function, see patterns.py.

Several results of a function still go through memory. Giving them as such would save 3 % more, but LLVM 18 then compiles some functions
wrongly: compare.mjs in the tests found it in `tasks`.

As link.py, it changes only the runtime it was written for."""
import os
import pathlib
import subprocess
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from link import DEFINE, EMPTY, TRAP, fingerprint, new_body, plain_variables  # noqa: E402
from patterns import outline  # noqa: E402

# As in link.py, for Blood 0.0.26: `link.py --known FILE.ll` prints it.
KNOWN = "08c7f70af45a9154"
# As FLAGS of link.py. LLVM keeps the ways through a loop simple, because the browser compiles the module once more.
FLAGS = ["-memssa-check-limit=2000", "-inline-threshold=-10", "-enable-merge-functions", "-disable-lsr", "-enable-load-pre=0", "-enable-pre=0"]


def shrink(lines):
    out, at = [], 0
    while at < len(lines):
        match = DEFINE.match(lines[at]) if lines[at].startswith("define") else None
        name = match[2].strip('"') if match else ""
        out.append(lines[at])
        at += 1
        if TRAP.match(name) or name in EMPTY:
            while lines[at] != "}":
                at += 1
            out += new_body(name, match[1], match[3], set())
    text = plain_variables("\n".join(out))
    # Blood keeps a number of the call before in a way that lasts through a trap.
    text = text.replace("store volatile i64 %css_cur", "store i64 %css_cur").replace("load volatile i64, ptr %cs_save", "load i64, ptr %cs_save")
    return outline(text)


def tools(linker):
    """LLVM's programs for bitcode, beside the linker, or where Homebrew keeps them. Nothing when they are not there."""
    for folder in (linker.parent, pathlib.Path("/opt/homebrew/opt/llvm/bin"), pathlib.Path("/usr/local/opt/llvm/bin")):
        found = [folder / name for name in ("llvm-link", "llvm-dis", "llvm-as")]
        if all(tool.exists() for tool in found):
            return found


def smaller(linker, args):
    """Links the app. Answers why it could not."""
    listed = next((a for a in args if a.startswith("@")), None)
    objects = [w.strip('"') for w in pathlib.Path(listed[1:]).read_text().split() if w.strip('"').endswith(".o")] if listed else []
    if not objects or any(pathlib.Path(o).read_bytes()[:2] != b"BC" for o in objects):
        return "Blood gave no bitcode"
    if not (found := tools(linker)):
        return f"llvm-link, llvm-dis and llvm-as are not beside {linker}"
    join, read, write = found
    with tempfile.TemporaryDirectory() as folder:
        bitcode, text, small = (f"{folder}/{name}" for name in ("whole.bc", "app.ll", "app.o"))
        run = lambda *command: subprocess.run(command, check=True)
        try:
            run(join, *objects, "-o", bitcode)
            run(read, bitcode, "-o", text)
            lines = pathlib.Path(text).read_text().split("\n")
            if fingerprint(lines) != KNOWN:
                return f"this Blood has another runtime than {KNOWN}"
            pathlib.Path(text).write_text(shrink(lines))
            run(write, text, "-o", small)
            run(linker, small, *(a for a in args if a != listed and not a.startswith("--rsp-quoting")), *(f"--mllvm={flag}" for flag in FLAGS))
        except subprocess.CalledProcessError as error:
            return f"{pathlib.Path(error.cmd[0]).name} failed"


def main(args):
    linker = pathlib.Path(os.environ["FLODD_WASM_LD"])
    if os.environ.get("FLODD_SMALL") != "0":
        if not (why := smaller(linker, args)):
            return
        print(f"platform/small/wasm.py: the app is larger than it could be, because {why}.", file=sys.stderr)
    os.execv(linker, [str(linker), *args])


if __name__ == "__main__":
    main(sys.argv[1:])
