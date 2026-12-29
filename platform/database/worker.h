// Runs the orders of database.h on a thread of its own, one after the other, so that the app never waits.
#pragma once
#include "database.h"

// Takes an order for the database file `path`, whose folder must be there. Everything is copied.
void flodd_worker_ask(uint32_t id, const char *path, const uint8_t *steps, size_t steps_len, bool change, uint32_t count, const uint8_t *body, size_t body_len);

// Answers whether an order is done and then its number, its result and the length of its answer. `flodd_worker_take`
// copies that answer to `out` and goes on to the next one.
bool flodd_worker_done(uint32_t *id, uint32_t *code, size_t *len);
void flodd_worker_take(uint8_t *out, size_t len);

// Called on the worker's thread after each order that is done, for hosts that sleep until something happens. NULL at first.
extern void (*flodd_worker_ready)(void);

// Finishes all orders and closes the databases. Call it before the app ends.
void flodd_worker_stop(void);
