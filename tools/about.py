"""What an app that `flodd create` made says of itself in its flodd.json: title, description, id and language.
The examples have no such file.

    python3 tools/about.py APP MANIFEST    puts the title in an AndroidManifest.xml and prints the id, or nothing without a file
    python3 tools/about.py APP links       prints what links to the app begin with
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


def links(app):
    """What the links begin with that open the app: `name://` or `https://example.org/app/`."""
    all_links = about(app).get("links", [])
    for link in all_links:
        if not re.fullmatch(r"https://[a-z0-9.-]+/([\w./~-]*/)?|(?!https?:)[a-z][a-z0-9+.-]*://", link):
            sys.exit(f'{app}/flodd.json: "links" has {link!r}. A link begins with a word of the app, such as "greenhouse://", or with "https://example.org/", with a / at its end.')
    return all_links


def filters(app):
    """The same for an AndroidManifest.xml. Android asks the website whether it knows the app, see docs/guide.md."""
    out = ""
    for link in links(app):
        scheme, rest = link.split("://")
        host, _, path = rest.partition("/")
        more = f' android:host="{host}" android:pathPrefix="/{path}"' if host else ""
        out += (f'<intent-filter{" android:autoVerify=" + chr(34) + "true" + chr(34) if host else ""}><action android:name="android.intent.action.VIEW" />'
                '<category android:name="android.intent.category.DEFAULT" /><category android:name="android.intent.category.BROWSABLE" />'
                f'<data android:scheme="{scheme}"{more} /></intent-filter>')
    return out


def main(app, manifest):
    facts = about(app)
    if not facts:
        return
    # In a resource, @ and ? at the start and every backslash and apostrophe mean something else.
    title = re.sub(r"^[@?]|[\\\\'\"]", lambda m: "\\" + m[0], facts["title"])
    path = pathlib.Path(manifest)
    text = re.sub(r'android:label="[^"]*"', lambda _: f"android:label={quoteattr(title)}", path.read_text(), count=1)
    if links(app):
        # The app that is open takes the link, instead of a second one.
        text = text.replace("<activity ", '<activity android:launchMode="singleTask" ', 1).replace("</activity>", filters(app) + "</activity>", 1)
    path.write_text(text)
    print(facts["id"])


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    if sys.argv[2] == "links":
        print(*links(sys.argv[1]))
    else:
        main(*sys.argv[1:])
