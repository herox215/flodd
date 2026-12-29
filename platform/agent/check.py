"""Finds what is wrong with an app, and prints a line with the place and a fix for each.

    flodd check [APP...]    without APP, all of examples/ and Flodd's own tests

1. compiles, lints and runs the tests
2. explores: opens the app in a narrow and a wide window, with normal and with large text, and uses every control
   it finds, looking for crashes, content that is larger than its box, controls without a name, keys used twice, and for what looks
   wrong: cards of unequal height side by side, words that break in two, faint text, controls that are squeezed or too small
3. plays the tests of the app, see `flodd test -h`
4. compares PARTS with what the app shows, and says how large it is

It ends with `ok` and exit code 0 when there is nothing to fix. The app is offline meanwhile, see `flodd run -h`."""
import concurrent.futures
import gzip
import json
import os
import pathlib
import re
import subprocess
import sys

import boxes
import hints
import host
import run
import test
from host import ROOT, Problem

sys.path.insert(0, str(ROOT / "tools"))
import parts as tool  # noqa: E402

# Window and whether the text is large.
LOOKS = (((390.0, 720.0), False), ((320.0, 568.0), True), ((1024.0, 700.0), True))
STEPS = 120  # screens to try in each window
DEEP = 6  # steps from the start
LONG = "Incomprehensibilities of an unusually long entry"



def plain(name):
    """Items that differ only in numbers count as one."""
    return re.sub(r"\d+", "0", name)


def moves(app):
    """The steps that this screen offers, at most three of a kind."""
    found, seen = [], {}
    items = app.items()
    for i in items:
        if i.role not in host.CONTROLS and not i.flags & host.TAPS:
            continue
        kind = (i.role, i.parent, plain(i.test_id or i.name))
        seen[kind] = seen.get(kind, 0) + 1
        in_list = i.parent != host.NIL and (items[i.parent].role in ("list", "row"))
        same = sum(1 for k in seen if k[:2] == kind[:2])
        if seen[kind] > 2 or in_list and same > 3:
            continue
        name = f"#{i.test_id}" if i.test_id else i.name
        twins = [o for o in items if (f"#{o.test_id}" if i.test_id else o.name) == name]
        if i.role == "slider":
            twins = [o for o in twins if o.role == "slider"]
        elif not i.test_id:
            twins = [o for o in twins if o.role in host.CONTROLS] or twins
        if not name:
            name = f"{i.x + i.w / 2:.0f},{i.y + i.h / 2:.0f}"
            if i.flags & host.AWAY or i.role in ("slider", "field"):
                continue
        elif len(twins) > 1:
            name += f"@{twins.index(i) + 1}"
        if i.role == "field":
            found.append([f"tap {name}", f"type {LONG}", "key Enter"])
        elif i.role == "slider":
            found += [[f"set {name} 0"], [f"set {name} 1"]]
        elif i.flags & host.TAPS:
            found.append([f"tap {name}"])
    # A form often wants all of its fields, one of them a number.
    fields = [move for move in found if len(move) == 3]
    if len(fields) > 1:
        filled = [step if step != f"type {LONG}" or n == 0 else "type 1234" for n, move in enumerate(fields) for step in move[:2]]
        found.append(filled + ["key Enter"])
        found += [filled + [f"tap {i.name}"] for i in items if i.role == "button" and i.name and i.flags & host.TAPS and sum(o.name == i.name for o in items) == 1][:4]
    return found


def explore(app_name, library, window, large):
    """Uses the app, the shortest ways first. Answers {(kind, name): (sentence, steps)}."""
    problems, screens, queue, tried = {}, set(), [[]], 0
    while queue and tried < STEPS:
        path = queue.pop(0)
        tried += 1
        app = None
        try:
            app = host.App(app_name, library, *window)
            app.library = library
            for step in path:
                app = run.play(app, step)
            for kind, key, name, line, where in boxes.warnings(app):
                # No app has room for each word that this makes up.
                if kind == "word" and any(word in line for word in LONG.split() if len(word) > 9):
                    continue
                problems.setdefault((kind, key if kind == "unnamed" else plain(key)), (name, line, path, where))
            texts = sum(i.role in ("text", "status") for i in app.items())
            shape = texts, *((i.role, plain(i.name), i.flags & host.ON, bool(i.content)) for i in app.items() if i.role not in ("text", "status"))
            if shape not in screens:
                screens.add(shape)
                if len(path) < DEEP:
                    queue += [path + step for step in moves(app)]
        except Problem as p:
            if "the app " not in str(p):
                continue  # the step does not fit this screen, such as one on its way out
            problems.setdefault(("crash", str(p)), ("", str(p), path, ""))
            continue
        app.close()
    return problems, len(screens), tried


def look(job):
    """In a process of its own, because a crash in native code would end it."""
    app, library, window, large = job
    done = subprocess.run([sys.executable, __file__, "--explore", json.dumps([app, str(library), window, large])], capture_output=True, text=True)
    if done.returncode:
        raise Problem(f"exploring {app} in {window[0]:.0f}x{window[1]:.0f} ended: {done.stderr.strip() or f'signal {-done.returncode}'}")
    return job, *json.loads(done.stdout)


def played(app, library):
    """Plays the tests of the app, also in a process of their own."""
    done = subprocess.run([sys.executable, __file__, "--tests", json.dumps([app, str(library)])], capture_output=True, text=True)
    if done.returncode:
        raise Problem(f"the tests of {app} ended: {done.stderr.strip() or f'signal {-done.returncode}'}")
    all = json.loads(done.stdout)
    wrong = [f"{why} | fix: the app, or the test if the app is right; `flodd test` shows the screen" for _, why in all if why]
    return wrong, f"{app}: played {len(all)} test{'s' * (len(all) > 1)}" if all else ""


def place(app, name):
    """Where the app most likely says `name`: the text in its sources that fits best."""
    best, where = 1, ""
    for wanted in (name, name.split(", ")[0]):
        for path in host.sources(app):
            if path.name.endswith("_tests.blood"):
                continue
            for number, line in enumerate(path.read_text().split("\n"), 1):
                for text in re.findall(r'"((?:[^"\\$]|\\.|\$\{(?:[^{}"]|"[^"]*")*\}|\$)*)"', line.split("// ")[0]):
                    parts = re.split(r"\$\{.*?\}|\$\w+", text)
                    fixed = sum(len(p) for p in parts)
                    if fixed > best and re.fullmatch(".*?".join(re.escape(p) for p in parts), wanted, re.S):
                        best, where = fixed, f"{path.relative_to(ROOT)}:{number}"
        if where:
            break
    return where


def command(app, window, large, path):
    out = ["flodd run", app]
    if window != [390.0, 720.0]:
        out.append(f"--size {window[0]:.0f}x{window[1]:.0f}")
    if large:
        out.append("--large")
    return " ".join(out + ["'" + s.replace("'", "'\\''") + "'" for s in path])


def exploring(app):
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        libraries = dict(zip((False, True), pool.map(lambda large: host.build(app, large), (False, True))))
    jobs = [(app, libraries[large], list(window), large) for window, large in LOOKS]
    lines, known, screens = [], set(), 0
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        for (_, _, window, large), found, count, _ in pool.map(look, jobs):
            screens = max(screens, count)
            for (kind, key), (name, line, path, where) in found:
                if (kind, key) in known:
                    continue
                known.add((kind, key))
                if kind == "crash":
                    at = re.search(r" at (\S+?:\d+)", line)
                    at = at[1] if at else ""
                else:
                    at = where or place(app, name)
                at = at or f"examples/{app}"
                if (kind, at) in known:
                    continue
                known.add((kind, at))
                lines.append(f"{at}: {line} | fix: {boxes.FIX[kind]}\n    {command(app, window, large, path)}")
    wrong, note = played(app, libraries[False])
    return lines + wrong, f"{app}: used {screens} different screens" + (f"\n{note}" if note else "")


def bare(module):
    """A WebAssembly module without its custom sections, which hold the names of functions."""
    out, at = module[:8], 8
    while at < len(module):
        size, shift, body = 0, 0, at + 1
        while True:
            byte = module[body]
            size |= (byte & 127) << shift
            shift, body = shift + 7, body + 1
            if byte < 128:
                break
        if module[at]:
            out += module[at:body + size]
        at = body + size
    return out


def parts(app):
    """What tools/parts.py says, and the size of the app that it builds."""
    # Blood ends a build when another one of the same workspace starts at the wrong moment, and several apps are built at once here.
    for _ in range(4):
        done = subprocess.run([sys.executable, ROOT / "tools" / "parts.py", app], capture_output=True, text=True)
        if "superseded by a newer owner" not in done.stderr:
            break
    said = done.stderr.strip()
    if done.returncode:
        return [f"examples/{app}/embed.blood: {said}"], ""
    return [], size_note(app, said)


def has_chosen_parts():
    """Whether `flodd build` chooses the parts of this app, because the project has no embed.blood of its own."""
    source = os.environ.get("FLODD_SOURCE")
    return bool(source) and not pathlib.Path(source, "embed.blood").exists()


def weigh(app):
    """Builds the release of a project's app and prints its size. It takes longer than all the rest and finds nothing to fix, so it
    runs beside `check`, which does not wait for it, and in a copy of its own."""
    def use(text):
        folder = host.OUT / f"{app}-size"
        host.overlay.lay(app, folder, [], lambda _, files: files.update({host.overlay.package(app) / "embed.blood": text.encode()}))
        return folder

    tool.least(app, use)
    print(size_note(app, ""))


def size_note(app, said):
    size = len(gzip.compress(bare((ROOT / "out" / "parts" / f"{app}.wasm32-unknown-unknown").read_bytes()), 9))
    memory = host.OUT / f"{app}.size"
    old = int(memory.read_text()) if memory.exists() else size
    grown = f", {(size - old) / 1000:+.1f} KB since the last check" if abs(size - old) >= 50 else ""
    memory.write_text(str(size))
    note = f"{app}: {size / 1000:.1f} KB of compressed WebAssembly{grown}"
    return note + (f"\n{said}" if said else "")


def compiled(*command):
    """Runs a check of the compiler and answers its complaints."""
    try:
        passed = re.search(r"passed=(\d+)", host.blood(*command))
        return [], f"{passed[1]} tests passed" if passed else ""
    except Problem as p:
        if "no matching tests" in str(p):
            return [], "no tests in *_tests.blood yet, see AGENTS.md"
        return [str(p)], ""


def guide():
    """Calls that AGENTS.md or the guide name and that no longer exist."""
    known = set(re.findall(r"^pub fn Ui\.(\w+)", "".join(p.read_text() for p in (ROOT / "packages" / "flodd").glob("*.blood")), re.M)) | {"insets", "labels", "hover"}
    lines = []
    for name in ("AGENTS.md", "docs/guide.md"):
        for number, line in enumerate((ROOT / name).read_text().split("\n"), 1):
            lines += [f"{name}:{number}: there is no `ui.{call}` | fix: `flodd api {call}`" for call in re.findall(r"\bui\.([a-z]\w*)", line)
                      if call not in known and call not in ("web", "tokens")]
    return lines, ""


def main(args):
    if "-h" in args or "--help" in args:
        print(__doc__)
        return 0
    apps = args or sorted(p.parent.name for p in (ROOT / "examples").glob("*/embed.blood"))
    try:
        for app in apps:
            if not (ROOT / "examples" / app / "embed.blood").is_file():
                raise Problem(f"there is no app examples/{app}")
        host.OUT.mkdir(parents=True, exist_ok=True)
        host.blood("pkg", "fetch")
        weighing = subprocess.Popen([sys.executable, __file__, "--weigh", apps[0]], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, start_new_session=True) if has_chosen_parts() else None
    except Problem as p:
        print(p)
        return 1
    failed = 0
    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        compiles = pool.submit(host.blood, "check", "--all-errors", *args)
        jobs = [pool.submit(compiled, "lint", *args), pool.submit(compiled, "test", *[f"examples/{app}" for app in args])] + ([] if args else [pool.submit(guide)])
        for app in apps:
            jobs += [pool.submit(exploring, app)] + ([] if weighing else [pool.submit(parts, app)])
        try:
            compiles.result()
        except Problem as p:
            # The others would only say the same.
            pool.shutdown(wait=False, cancel_futures=True)
            print(hints.add(apps[0], str(p)) if len(args) == 1 else p)
            return 1
        for job in jobs:
            try:
                lines, note = job.result()
            except Problem as p:
                lines, note = [str(p)], ""
            failed += len(lines)
            for line in lines + ([note] if note else []):
                print(line, flush=True)
    if weighing:
        try:
            print(weighing.communicate(timeout=0.5)[0].strip())
        except subprocess.TimeoutExpired:
            old = host.OUT / f"{apps[0]}.size"
            print(f"{apps[0]}: its size is still being measured, and the next check says it" + (f"; it was {int(old.read_text()) / 1000:.1f} KB" if old.exists() else ""))
    print(f"{failed} to fix" if failed else "ok")
    return 1 if failed else 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["--tests"]:
        print(json.dumps(test.results(*json.loads(sys.argv[2]))))
        sys.exit(0)
    if sys.argv[1:2] == ["--weigh"]:
        sys.exit(weigh(sys.argv[2]))
    if sys.argv[1:2] != ["--explore"]:
        sys.exit(main(sys.argv[1:]))
    results, *counts = explore(*json.loads(sys.argv[2]))
    print(json.dumps([[[key, value] for key, value in results.items()], *counts]))
