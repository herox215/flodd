// The app's `compute` for the order COMPUTE, on a thread for each task. See platform/compute/embed_compute.blood.
#include "desk.h"
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#ifdef __APPLE__
#include <dispatch/dispatch.h>
#else
#include <glib.h>
#endif

uint64_t fl_compute(const uint8_t *task, size_t len);
uint64_t fl_computed(uint64_t found, uint8_t *out, size_t len);

enum { STACK = 8 << 20 }; // as the main thread has

typedef struct { uint32_t id; uint8_t *bytes; size_t len; } Task; // `bytes` become the answer, or NULL when it broke off

// The app ignores what it cancelled.
static void hand_in(Task *t) {
    desk_answer(t->id, t->bytes ? RESULT_DONE : RESULT_REFUSED, NULL, 0, t->bytes, t->len);
    free(t->bytes);
    free(t);
}

#ifdef __APPLE__
static void on_main(void *task) { hand_in(task); }
#else
static gboolean on_main(void *task) { hand_in(task); return G_SOURCE_REMOVE; }
#endif

static void *work(void *task) {
    Task *t = task;
    uint64_t found = fl_compute(t->bytes, t->len);
    free(t->bytes);
    t->len = found ? (size_t)fl_computed(found, NULL, 0) : 0;
    t->bytes = t->len ? malloc(t->len) : NULL;
    if (t->bytes) fl_computed(found, t->bytes, t->len);
#ifdef __APPLE__
    dispatch_async_f(dispatch_get_main_queue(), t, on_main);
#else
    g_idle_add(on_main, t);
#endif
    return NULL;
}

void compute_order(uint32_t id, const uint8_t *body, size_t len) {
    Task *t = malloc(sizeof *t);
    uint8_t *bytes = malloc(len ? len : 1);
    if (!t || !bytes) abort(); // as in Blood
    memcpy(bytes, body, len);
    *t = (Task){id, bytes, len};
    pthread_attr_t how;
    pthread_t thread;
    pthread_attr_init(&how);
    pthread_attr_setstacksize(&how, STACK);
    pthread_attr_setdetachstate(&how, PTHREAD_CREATE_DETACHED);
    if (pthread_create(&thread, &how, work, t)) { free(t->bytes); t->bytes = NULL; hand_in(t); }
    pthread_attr_destroy(&how);
}
