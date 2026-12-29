"""What an app that `flodd create` made says of itself in its flodd.json: title, description, id and language.
The examples have no such file.

    python3 tools/about.py APP MANIFEST    puts the title in an AndroidManifest.xml and prints the id, or nothing without a file
"""
import json
import pathlib
import re
import sys
from xml.sax.saxutils import quoteattr

ROOT = pathlib.Path(__file__).resolve().parent.parent


def about(app):
    file = ROOT / "examples" / app / "flodd.json"
    return json.loads(file.read_text()) if file.is_file() else {}


def main(app, manifest):
    facts = about(app)
    if not facts:
        return
    # In a resource, @ and ? at the start and every backslash and apostrophe mean something else.
    title = re.sub(r"^[@?]|[\\\\'\"]", lambda m: "\\" + m[0], facts["title"])
    path = pathlib.Path(manifest)
    path.write_text(re.sub(r'android:label="[^"]*"', lambda _: f"android:label={quoteattr(title)}", path.read_text(), count=1))
    print(facts["id"])


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
