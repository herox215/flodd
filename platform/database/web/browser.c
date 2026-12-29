// What SQLite wants from a system, for a browser: files that database_worker.js has opened, the time and random numbers.
#include "../database.h"
#include <sqlite3.h>
#include <stdlib.h>
#include <string.h>

// Of database_worker.js. A file is a number, and -1 means that something went wrong.
#define IMPORT(name) __attribute__((import_module("host"), import_name(#name))) extern
IMPORT(find) int host_find(const char *name, size_t len);
IMPORT(read) int host_read(int file, void *to, int n, double at);
IMPORT(write) int host_write(int file, const void *from, int n, double at);
IMPORT(size) double host_size(int file);
IMPORT(cut) int host_cut(int file, double size);
IMPORT(flush) int host_flush(int file);
IMPORT(now) double host_now(void);
IMPORT(random) void host_random(void *to, int n);

typedef struct { sqlite3_file base; int file; } handle;

static int number(sqlite3_file *f) { return ((handle *)f)->file; }

static int shut(sqlite3_file *f) { (void)f; return SQLITE_OK; }

static int read_at(sqlite3_file *f, void *to, int n, sqlite3_int64 at) {
    int got = host_read(number(f), to, n, (double)at);
    if (got == n) return SQLITE_OK;
    if (got < 0) return SQLITE_IOERR_READ;
    memset((char *)to + got, 0, (size_t)(n - got));
    return SQLITE_IOERR_SHORT_READ;
}

static int write_at(sqlite3_file *f, const void *from, int n, sqlite3_int64 at) {
    return host_write(number(f), from, n, (double)at) == n ? SQLITE_OK : SQLITE_FULL;
}

static int cut(sqlite3_file *f, sqlite3_int64 size) { return host_cut(number(f), (double)size) ? SQLITE_IOERR_TRUNCATE : SQLITE_OK; }
static int flush(sqlite3_file *f, int flags) { (void)flags; return host_flush(number(f)) ? SQLITE_IOERR_FSYNC : SQLITE_OK; }

static int size_of(sqlite3_file *f, sqlite3_int64 *size) {
    double n = host_size(number(f));
    *size = (sqlite3_int64)n;
    return n < 0 ? SQLITE_IOERR_FSTAT : SQLITE_OK;
}

// The worker holds the lock for the whole database.
static int lock(sqlite3_file *f, int level) { (void)f; (void)level; return SQLITE_OK; }
static int locked(sqlite3_file *f, int *out) { (void)f; *out = 0; return SQLITE_OK; }
static int control(sqlite3_file *f, int op, void *arg) { (void)f; (void)op; (void)arg; return SQLITE_NOTFOUND; }
static int sector(sqlite3_file *f) { (void)f; return 4096; }
static int traits(sqlite3_file *f) { (void)f; return 0; }

static const sqlite3_io_methods METHODS = {1, shut, read_at, write_at, cut, flush, size_of, lock, lock, locked, control, sector, traits, 0, 0, 0, 0, 0, 0};

static int find(const char *name) { return name ? host_find(name, strlen(name)) : -1; }

static int open(sqlite3_vfs *vfs, const char *name, sqlite3_file *f, int flags, int *out) {
    (void)vfs;
    ((handle *)f)->file = find(name);
    f->pMethods = number(f) < 0 ? NULL : &METHODS;
    if (out) *out = flags;
    return number(f) < 0 ? SQLITE_CANTOPEN : SQLITE_OK;
}

// The files are always there, and an empty one stands for none.
static int discard(sqlite3_vfs *vfs, const char *name, int sync) {
    (void)vfs; (void)sync;
    int file = find(name);
    return file >= 0 && host_cut(file, 0) ? SQLITE_IOERR_DELETE : SQLITE_OK;
}

static int there(sqlite3_vfs *vfs, const char *name, int flags, int *out) {
    (void)vfs; (void)flags;
    int file = find(name);
    *out = file >= 0 && host_size(file) > 0;
    return SQLITE_OK;
}

static int full_name(sqlite3_vfs *vfs, const char *name, int n, char *out) {
    (void)vfs;
    sqlite3_snprintf(n, out, "%s", name);
    return SQLITE_OK;
}

static int randomness(sqlite3_vfs *vfs, int n, char *out) { (void)vfs; host_random(out, n); return n; }
static int rest(sqlite3_vfs *vfs, int us) { (void)vfs; return us; }
static int last_error(sqlite3_vfs *vfs, int n, char *out) { (void)vfs; (void)n; (void)out; return 0; }

// Milliseconds since noon in Greenwich on the first day of the Julian calendar's count.
static int now_whole(sqlite3_vfs *vfs, sqlite3_int64 *out) { (void)vfs; *out = (sqlite3_int64)host_now() + 210866760000000LL; return SQLITE_OK; }
static int now(sqlite3_vfs *vfs, double *out) { sqlite3_int64 ms; now_whole(vfs, &ms); *out = (double)ms / 86400000.0; return SQLITE_OK; }

static sqlite3_vfs BROWSER = {2, sizeof(handle), 128, 0, "browser", 0, open, discard, there, full_name, 0, 0, 0, 0, randomness, rest, now, last_error, now_whole, 0, 0, 0};

int sqlite3_os_init(void) { return sqlite3_vfs_register(&BROWSER, 1); }
int sqlite3_os_end(void) { return SQLITE_OK; }

#define EXPORT(name) __attribute__((export_name(#name)))

EXPORT(alloc) void *give(size_t n) { return malloc(n); }
EXPORT(free) void back(void *p) { free(p); }

// The result of `run`, also for one that went wrong: then the bytes are the reason.
static struct { uint32_t code; const void *bytes; size_t len; } result;

// `db` points at four zero bytes at first, and `path` ends with a zero.
EXPORT(run) const void *run(flodd_database **db, const char *path, const uint8_t *steps, size_t steps_len, bool change, uint32_t count, const uint8_t *body, size_t body_len) {
    const uint8_t *answer = NULL;
    const char *why = "";
    size_t len = 0;
    result.code = flodd_database_run(db, path, steps, steps_len, change, count, body, body_len, &answer, &len, &why);
    result.bytes = result.code ? (const void *)why : answer;
    result.len = result.code ? strlen(why) : len;
    return &result;
}

EXPORT(close) void close(flodd_database **db) { flodd_database_close(*db); *db = NULL; }
