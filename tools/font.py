#!/usr/bin/env python3
"""Makes a font small for an app: tools/font.py FONT.ttf OUT.ttf [CHARACTERS]

CHARACTERS is a list of code points and ranges as in U+0020-007E,U+20AC, or `european` for all languages of Europe
in Latin letters. By default it is all of the font. The system's fonts draw what is left out.
Flodd reads neither hinting nor substitutions, so both are left out. Kerning is stored as one table
of classes: letters that kern alike share a row, and no pair changes. Needs the Python package fonttools."""
import collections
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import otTables
from fontTools.ttLib.tables.otBase import ValueRecord

EUROPEAN = ("U+0020-007E,U+00A0-017F,U+0218-021B,U+02C6-02DD,U+1E9E,U+2010-2026,U+2030,U+2032,U+2033,U+2039,U+203A,"
            "U+20AC,U+2122,U+2190-2193,U+2212,U+2215,U+221E,U+2248,U+2260,U+2264,U+2265")
UNREAD = ["GSUB", "GDEF", "STAT", "DSIG", "gasp", "prep", "meta"]


def slim(path, characters):
    options = subset.Options(layout_features=["kern"], hinting=False, notdef_outline=True)
    options.drop_tables += UNREAD
    font = subset.load_font(path, options)
    chosen = subset.Subsetter(options)
    chosen.populate(unicodes=subset.parse_unicodes(characters) if characters else font.getBestCmap())
    chosen.subset(font)
    return font


def kerning(font):
    """The distance for each pair of glyphs that has one. In a lookup, the first subtable that knows a pair wins."""
    pairs = collections.Counter()
    glyphs = font.getGlyphOrder()
    for lookup in font["GPOS"].table.LookupList.Lookup:
        found = {}
        for table in lookup.SubTable:
            table = getattr(table, "ExtSubTable", table)
            if table.Format == 1:
                for left, others in zip(table.Coverage.glyphs, table.PairSet):
                    for pair in others.PairValueRecord:
                        found.setdefault((left, pair.SecondGlyph), distance(pair.Value1))
                continue
            for left in table.Coverage.glyphs:
                row = table.Class1Record[table.ClassDef1.classDefs.get(left, 0)].Class2Record
                for right in glyphs:
                    found.setdefault((left, right), distance(row[table.ClassDef2.classDefs.get(right, 0)].Value1))
        pairs.update(found)
    return {pair: value for pair, value in pairs.items() if value}


def distance(value):
    return getattr(value, "XAdvance", 0)


def classes(glyphs, line_of):
    """Groups of glyphs with the same line in the table of all pairs, similar lines beside each other."""
    groups = collections.defaultdict(list)
    for glyph in glyphs:
        line = line_of(glyph)
        if any(line):
            groups[line].append(glyph)
    left = list(groups)
    ordered = [left.pop(0)]
    while left:
        ordered.append(min(left, key=lambda line: sum(a != b for a, b in zip(line, ordered[-1]))))
        left.remove(ordered[-1])
    return [groups[line] for line in ordered]


def class_of(groups, first):
    table = otTables.ClassDef()
    table.classDefs = {glyph: i for i, group in enumerate(groups, first) for glyph in group if i}
    return table


def pack_kerning(font):
    pairs = kerning(font)
    glyphs = font.getGlyphOrder()
    rows = classes(glyphs, lambda left: tuple(pairs.get((left, right), 0) for right in glyphs))
    columns = classes(glyphs, lambda right: tuple(pairs.get((left, right), 0) for left in glyphs))
    table = otTables.PairPos()
    table.Format = 2
    table.ValueFormat1, table.ValueFormat2 = 4, 0  # only how far the next glyph moves
    table.Coverage = otTables.Coverage()
    table.Coverage.glyphs = sorted((glyph for row in rows for glyph in row), key=font.getGlyphID)
    # Class 0 of the second glyph means no kerning.
    table.ClassDef1, table.ClassDef2 = class_of(rows, 0), class_of(columns, 1)
    table.Class1Count, table.Class2Count = len(rows), len(columns) + 1
    table.Class1Record = []
    for row in rows:
        record = otTables.Class1Record()
        record.Class2Record = []
        for column in [None, *columns]:
            cell = otTables.Class2Record()
            cell.Value1 = ValueRecord()
            cell.Value1.XAdvance = pairs.get((row[0], column[0]), 0) if column else 0
            record.Class2Record.append(cell)
        table.Class1Record.append(record)
    lookups = font["GPOS"].table.LookupList
    lookups.Lookup = lookups.Lookup[:1]
    lookups.Lookup[0].LookupType, lookups.Lookup[0].SubTable = 2, [table]
    for feature in font["GPOS"].table.FeatureList.FeatureRecord:
        feature.Feature.LookupListIndex = [0]
    return pairs


def main(source, out, characters=""):
    font = slim(source, EUROPEAN if characters == "european" else characters)
    pairs = pack_kerning(font) if "GPOS" in font else {}
    font.save(out)
    if pairs and kerning(TTFont(out)) != pairs:
        sys.exit("The kerning changed, do not use this font.")
    print(f"{out}: {len(font.getBestCmap())} characters, {len(pairs)} kerning pairs")


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    main(*sys.argv[1:])
