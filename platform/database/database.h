// SQLite for the orders QUERY and CHANGE of packages/flodd/embed_work.blood, where a host can call it from C.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct flodd_database flodd_database;

// Results as in embed_work.blood.
enum { FLODD_DONE = 0, FLODD_STORAGE = 4, FLODD_REFUSED = 5, FLODD_CONFLICT = 7 };

// Carries out one order in the database file `path`. `*db` is NULL at first and then stays open for the next order. On
// success `*answer` holds `*len` bytes, which belong to the database until its next order, and otherwise `*why` the reason in
// words. One database belongs to one thread at a time.
uint32_t flodd_database_run(flodd_database **db, const char *path, const uint8_t *steps, size_t steps_len, bool change,
                              uint32_t count, const uint8_t *body, size_t body_len, const uint8_t **answer, size_t *len, const char **why);
void flodd_database_close(flodd_database *db);
