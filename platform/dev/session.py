"""What `flodd use` knows of an app that dev.py shows, and how a request gets to it: files in out/dev/APP-KIND. `session.json` says
where the app runs and which code it has. Requests and answers lie in the folder that the app watches anyway, see core.c, so no
port is open for them."""
import hashlib
import json
import os
import pathlib
import time

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "out" / "dev"


def digest(stamps):
    """The state of the files, to tell whether the app already has the newest."""
    return hashlib.sha256("\n".join(f"{path} {at}" for path, at in sorted(stamps.items())).encode()).hexdigest()


def put(folder, name, body):
    """Renamed when it is complete, because somebody may look at any time."""
    part = folder / f"{name}-part"
    part.write_bytes(body)
    part.replace(folder / name)


class Session:
    """Written by dev.py, from its start to its end."""

    def __init__(self, app, kind, files, kinds, **facts):
        self.folder = OUT / f"{app}-{kind}"
        self.kinds = kinds
        self.facts = {"app": app, "kind": kind, "pid": os.getpid(), "source": str(files.source or ""), "kinds": sorted(kinds), "digest": "", "trouble": "", "stopped": 0, **facts}
        self.folder.mkdir(parents=True, exist_ok=True)
        (self.folder / "steps").unlink(missing_ok=True)  # what `flodd use` did in the app before
        self.write()

    def write(self):
        put(self.folder, "session.json", json.dumps(self.facts).encode())

    def stopped(self, code):
        """The app ended with an error, and starts again after the next change or a `restart`."""
        self.facts["stopped"] = code
        self.write()

    def shows(self, stamps, trouble=""):
        """The app has the code of these files, or `trouble` says why it goes on with older code."""
        self.facts |= {"digest": digest(stamps), "trouble": trouble or "", "stopped": 0 if not trouble else self.facts["stopped"]}
        self.write()

    def end(self):
        (self.folder / "session.json").unlink(missing_ok=True)


def read(folder):
    """The facts of a session that still runs. Raises OSError or ValueError when it has ended."""
    facts = json.loads((folder / "session.json").read_text())
    os.kill(facts["pid"], 0)
    return facts


def sessions():
    """What of all sessions still runs, the newest first."""
    found = []
    for path in OUT.glob("*/session.json"):
        try:
            found.append((path.stat().st_mtime, path.parent, read(path.parent)))
        except (OSError, ValueError):
            pass  # it was killed, or ends right now
    return [(folder, facts) for _, folder, facts in sorted(found, key=lambda f: f[0], reverse=True)]


def wait_for(path, seconds, gone=lambda: False):
    """The bytes of a file as soon as it is there, which then goes away. None when it does not come."""
    end = time.monotonic() + seconds
    while True:
        try:
            body = path.read_bytes()
            path.unlink()
            return body
        except FileNotFoundError:
            pass
        if time.monotonic() > end or gone():
            return None
        time.sleep(0.004)
