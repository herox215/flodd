// Uses heap.c for a long time, on one thread and on several that hand blocks over, and checks that no block changes under its owner
// and that the memory does not grow. With -DTHREADS and -fsanitize=thread or address
// it finds more; -DSTEPS=200000 is enough then.
#include "../heap.c"
#include <pthread.h>
#include <stdio.h>
#include <sys/resource.h>

enum { HELD = 2000, WORKERS = 4 };
#ifndef STEPS
#define STEPS 6000000
#endif
typedef struct { u64 at, len, cap, size, mark; } Vec;

static u64 next(u64 *seed) { *seed ^= *seed << 13; *seed ^= *seed >> 7; return *seed ^= *seed << 17; }
static void fail(const char *why) { fprintf(stderr, "heap.c: %s\n", why); exit(1); }
static void mark(Vec *v) { memset((void *)v->at, (int)v->mark, v->len * v->size); }
static void look(const Vec *v) {
    const unsigned char *b = (void *)v->at;
    for (u64 i = 0, n = v->len * v->size; i < n; i += 1 + n / 64) if (b[i] != (unsigned char)v->mark) fail("a block changed under its owner");
    for (int i = 0; i < GUARD; i++) if (b[v->cap * v->size + (u64)i]) fail("the word behind a block is not empty");
}

static void step(Vec *v, u64 *seed) {
    static const u64 sizes[] = {1, 1, 4, 8, 24, 80, 600};
    u64 out[3], r = next(seed);
    if (!v->at) {
        v->size = sizes[r % 7]; v->mark = r >> 8;
        u64 want = 1 + (r >> 20) % ((r >> 60) ? 40 : 3000);
        if (r & 1024) { v->at = buf_alloc_zeroed_buf(want, v->size, 0); v->cap = want; v->len = want; mark(v); return; }
        str_alloc(out, want * v->size, 0); // as bytes
        v->at = out[0]; v->cap = out[1]; v->size = 1; v->len = want;
        mark(v);
        return;
    }
    look(v);
    switch (r % 4) {
    case 0: buf_free_sized(v->at, v->cap, v->size); v->at = 0; return;
    case 1:
        if (v->cap * v->size > 1 << 20) { buf_free_sized(v->at, v->cap, v->size); v->at = 0; return; }
        buf_grow_val(out, v->at, v->len, v->cap, v->size, 0);
        v->at = out[0]; v->cap = out[1]; look(v);
        if (v->len < v->cap) { v->len++; mark(v); }
        return;
    case 2:
        if (v->size == 1 && v->cap > 4096) { // a long text that gets longer
            str_realloc_uncached(out, v->at, v->len, v->cap, v->cap + 1 + r % 9000, 0);
            v->at = out[0]; v->cap = out[1]; look(v);
            if (v->cap > 1 << 20) { buf_free_sized(v->at, v->cap, v->size); v->at = 0; }
            return;
        }
        buf_regrow_u8_val(out, v->at, v->len, v->cap, v->size, v->len + r % 9, 0, 0);
        v->at = out[0]; if (v->len > out[1]) v->len = out[1];
        v->cap = out[2];
        return;
    default:
        buf_copy_val_aligned(out, v->at, v->len, v->len, v->size, 8, 0);
        buf_free_sized(v->at, v->cap, v->size);
        v->at = out[0]; v->len = out[1]; v->cap = out[2];
    }
}

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static Vec shared[64];

static void *work(void *given) {
    u64 seed = 88172645463325252ull + (u64)given;
    Vec *held = calloc(HELD, sizeof *held);
    for (int i = 0; i < STEPS / WORKERS; i++) {
        Vec *v = &held[next(&seed) % HELD];
        step(v, &seed);
        if (given && i % 16 == 0) { // gives one block to another thread and takes one
            pthread_mutex_lock(&lock);
            Vec *other = &shared[next(&seed) % 64], hand = *other;
            *other = *v; *v = hand;
            pthread_mutex_unlock(&lock);
        }
    }
    for (int i = 0; i < HELD; i++) if (held[i].at) { look(&held[i]); buf_free_sized(held[i].at, held[i].cap, held[i].size); }
    free(held);
    return 0;
}

static long most(void) { struct rusage r; getrusage(RUSAGE_SELF, &r); return r.ru_maxrss; }

int main(void) {
    work(0);
    long first = most();
    for (int i = 0; i < 4; i++) work(0);
    if (most() > first + first / 5) { fprintf(stderr, "heap.c: %ld and then %ld KB\n", first, most()); return 1; }
#ifdef THREADS
    pthread_t threads[WORKERS];
    for (u64 i = 0; i < WORKERS; i++) pthread_create(&threads[i], 0, work, (void *)(i + 1));
    for (int i = 0; i < WORKERS; i++) pthread_join(threads[i], 0);
    for (int i = 0; i < 64; i++) if (shared[i].at) buf_free_sized(shared[i].at, shared[i].cap, shared[i].size);
#endif
    printf("ok: heap.c, %ld KB after the first round and %ld KB at the end\n", first, most());
}
