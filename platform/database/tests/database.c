// Tests database.c and worker.c with the SQLite of the system: run.sh
#include "../worker.h"
#include <sqlite3.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define CHECK(x) do { if (!(x)) { printf("%s:%d: %s (%s)\n", __FILE__, __LINE__, #x, why); exit(1); } } while (0)

static uint8_t body[1 << 16];
static size_t size;
static const uint8_t *answer;
static size_t len;
static const char *why = "";

static void bytes(const void *from, size_t n) { memcpy(body + size, from, n); size += n; }
static void number(uint32_t n) { bytes(&n, 4); }
static void statement(const char *sql, uint32_t width, uint32_t times) { number((uint32_t)strlen(sql)); bytes(sql, strlen(sql) + 1); number(width); number(times); }
static void whole(int64_t n) { bytes("\1", 1); bytes(&n, 8); }
static void text(const char *s) { bytes("\3", 1); number((uint32_t)strlen(s)); bytes(s, strlen(s)); }

// STEPS is a literal; the zero at its end closes the last step.
#define RUN(db, STEPS, change, count) flodd_database_run(db, path, (const uint8_t *)STEPS, sizeof STEPS, change, count, body, size, &answer, &len, &why)

static uint32_t head(int i) { uint32_t n; memcpy(&n, answer + 4 * i, 4); return n; }
static int64_t last(void) { int64_t n; memcpy(&n, answer + 16, 8); return n; }
static int64_t value(uint32_t cell) { int64_t n; memcpy(&n, answer + 24 + 12 * cell + 4, 8); return n; }
static bool says(uint32_t cell, const char *s) {
    uint32_t kind;
    memcpy(&kind, answer + 24 + 12 * cell, 4);
    return kind == (3 | strlen(s) << 3) && !memcmp(answer + 24 + 12 * head(0) * head(1) + value(cell), s, strlen(s));
}

#define ONE "CREATE TABLE a (id INTEGER PRIMARY KEY, t TEXT UNIQUE)"
#define TWO ONE "\0ALTER TABLE a ADD COLUMN n INTEGER DEFAULT 7"

int main(int argc, char **argv) {
    CHECK(argc == 2);
    const char *path = argv[1];
    flodd_database *db = NULL;

    // One statement twice, with a quote that must not end anything.
    statement("INSERT INTO a (t) VALUES (?)", 1, 2); text("it's"); text("two");
    CHECK(RUN(&db, ONE, true, 1) == RESULT_DONE && head(2) == 2 && last() == 2);

    // A conflict takes back the whole change.
    size = 0; statement("INSERT INTO a (t) VALUES (?)", 1, 2); text("three"); text("two");
    CHECK(RUN(&db, ONE, true, 1) == RESULT_CONFLICT && strstr(why, "UNIQUE"));
    size = 0; statement("SELECT id, t FROM a WHERE id > ? ORDER BY id", 1, 1); whole(0);
    CHECK(RUN(&db, ONE, false, 1) == RESULT_DONE && head(0) == 2 && head(1) == 2 && value(0) == 1 && says(1, "it's") && value(2) == 2 && says(3, "two"));

    // A new step runs in a database that is open already, and in one that is opened again, but only once.
    size = 0; statement("SELECT * FROM a", 0, 1);
    CHECK(RUN(&db, TWO, false, 1) == RESULT_DONE && head(0) == 3 && value(2) == 7);
    flodd_database_close(db);
    db = NULL;
    CHECK(RUN(&db, TWO, false, 1) == RESULT_DONE && head(0) == 3 && head(1) == 2);
    flodd_database_close(db);

    // An older app leaves a newer database alone, and a step that fails takes back the ones before it.
    db = NULL;
    CHECK(RUN(&db, ONE, false, 1) == RESULT_REFUSED && strstr(why, "newer"));
    CHECK(RUN(&db, TWO "\0CREATE TABLE b (x)\0CREATE TABL c (x)", false, 1) == RESULT_REFUSED);
    CHECK(RUN(&db, TWO "\0CREATE TABLE b (x)", false, 1) == RESULT_DONE);
    CHECK(RUN(&db, TWO "\0CREATE TABLE b (x)\0CREATE TABLE c (x); CREATE TABLE d (x)", false, 1) == RESULT_REFUSED && strstr(why, "more than one"));

    // What the other platforms would not do either.
    size = 0; statement("DELETE FROM a", 0, 1);
    CHECK(RUN(&db, TWO "\0CREATE TABLE b (x)", false, 1) == RESULT_REFUSED);
    size = 0; statement("SELECT 1", 0, 1);
    CHECK(RUN(&db, TWO "\0CREATE TABLE b (x)", true, 1) == RESULT_REFUSED);
    size = 0; statement("SELECT ?", 1, 1);
    CHECK(RUN(&db, TWO "\0CREATE TABLE b (x)", false, 1) == RESULT_REFUSED && strstr(why, "cut off"));
    size = 0; statement("SELECT ?", 0, 1);
    CHECK(RUN(&db, TWO "\0CREATE TABLE b (x)", false, 1) == RESULT_REFUSED && strstr(why, "values"));
    flodd_database_close(db);

    // The thread keeps the order of its work, and `stop` finishes what is asked.
    for (uint32_t i = 1; i <= 100; i++) {
        size = 0; statement("INSERT INTO b VALUES (?)", 1, 1); whole(i);
        flodd_worker_ask(i, path, (const uint8_t *)TWO "\0CREATE TABLE b (x)", sizeof TWO "\0CREATE TABLE b (x)", true, 1, body, size);
    }
    uint32_t id, code;
    for (uint32_t i = 1; i <= 50; i++) {
        while (!flodd_worker_done(&id, &code, &len)) usleep(100);
        uint8_t out[24];
        CHECK(id == i && code == RESULT_DONE && len == 24);
        flodd_worker_take(out, len);
    }
    flodd_worker_stop();
    db = NULL;
    size = 0; statement("SELECT count(*), sum(x) FROM b", 0, 1);
    CHECK(RUN(&db, TWO "\0CREATE TABLE b (x)", false, 1) == RESULT_DONE && value(0) == 100 && value(1) == 5050);
    flodd_database_close(db);
    puts("database: ok");
}
