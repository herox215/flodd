#include "database.h"
#include <sqlite3.h>
#include <stdlib.h>
#include <string.h>

enum { KEPT = 16, HEAD = 24, CELL = 12, INT = 1, REAL = 2, TEXT = 3, BLOB = 4 };

typedef struct { uint8_t *bytes; size_t len, room; } buffer;

struct flodd_database {
    sqlite3 *sql;
    size_t steps_len; // of the steps that have run
    struct { char *text; sqlite3_stmt *run; uint64_t used; } kept[KEPT]; // prepared statements, for the next time
    sqlite3_stmt *begin, *commit; // the same for every change
    uint64_t clock;
    buffer cells, heap; // stay for the next answer
    uint32_t code; // why the order failed, for the app
    const char *why; // and for its developer
};

// What is left of an order. After `bad` nothing more is read.
typedef struct { const uint8_t *at, *end; bool bad; } reader;

static const uint8_t *take(reader *r, size_t n) {
    if (r->bad || (size_t)(r->end - r->at) < n) { r->bad = true; return NULL; }
    const uint8_t *from = r->at;
    r->at += n;
    return from;
}

// All hosts have the lowest byte first, as the orders do.
static uint32_t number(reader *r) {
    uint32_t n = 0;
    const uint8_t *from = take(r, sizeof n);
    if (from) memcpy(&n, from, sizeof n);
    return n;
}

// Room for `n` more bytes, or NULL without memory.
static uint8_t *more(buffer *b, size_t n) {
    if (b->room - b->len < n) {
        size_t room = b->room * 2 > b->len + n ? b->room * 2 : b->len + n + 1024;
        uint8_t *bytes = realloc(b->bytes, room);
        if (!bytes) return NULL;
        b->bytes = bytes;
        b->room = room;
    }
    uint8_t *at = b->bytes + b->len;
    b->len += n;
    return at;
}

static bool refuse(flodd_database *db, uint32_t code, const char *why) {
    db->code = code;
    db->why = why;
    return false;
}

static bool wrong(flodd_database *db, const char *why) { return refuse(db, RESULT_REFUSED, why); }

// The last call of SQLite went wrong. Its words last only until the next call, so they are copied.
static bool failed(flodd_database *db) {
    static _Thread_local char words[256];
    sqlite3_snprintf(sizeof words, words, "%s", sqlite3_errmsg(db->sql));
    switch (sqlite3_errcode(db->sql)) {
        case SQLITE_CONSTRAINT: return refuse(db, RESULT_CONFLICT, words);
        case SQLITE_ERROR: case SQLITE_MISMATCH: case SQLITE_RANGE: case SQLITE_TOOBIG: return wrong(db, words);
        default: return refuse(db, RESULT_STORAGE, words);
    }
}

static bool simple(flodd_database *db, const char *text) { return sqlite3_exec(db->sql, text, NULL, NULL, NULL) == SQLITE_OK || failed(db); }

static bool prepare(flodd_database *db, const char *text, size_t len, sqlite3_stmt **run) {
    const char *rest;
    if (sqlite3_prepare_v2(db->sql, text, (int)len + 1, run, &rest) != SQLITE_OK) return failed(db);
    if (!*run) return wrong(db, "there is no statement");
    while (*rest == ' ' || *rest == '\n' || *rest == '\t' || *rest == ';') rest++;
    if (!*rest) return true;
    sqlite3_finalize(*run);
    *run = NULL;
    return wrong(db, "more than one statement");
}

static sqlite3_stmt *statement(flodd_database *db, const char *text, size_t len) {
    int oldest = 0;
    for (int i = 0; i < KEPT; i++) {
        if (db->kept[i].text && strlen(db->kept[i].text) == len && !memcmp(db->kept[i].text, text, len)) {
            db->kept[i].used = ++db->clock;
            return db->kept[i].run;
        }
        if (db->kept[i].used < db->kept[oldest].used) oldest = i;
    }
    sqlite3_stmt *run;
    if (!prepare(db, text, len, &run)) return NULL;
    char *copy = malloc(len + 1);
    if (!copy) { sqlite3_finalize(run); refuse(db, RESULT_STORAGE, "no memory"); return NULL; }
    memcpy(copy, text, len);
    copy[len] = 0;
    sqlite3_finalize(db->kept[oldest].run);
    free(db->kept[oldest].text);
    db->kept[oldest].text = copy;
    db->kept[oldest].run = run;
    db->kept[oldest].used = ++db->clock;
    return run;
}

// The values stay where they are in the order until the statement has run.
static bool bind(flodd_database *db, sqlite3_stmt *run, uint32_t width, reader *r) {
    for (int i = 1; i <= (int)width; i++) {
        const uint8_t *kind = take(r, 1), *from;
        int code = SQLITE_OK;
        if (!kind) return wrong(db, "the order is cut off");
        if (*kind == INT || *kind == REAL) {
            int64_t whole = 0;
            double real = 0;
            if ((from = take(r, 8))) { memcpy(&whole, from, 8); memcpy(&real, from, 8); }
            code = *kind == INT ? sqlite3_bind_int64(run, i, whole) : sqlite3_bind_double(run, i, real);
        } else if (*kind == TEXT || *kind == BLOB) {
            uint32_t len = number(r);
            if ((from = take(r, len)))
                code = *kind == TEXT ? sqlite3_bind_text(run, i, (const char *)from, (int)len, SQLITE_STATIC) : sqlite3_bind_blob(run, i, from, (int)len, SQLITE_STATIC);
        } else code = sqlite3_bind_null(run, i);
        if (r->bad) return wrong(db, "the order is cut off");
        if (code != SQLITE_OK) return failed(db);
    }
    return true;
}

// Adds the row that the statement stands on.
static bool row(flodd_database *db, sqlite3_stmt *run, int columns) {
    uint8_t *cell = more(&db->cells, (size_t)columns * CELL);
    if (!cell) return refuse(db, RESULT_STORAGE, "no memory");
    for (int i = 0; i < columns; i++, cell += CELL) {
        uint32_t kind = 0;
        int64_t value = 0;
        switch (sqlite3_column_type(run, i)) {
            case SQLITE_INTEGER: kind = INT; value = sqlite3_column_int64(run, i); break;
            case SQLITE_FLOAT: { double real = sqlite3_column_double(run, i); kind = REAL; memcpy(&value, &real, 8); break; }
            case SQLITE_NULL: break;
            default: {
                bool text = sqlite3_column_type(run, i) == SQLITE_TEXT;
                const void *from = text ? (const void *)sqlite3_column_text(run, i) : sqlite3_column_blob(run, i);
                size_t len = (size_t)sqlite3_column_bytes(run, i);
                value = (int64_t)db->heap.len; // counted from the end of the cells
                uint8_t *to = more(&db->heap, len);
                if ((len && !from) || !to) return refuse(db, RESULT_STORAGE, "no memory");
                if (len) memcpy(to, from, len);
                kind = (text ? TEXT : BLOB) | (uint32_t)len << 3;
            }
        }
        memcpy(cell, &kind, 4);
        memcpy(cell + 4, &value, 8);
    }
    return true;
}

// Runs the statements of an order. A change may not answer rows, and a query may not change anything, because Android's
// SQLite has other calls for each.
static bool statements(flodd_database *db, bool change, uint32_t count, reader *r, uint32_t *columns, uint32_t *rows, uint32_t *changed) {
    for (uint32_t n = 0; n < count; n++) {
        uint32_t len = number(r);
        const char *text = (const char *)take(r, (size_t)len + 1);
        uint32_t width = number(r), times = number(r);
        if (r->bad) return wrong(db, "the order is cut off");
        sqlite3_stmt *run = statement(db, text, len);
        if (!run) return false;
        if ((uint32_t)sqlite3_bind_parameter_count(run) != width) return wrong(db, "there are more or fewer values than ?");
        if (!change && !sqlite3_stmt_readonly(run)) return wrong(db, "a query cannot change anything");
        if (change && sqlite3_column_count(run)) return wrong(db, "a change cannot answer rows");
        for (uint32_t i = 0; i < times; i++) {
            bool good = bind(db, run, width, r);
            int before = sqlite3_total_changes(db->sql), code = SQLITE_DONE;
            while (good && (code = sqlite3_step(run)) == SQLITE_ROW) {
                *columns = (uint32_t)sqlite3_column_count(run); // only now, because another table can have changed it
                good = row(db, run, (int)*columns);
                ++*rows;
            }
            if (good && code != SQLITE_DONE) good = failed(db);
            // Of the statement itself, without what its triggers did.
            if (good && sqlite3_total_changes(db->sql) != before) *changed += (uint32_t)sqlite3_changes(db->sql);
            sqlite3_reset(run);
            sqlite3_clear_bindings(run);
            if (!good) return false;
        }
    }
    return true;
}

static bool again(flodd_database *db, sqlite3_stmt **run, const char *text) {
    if (!*run && sqlite3_prepare_v3(db->sql, text, -1, SQLITE_PREPARE_PERSISTENT, run, NULL) != SQLITE_OK) return failed(db);
    sqlite3_step(*run);
    return sqlite3_reset(*run) == SQLITE_OK || failed(db);
}

static void forget(flodd_database *db) {
    sqlite3_finalize(db->begin);
    sqlite3_finalize(db->commit);
    db->begin = db->commit = NULL;
    for (int i = 0; i < KEPT; i++) {
        sqlite3_finalize(db->kept[i].run);
        free(db->kept[i].text);
        db->kept[i].text = NULL;
        db->kept[i].run = NULL;
    }
}

// The number of a pragma, or -1.
static int64_t pragma(flodd_database *db, const char *text) {
    sqlite3_stmt *run;
    int64_t n = -1;
    if (sqlite3_prepare_v2(db->sql, text, -1, &run, NULL) != SQLITE_OK) return n;
    if (sqlite3_step(run) == SQLITE_ROW) n = sqlite3_column_int64(run, 0);
    sqlite3_finalize(run);
    return n;
}

// Runs the steps that this database has not had, all or none. References between tables are not checked meanwhile, so
// that a step can make a table anew.
static bool grow(flodd_database *db, const uint8_t *steps, size_t len) {
    if (len == db->steps_len) return true;
    forget(db);
    if (!simple(db, "PRAGMA foreign_keys = OFF") || !simple(db, "BEGIN IMMEDIATE")) return false;
    int64_t had = pragma(db, "PRAGMA user_version"), n = 0;
    bool good = had >= 0 || failed(db);
    for (size_t at = 0; good && at < len; n++) {
        const char *step = (const char *)steps + at;
        size_t size = strlen(step);
        at += size + 1;
        if (n < had) continue;
        sqlite3_stmt *run;
        good = prepare(db, step, size, &run);
        if (!good) break;
        while (sqlite3_step(run) == SQLITE_ROW) { }
        good = sqlite3_finalize(run) == SQLITE_OK || failed(db);
    }
    if (good && n < had) good = wrong(db, "the database comes from a newer version of the app");
    if (good && n > had) {
        char text[48];
        sqlite3_snprintf(sizeof text, text, "PRAGMA user_version = %lld", (long long)n);
        good = simple(db, text);
    }
    good = good && simple(db, "COMMIT");
    if (!good) sqlite3_exec(db->sql, "ROLLBACK", NULL, NULL, NULL);
    sqlite3_exec(db->sql, "PRAGMA foreign_keys = ON", NULL, NULL, NULL);
    if (good) db->steps_len = len;
    return good;
}

static bool order(flodd_database *db, const uint8_t *steps, size_t steps_len, bool change, uint32_t count, reader *r) {
    if (!grow(db, steps, steps_len)) return false;
    db->cells.len = db->heap.len = 0;
    if (!more(&db->cells, HEAD)) return refuse(db, RESULT_STORAGE, "no memory");
    uint32_t head[4] = {0};
    if (change && !again(db, &db->begin, "BEGIN IMMEDIATE")) return false;
    bool good = statements(db, change, count, r, &head[0], &head[1], &head[2]);
    if (change && good) good = again(db, &db->commit, "COMMIT");
    // A conflict can have ended the transaction already.
    if (change && !good && !sqlite3_get_autocommit(db->sql)) sqlite3_exec(db->sql, "ROLLBACK", NULL, NULL, NULL);
    if (!good) return false;
    int64_t last = sqlite3_last_insert_rowid(db->sql);
    memcpy(db->cells.bytes, head, sizeof head);
    memcpy(db->cells.bytes + sizeof head, &last, sizeof last);
    uint8_t *to = more(&db->cells, db->heap.len);
    if (!to) return refuse(db, RESULT_STORAGE, "no memory");
    if (db->heap.len) memcpy(to, db->heap.bytes, db->heap.len);
    return true;
}

// A log beside the file makes changes fast and lets others read meanwhile. With NORMAL it survives a crash of the app
// whole, and without power the last changes can be missing, but never a part of one.
static flodd_database *start(const char *path, const char **why) {
    flodd_database *db = calloc(1, sizeof *db);
    if (!db) { *why = "no memory"; return NULL; }
    bool good = sqlite3_open_v2(path, &db->sql, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX, NULL) == SQLITE_OK || failed(db);
    if (good) sqlite3_busy_timeout(db->sql, 5000);
#ifdef __wasm__
    // The browser has no memory that tabs share, and database.js lets in only one at a time.
    good = good && simple(db, "PRAGMA locking_mode = EXCLUSIVE");
#endif
    good = good && simple(db, "PRAGMA journal_mode = WAL") && simple(db, "PRAGMA synchronous = NORMAL") && simple(db, "PRAGMA foreign_keys = ON");
    if (good) return db;
    *why = db->why;
    flodd_database_close(db);
    return NULL;
}

uint32_t flodd_database_run(flodd_database **db, const char *path, const uint8_t *steps, size_t steps_len, bool change,
                              uint32_t count, const uint8_t *body, size_t body_len, const uint8_t **answer, size_t *len, const char **why) {
    if (!*db && !(*db = start(path, why))) return RESULT_STORAGE;
    reader r = {body, body + body_len, false};
    if (!order(*db, steps, steps_len, change, count, &r)) { *why = (*db)->why; return (*db)->code; }
    *answer = (*db)->cells.bytes;
    *len = (*db)->cells.len;
    return RESULT_DONE;
}

void flodd_database_close(flodd_database *db) {
    if (!db) return;
    forget(db);
    sqlite3_close(db->sql);
    free(db->cells.bytes);
    free(db->heap.bytes);
    free(db);
}
