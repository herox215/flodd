#!/usr/bin/env python3
"""Leaves the fonts of an app only the letters of its languages: letters.py APP

The app names them in its flodd.json, such as `"letters": ["de", "en"]`. A word with any other letter is then drawn with the fonts of the
system, as one in Vietnamese always is. Prints the file to build with: assets/WorkSans.fonts, or a smaller one in out/fonts. Needs only
Python."""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
from about import about  # noqa: E402
from pack import Coder, Fonts, Model, plain, unwrapped, wrapped  # noqa: E402

ALL = ROOT / "assets" / "WorkSans.fonts"
# What texts in every language have: ASCII, quotes, signs and arrows. English writes café.
COMMON = "".join(map(chr, range(32, 127))) + "\u00a0§©®°·×–—‘’“”„•…€™←↑→↓−éÉ"
# The small letters beyond ASCII. The large ones follow from them.
LANGUAGES = {
    "bs": "»«čćđšž", "ca": "«»·àçèéíïòóúü", "cs": "‚»«áčďéěíňóřšťúůýž", "cy": "âêîôûŵŷäëïöü", "da": "»«æøå", "de": "‚»«äöüß", "en": "", "es": "«»áéíñóúü¡¿ªº",
    "et": "äõöüšž", "fi": "»äöåšž", "fr": "«»‹›àâæçéèêëîïôœùûüÿ", "ga": "áéíóú", "hr": "»«čćđšž", "hu": "»«áéíóöőúüű", "is": "áðéíóúýþæö", "it": "«»àèéìíîòóùú",
    "lt": "ąčęėįšųūž", "lv": "āčēģīķļņšūž", "mt": "ċġħżàèìòù", "nb": "«»æøåéèêóòôâ", "nl": "áàäéèêëíïóòôöúüĳ", "nn": "«»æøåéèêóòôâ", "no": "«»æøåéèêóòôâ",
    "pl": "«»ąćęłńóśźż", "pt": "«»àáâãçéêíóôõúüªº", "ro": "«»ăâîșțşţ", "sk": "‚»«áäčďéíĺľňóôŕšťúýž", "sl": "»«čćđšž", "sq": "«»çë", "sv": "»åäöéàü", "tr": "çğıöşüâîû",
}


def letters_of(languages):
    unknown = [language for language in languages if language not in LANGUAGES]
    if unknown:
        sys.exit(f"flodd.json: the fonts have no letters for {', '.join(unknown)}. `letters` can have {', '.join(LANGUAGES)}.")
    small = "".join(LANGUAGES[language] for language in languages)
    return set(COMMON + small + small.upper() + ("ẞ" if "ß" in small else "") + ("İ" if "tr" in languages else ""))


def fewer(fonts, letters):
    """The same fonts with just these characters and the glyphs that they are made of."""
    chars = [(char, glyph) for char, glyph in fonts.chars if chr(char) in letters]
    kept, todo = {0}, [glyph for _, glyph in chars]
    while todo:
        glyph = todo.pop()
        if glyph not in kept:
            kept.add(glyph)
            todo += [part[0] for part in fonts.faces[0][glyph].parts]
    kept = sorted(kept)
    place = {glyph: i for i, glyph in enumerate(kept)}
    out = Fonts(len(kept))
    out.outlines, out.sizes = sum(glyph < fonts.outlines for glyph in kept), fonts.sizes
    out.chars = [[char, place[glyph]] for char, glyph in chars]
    for face, glyphs in enumerate(fonts.faces):
        for to, glyph in zip(out.faces[face], kept):
            to.advance, to.dots = glyphs[glyph].advance, glyphs[glyph].dots
            to.parts = [[place[other], x, y] for other, x, y in glyphs[glyph].parts]
    # Only the classes of these glyphs, in the same order. 0 stays the one without distances.
    ways = [{old: i for i, old in enumerate(sorted({0, *(classes[glyph] for glyph in kept)}))} for classes in (fonts.left, fonts.right)]
    out.left, out.right = ([way[classes[glyph]] for glyph in kept] for way, classes in zip(ways, (fonts.left, fonts.right)))
    out.kerning = [{(ways[0][a], ways[1][b]): by for (a, b), by in pairs.items() if a in ways[0] and b in ways[1]} for pairs in fonts.kerning]
    return out


def fonts_of(app):
    """The file with the fonts for an app."""
    languages = about(app).get("letters")
    if not languages:
        return ALL
    letters, file = letters_of(languages), ALL.read_bytes()
    fonts = fewer(Model(Coder(unwrapped(file))).fonts(Fonts()), letters)
    coder = Coder()
    Model(coder).fonts(fonts)
    made = coder.done()
    if plain(Model(Coder(made)).fonts(Fonts())) != plain(fonts):
        sys.exit("The packed fonts differ, do not use them.")
    out = ROOT / "out" / "fonts" / app / ALL.name
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(wrapped(made, file[len("Flodd fonts. "):file.index(b"\n")].decode()))
    return out


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    print(fonts_of(sys.argv[1]).relative_to(ROOT))
