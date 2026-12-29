#include "worker.h"
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct job {
    struct job *next;
    uint32_t id, count, code;
    bool change;
    char *path;
    uint8_t *steps, *body; // `body` becomes the answer
    size_t steps_len, body_len;
} job;

typedef struct { job *first, **last; } line;

typedef struct open_file { struct open_file *next; char *path; flodd_database *db; } open_file;

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t call = PTHREAD_COND_INITIALIZER;
static line asked = {NULL, &asked.first}, done = {NULL, &done.first};
static pthread_t thread;
static bool running, stopping;
void (*flodd_worker_ready)(void);

static void put(line *l, job *j) { j->next = NULL; *l->last = j; l->last = &j->next; }

static job *take(line *l) {
    job *j = l->first;
    if (j && !(l->first = j->next)) l->last = &l->first;
    return j;
}

// An app without memory cannot go on, here as in Blood.
static void *kept(const void *from, size_t len) {
    void *to = malloc(len ? len : 1);
    if (!to) abort();
    if (len) memcpy(to, from, len);
    return to;
}

static void drop(job *j) { free(j->path); free(j->steps); free(j->body); free(j); }

static void carry_out(job *j, open_file **files) {
    open_file *f = *files;
    while (f && strcmp(f->path, j->path)) f = f->next;
    if (!f) {
        f = kept(&(open_file){*files, kept(j->path, strlen(j->path) + 1), NULL}, sizeof *f);
        *files = f;
    }
    const uint8_t *answer = NULL;
    const char *why = "";
    size_t len = 0;
    j->code = flodd_database_run(&f->db, j->path, j->steps, j->steps_len, j->change, j->count, j->body, j->body_len, &answer, &len, &why);
    if (j->code) fprintf(stderr, "flodd: the database refused: %s\n", why);
    free(j->body);
    j->body = kept(answer, len);
    j->body_len = len;
}

static void *work(void *none) {
    open_file *files = NULL;
    pthread_mutex_lock(&lock);
    for (;;) {
        job *j = take(&asked);
        if (!j && stopping) break;
        if (!j) { pthread_cond_wait(&call, &lock); continue; }
        pthread_mutex_unlock(&lock);
        carry_out(j, &files);
        pthread_mutex_lock(&lock);
        put(&done, j);
        if (flodd_worker_ready && !stopping) flodd_worker_ready();
    }
    pthread_mutex_unlock(&lock);
    for (open_file *f; (f = files); ) {
        files = f->next;
        flodd_database_close(f->db);
        free(f->path);
        free(f);
    }
    return none;
}

void flodd_worker_ask(uint32_t id, const char *path, const uint8_t *steps, size_t steps_len, bool change, uint32_t count, const uint8_t *body, size_t body_len) {
    job *j = kept(&(job){NULL, id, count, 0, change, kept(path, strlen(path) + 1), kept(steps, steps_len), kept(body, body_len), steps_len, body_len}, sizeof *j);
    pthread_mutex_lock(&lock);
    put(&asked, j);
    if (!running && pthread_create(&thread, NULL, work, NULL)) abort();
    running = true;
    pthread_cond_signal(&call);
    pthread_mutex_unlock(&lock);
}

bool flodd_worker_done(uint32_t *id, uint32_t *code, size_t *len) {
    pthread_mutex_lock(&lock);
    job *j = done.first;
    if (j) { *id = j->id; *code = j->code; *len = j->body_len; }
    pthread_mutex_unlock(&lock);
    return j;
}

void flodd_worker_take(uint8_t *out, size_t len) {
    pthread_mutex_lock(&lock);
    job *j = take(&done);
    pthread_mutex_unlock(&lock);
    if (!j) return;
    memcpy(out, j->body, len < j->body_len ? len : j->body_len);
    drop(j);
}

void flodd_worker_stop(void) {
    pthread_mutex_lock(&lock);
    bool was = running;
    stopping = true;
    pthread_cond_signal(&call);
    pthread_mutex_unlock(&lock);
    if (was) pthread_join(thread, NULL);
    for (job *j; (j = take(&done)); ) drop(j);
    running = stopping = false;
}
