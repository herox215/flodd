"""Puts the page of an example together from its parts:

    python3 page.py APP MODULE.wasm PAGE.html    everything in one file, to pass on or open without a server
    python3 page.py APP MODULE.wasm FOLDER/ [PAGES.json]    a website, which loads much faster

PAGES.json comes from platform/first: for each page its address, title, texts and ready-made first picture. The website
works the same without it, but has one page, and nothing to see or to find before the app is there.

The names of a website's files contain a hash of their content, so a server may let browsers keep all but
index.html, manifest.json and sw.js for good. It should compress .wasm and send .wasm as application/wasm.

An app with a file web/manifest.json can be installed and starts without a network, see docs/guide.md.
"""
import base64
import hashlib
import html
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import urllib.parse

WEB = pathlib.Path(__file__).resolve().parent
ROOT = WEB.parents[2]
sys.path[:0] = [str(ROOT / "tools"), str(ROOT / "platform/fonts")]
from about import about  # noqa: E402
from parts import known, named  # noqa: E402
from letters import fonts_of  # noqa: E402
from piece import piece  # noqa: E402
SCRIPTS = ("screen.js", "typing.js", "history.js", "jobs.js", "decoder.js", "words.js", "reader.js", "translation.js", "print.js", "host.js")
# What build.sh found in the app, see tools/parts.py. Without a word from it a page can do everything.
DEVICE = os.environ.get("DEVICE", "share file photo note reminder place exact scan now database pick clip buzz awake keys back online sound socket view secret prove enter record stream talk full fetch keep space").split()
FOR_DEVICE = {"fetch.js": {"fetch"}, "keep.js": {"keep", "secret"}, "share.js": {"share", "file"}, "photo.js": {"photo"}, "note.js": {"note"}, "place.js": {"place", "exact"}, "scan.js": {"scan"}, "now.js": {"now"}, "database.js": {"database"},
              "gear.js": {"pick", "clip", "buzz", "awake", "full", "keys", "back", "online"}, "sound.js": {"sound"}, "socket.js": {"socket"}, "views.js": {"view"},
              "secret.js": {"secret"}, "prove.js": {"prove"}, "enter.js": {"enter"}, "record.js": {"record"}, "stream.js": {"stream"}, "talk.js": {"talk"}, "space.js": {"space"}}
SCRIPTS += tuple(file for file, uses in FOR_DEVICE.items() if uses & set(DEVICE))
# What stands in for a script when the app is built without the part of `flodd.Parts` that needs it.
WITHOUT = {"typing.js": ("texts", (WEB / "no_typing.js").read_text()), "decoder.js": ("pictures", "const decoder = () => {}"),
           "translation.js": ("translate", "const translation = () => () => {}")}
PICTURES = {"VALLEY": "valley.jpg", "DROP": "drop.png"}


def b64(path):
    return base64.b64encode(path.read_bytes()).decode()


def smaller_script(script):
    """Halves a script when the npm package esbuild is there, else leaves it as written."""
    if not shutil.which("esbuild"):
        return script
    return subprocess.run(["esbuild", "--minify", "--format=esm"], input=script, capture_output=True, text=True, check=True).stdout


def smaller(text):
    """The same for the script of a page."""
    start, end = '<script type="module">', "</script>"
    before, rest = text.split(start)
    script, after = rest.split(end, 1)
    return before + start + smaller_script(script) + end + after


# Where database.js finds what it loads for the first order to a database: its worker, and SQLite. A single file has both in it, and
# keeps the data only while it is open where the browser gives it no storage.
SQLITE = ROOT / "platform/database/web/sqlite.wasm"
FILED = """DEVICE.database = {
  script: new URL("%s", document.baseURI),
  module: async () => {
    const got = await fetch("%s")
    if (!got.ok) throw new Error(got.status)
    return got.arrayBuffer()
  },
}"""
INLINE = """const part = id => document.getElementById(id).textContent
DEVICE.database = {
  get script() { return URL.createObjectURL(new Blob([part("worker")])) },
  module: async () => Uint8Array.from(atob(part("sqlite")), c => c.charCodeAt(0)),
  fleeting: true,
}"""


def without_notes(shader):
    """A shader without comments, indentation and empty lines."""
    lines = (line.split("//")[0].strip() for line in shader.splitlines())
    return "\n".join(line for line in lines if line)


def template(app, name, extra=""):
    """The page with its script and shaders, but without its files. An app may bring its own in web/."""
    own = ROOT / "examples" / app / "web" / name
    text = (own if own.exists() else WEB / name).read_text()
    facts = about(app)
    if facts:
        text = text.replace('lang="de"', f'lang="{html.escape(facts["language"])}"').replace("Flodd Demo", html.escape(facts["title"]))
    elif app != "tasks":
        text = text.replace("Flodd Demo", f"Flodd {app}")
    parts = named(app, known())
    scripts = [WITHOUT[f][1] if f in WITHOUT and WITHOUT[f][0] not in parts else (WEB / f).read_text() for f in SCRIPTS]
    lines = [l for script in scripts for l in script.splitlines() if not l.startswith("import ")]
    text = text.replace("/*HOST*/", "\n".join([*(l.removeprefix("export ") for l in lines), extra]))
    for part in ("vert", "frag"):
        text = text.replace(f"/*{part.upper()}*/", without_notes((ROOT / f"platform/gpu/box.{part}").read_text()))
        text = text.replace(f"/*SPACE_{part.upper()}*/", without_notes((ROOT / f"platform/gpu/space.{part}").read_text()))
    return text


def scanner():
    """The reader of codes, for browsers that have none. None for an app that never scans."""
    if "scan" not in DEVICE:
        return None
    file, key = ROOT / "out" / "scanner.wasm", ROOT / "out" / "scanner.key"
    # It is the same for every app, so it is built again only when the framework has changed.
    sources = b"".join(p.read_bytes() for p in sorted([*(ROOT / "packages").rglob("*.blood"), *(ROOT / "platform/small").glob("*.*")])) + str(shutil.which("wasm-opt")).encode()
    now = hashlib.sha256(sources).hexdigest()
    if file.is_file() and key.is_file() and key.read_text() == now:
        return file
    key.unlink(missing_ok=True)
    subprocess.run(["sh", "platform/small/web.sh", "scanner", str(file)], cwd=ROOT, stdout=subprocess.DEVNULL, check=True)
    key.write_text(now)
    return file


def shown(app):
    """The pictures of the examples that this app names. No page carries the others."""
    source = "".join(p.read_text() for p in (ROOT / "examples" / app).glob("*.blood"))
    return [p.name for p in sorted((ROOT / "assets").iterdir()) if p.suffix in (".png", ".jpg") and f'"{p.name}"' in source]


def page(app, module):
    data = "database" in DEVICE
    text = smaller(template(app, "page.html", INLINE * data)).replace("/*WASM*/", b64(pathlib.Path(module)))
    if data:
        parts = {"worker": smaller_script((WEB / "database_worker.js").read_text()), "sqlite": b64(SQLITE)}
        text = text.replace("</body>", "".join(f'<script type="text/plain" id="{name}">{part}</script>\n' for name, part in parts.items()) + "</body>")
    reader = scanner()
    if reader:
        text = text.replace("/*SCANNER*/", "data:application/wasm;base64," + b64(reader))
    here = shown(app)
    text = text.replace("/*FONTS*/", b64(fonts_of(app)))
    for name, file in PICTURES.items():
        text = text.replace(f"/*{name}*/", b64(ROOT / "assets" / file) if file in here else "")
    return text


# What a page with a ready-made picture does: it shows it before anything else keeps the browser busy (a page in the
# background is never asked to draw), and drops it below the app.
# A tap on it reaches the app when that is ready.
BEFORE = """const first = document.getElementById("first")
let early = null
const tapped = ev => { early = ev }
if (first) {
  addEventListener("click", tapped)
  await new Promise(done => { requestAnimationFrame(() => setTimeout(done)); setTimeout(done, 100) })
}"""
AFTER = """
  removeEventListener("click", tapped)
  if (early) app.tap(early.clientX, early.clientY)
  if (first) setTimeout(() => first.remove(), 1000)
"""

# What a page with a service worker does: it registers it after the first frame, so that the start stays as fast.
# SERVICE is its registration, or nothing where the browser has none, such as without https.
SERVICE = """let serve
const SERVICE = new Promise(done => { serve = done })"""
SERVE = """
  serve(navigator.serviceWorker?.register("sw.js").catch(err => console.warn("no service worker:", err.message)))
"""


def manifest(app, put):
    """Makes the app installable, if it has a web/manifest.json. The icon is web/icon.png, a square of 512 pixels.
    Answers what the head of the page needs."""
    web = ROOT / "examples" / app / "web"
    if not (web / "manifest.json").exists():
        return None, ""
    icon = {"src": put(web / "icon.png", "icon"), "sizes": "512x512", "type": "image/png"}
    # Safari leaves out icons for masks, and launchers put others on a white plate.
    icons = [icon, icon | {"purpose": "maskable"}]
    text = json.dumps({"start_url": ".", "icons": icons} | json.loads((web / "manifest.json").read_text()), ensure_ascii=False)
    return text, '<link rel="manifest" href="manifest.json">\n'


def put_text(folder, text, name):
    """Writes a file whose name contains the hash of its content, and answers that name."""
    stem, end = name.split(".")
    name = f"{stem}.{hashlib.sha256(text.encode()).hexdigest()[:10]}.{end}"
    (folder / name).write_text(text)
    return name


def site(app, module, folder, pages=None):
    folder = pathlib.Path(folder)
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)

    def put(path, stem):
        data = path.read_bytes()
        name = f"{stem}.{hashlib.sha256(data).hexdigest()[:10]}{path.suffix}"
        (folder / name).write_bytes(data)
        return name

    data = ()
    if "database" in DEVICE:
        data = (put_text(folder, smaller_script((WEB / "database_worker.js").read_text()), "database.js"), put(SQLITE, "sqlite"))
    text = template(app, "site.html", FILED % data if data else "")
    pages = json.loads(pathlib.Path(pages).read_text()) if pages else [{"address": "", "title": "", "about": "", "data": None, "text": "", "first": ""}]
    # The start is described by the app itself, and each other page by its own texts.
    pages[0]["about"] = about(app).get("description") or pages[0]["about"]
    ready = any(page["first"] for page in pages)
    paths = json.dumps([page["address"] for page in pages], ensure_ascii=False) if len(pages) > 1 else "null"
    about_app, head = manifest(app, put)
    # The parts of the service worker sw.js. An app without any has none.
    worker = ["worker_offline.js"] * bool(about_app) + ["worker_notify.js"] * ("note" in DEVICE)
    before = "\n".join([SERVICE] * bool(worker) + [BEFORE] * ready)
    after = AFTER * ready + SERVE * bool(worker)
    for name, part in (("MANIFEST", head), ("SERVICE", "service: SERVICE," * ("note" in DEVICE)), ("BEFORE", before), ("AFTER", after), ("PATHS", paths.replace("<", "\\u003c"))):
        text = text.replace(f"/*{name}*/", part)
    code = put(pathlib.Path(module), app)
    text = text.replace("/*WASM*/", code)
    reader = scanner()
    extra = [put(reader, "scanner")] if reader else []
    text = text.replace("/*SCANNER*/", "".join(extra))
    letters = fonts_of(app)
    fonts = put(letters, letters.stem)
    text = text.replace("/*FONTS*/", fonts)
    files = {file: put(ROOT / "assets" / file, pathlib.Path(file).stem) for file in shown(app)}
    fetches = ", ".join(f'{json.dumps(file)}: fetch({json.dumps(name)}, {{ priority: "low" }})' for file, name in files.items())
    text = smaller(text.replace("/*PICTURES*/", f"{{ {fetches} }}"))
    for page in pages:
        put_page(folder, text, page, letters)
    if about_app:
        (folder / "manifest.json").write_text(about_app)
    if worker:
        script = "\n".join((WEB / part).read_text() for part in worker)
        script = script.replace("/*FILES*/", json.dumps([code, *extra, fonts, *files.values(), *data]))
        script = script.replace("/*PAGES*/", json.dumps([urllib.parse.quote(page["address"], safe="/!*'()&=+$,;:@~") for page in pages]))
        # Browsers look for a new version by comparing this file, so it changes with the page.
        mark = hashlib.sha256((folder / "index.html").read_bytes()).hexdigest()[:10]
        (folder / "sw.js").write_text(f"// {mark}\n{smaller_script(script)}")


def data_block(page, language):
    """What a page is about as JSON-LD: what the app said, and what the build knows. Visitors do not see it."""
    data = page["data"]
    if data is None:
        return ""
    if isinstance(data, dict):
        name = "headline" if data.get("@type") == "Article" else "name"
        known = {"@context": "https://schema.org", name: page["title"], "description": page["about"]}
        # Only some things have a language, such as texts, but no product.
        if data.get("@type") in ("Article", "WebPage", "Event"):
            known["inLanguage"] = language
        # Without SITE nobody knows where the website will be.
        if os.environ.get("SITE"):
            known["url"] = os.environ["SITE"].rstrip("/") + "/" + urllib.parse.quote(page["address"] + "/" * bool(page["address"]))
        data = {key: value for key, value in known.items() if value} | data
    # A text in it must not end the script.
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    return f'<script type="application/ld+json">{text}</script>\n'


def in_its_font(first, fonts):
    """The ready-made picture with a small font that has just its letters, so that it looks like the app from the start."""
    faces = ""
    for bold, tag in enumerate("pb"):
        letters = html.unescape("".join(re.findall(f"<{tag} [^>]*>([^<]*)", first)))
        if letters:
            font = base64.b64encode(piece(fonts, bold, letters)).decode()
            faces += f"@font-face {{ font-family: first; font-weight: {700 if bold else 400}; src: url(data:font/ttf;base64,{font}) }}\n"
    return first.replace("<style>\n", "<style>\n" + faces, 1)


def put_page(folder, text, page, fonts):
    """One page of a website. All have the same app, which starts at the page's address."""
    depth = len(page["address"].split("/")) if page["address"] else 0
    title, about = html.escape(page["title"]), html.escape(page["about"])
    if title:
        text = re.sub("<title>.*?</title>", lambda _: f"<title>{title}</title>", text, count=1)
    language = re.search('<html lang="(.*?)"', text)
    for name, part in (
        ("BASE", f'<base href="{"../" * depth}">\n' if depth else ""),
        ("ABOUT", f'<meta name="description" content="{about}">\n' if about else ""),
        ("DATA", data_block(page, language and language[1])),
        ("TEXT", f'<main id="text" dir="auto">\n{page["text"]}\n</main>\n' if page["text"] else ""),
        ("FIRST", in_its_font(page["first"], fonts)),
    ):
        text = text.replace(f"/*{name}*/", part, 1)
    place = folder / page["address"]
    place.mkdir(parents=True, exist_ok=True)
    (place / "index.html").write_text(text)


if __name__ == "__main__":
    app, module, out, *pages = sys.argv[1:]
    if out.endswith("/"):
        site(app, module, out, *pages)
    else:
        pathlib.Path(out).write_text(page(app, module))
