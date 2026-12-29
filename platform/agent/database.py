"""Databases of an app without a window. They are only in memory, but follow the rules of platform/database/database.c, so
a wrong statement fails here as it does on a phone."""
import sqlite3
import struct

DONE, REFUSED, CONFLICT = 0, 5, 7
NONE, INT, REAL, TEXT, BLOB = range(5)


class Wrong(Exception):
    """The order breaks a rule that SQLite does not know."""


class Database:
    def __init__(self):
        self.sql = sqlite3.connect(":memory:", isolation_level=None)
        self.sql.text_factory = lambda b: str(b, "utf-8", "replace")
        self.sql.execute("PRAGMA foreign_keys = ON")

    def order(self, steps, change, count, body):
        """Carries out an order and answers its code, its bytes and why it failed."""
        try:
            self.grow([s.decode() for s in steps.split(b"\0")[:-1]])
            self.sql.execute("BEGIN" if change else "PRAGMA query_only = ON")
            answer = self.run(change, count, body)
            if change:
                self.sql.execute("COMMIT")
            return DONE, answer, ""
        except sqlite3.IntegrityError as e:
            return CONFLICT, b"", str(e)
        except (sqlite3.Error, sqlite3.Warning, Wrong) as e:
            return REFUSED, b"", str(e)
        finally:
            if self.sql.in_transaction:
                self.sql.execute("ROLLBACK")
            self.sql.execute("PRAGMA query_only = OFF")

    def grow(self, steps):
        """Runs the steps that this database has not had, all or none."""
        had, = self.sql.execute("PRAGMA user_version").fetchone()
        if len(steps) < had:
            raise Wrong("the database comes from a newer version of the app")
        if len(steps) == had:
            return
        self.sql.execute("PRAGMA foreign_keys = OFF")
        try:
            self.sql.execute("BEGIN")
            for step in steps[had:]:
                self.sql.execute(step).fetchall()
            self.sql.execute(f"PRAGMA user_version = {len(steps)}")
            self.sql.execute("COMMIT")
        finally:
            if self.sql.in_transaction:
                self.sql.execute("ROLLBACK")
            self.sql.execute("PRAGMA foreign_keys = ON")

    def run(self, change, count, body):
        at, columns, rows, changed, last = 0, 0, 0, 0, 0
        cells, heap = bytearray(), bytearray()

        def take(form):
            nonlocal at
            found = struct.unpack_from("<" + form, body, at)
            at += struct.calcsize("<" + form)
            return found

        def value():
            kind, = take("B")
            if kind in (INT, REAL):
                return take("q" if kind == INT else "d")[0]
            if kind in (TEXT, BLOB):
                raw, = take(f"{take('I')[0]}s")
                return raw.decode() if kind == TEXT else raw
            return None

        for _ in range(count):
            size, = take("I")
            raw, width, times = take(f"{size + 1}sII")
            for _ in range(times):
                run = self.sql.execute(raw[:-1].decode(), [value() for _ in range(width)])
                if change and run.description:
                    raise Wrong("a change cannot answer rows")
                for row in run:
                    columns, rows = len(row), rows + 1
                    for v in row:
                        cells += self.cell(v, heap)
                changed += max(run.rowcount, 0) if change else 0
        last, = self.sql.execute("SELECT last_insert_rowid()").fetchone()
        return struct.pack("<4Iq", columns, rows, changed, 0, last) + cells + heap

    @staticmethod
    def cell(v, heap):
        if v is None:
            return struct.pack("<Iq", NONE, 0)
        if isinstance(v, (int, float)):
            return struct.pack("<Iq", INT, v) if isinstance(v, int) else struct.pack("<Id", REAL, v)
        raw, start = v.encode() if isinstance(v, str) else v, len(heap)
        heap += raw
        return struct.pack("<Iq", (TEXT if isinstance(v, str) else BLOB) | len(raw) << 3, start)
