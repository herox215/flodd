// The threads for the steps of falling solids, see embed_matter.blood. Only apps with `Space.matter` get it. A host includes this in place of a change to its
// frame: from here on its fl_frame also hands over the work for the next step and brings back what is done. The page never waits for it.
#pragma once
#include <pthread.h>
#include <stdatomic.h>
#include <stdbool.h>
#include <stdio.h>
#include <unistd.h>
#ifdef __ANDROID__
#include <android/looper.h>
#include <dlfcn.h>
#include <sys/eventfd.h>
#include <sys/resource.h>
#include <time.h>
#endif

uint64_t fl_matter_lend(uint64_t app, uint64_t number);
void fl_matter_step(uint64_t job);
void fl_matter_return(uint64_t app, uint64_t number, uint64_t job);
void fl_matter_end(uint64_t app);

static struct {
    pthread_mutex_t lock;
    pthread_cond_t go, done;
    uint64_t app, number, job; // job 0: the thread has nothing to do. Only the main thread changes these.
    bool there, busy;
} crew = {.lock = PTHREAD_MUTEX_INITIALIZER, .go = PTHREAD_COND_INITIALIZER, .done = PTHREAD_COND_INITIALIZER};

// More threads take part in a step, on as many cores as are nearly as fast as the fastest one. Between the jobs of a step, which are some hundred microseconds
// apart, they do not sleep, because to wake them would take longer than the job. After the step they do.
enum { HANDS = 4 };
typedef void (*Job)(uint64_t number, void *data);
static struct {
    Job job;
    void *data;
    uint64_t count;
    _Atomic uint64_t next, left;
    _Atomic uint32_t round, in; // An odd round has jobs. `in` hands may still look at them.
    atomic_bool on;
    pthread_mutex_t lock;
    pthread_cond_t go;
    int hands; // without the one that does the step, or -1 before anyone counted
} team = {.lock = PTHREAD_MUTEX_INITIALIZER, .go = PTHREAD_COND_INITIALIZER, .hands = -1};

static void team_pause(void) {
#if defined(__aarch64__)
    __asm__ volatile("isb");
#elif defined(__x86_64__)
    __builtin_ia32_pause();
#endif
}

static void crew_hurry(void) {
#ifdef __ANDROID__
    setpriority(PRIO_PROCESS, 0, -4); // of this thread, so that it gets a fast core
#endif
}

#ifdef __ANDROID__
// Tells the phone how long the steps and the frames take, so that it picks the clock of the cores by that: on a Nothing A024 a third more steps a second. It works
// from Android 13 on. The aims are less than the time there is, because the work after a hit comes at once and finds slow cores.
typedef struct { void *session; int (*report)(void *, int64_t); bool asked; } Hint;
static struct { int32_t who[HANDS]; atomic_int here; } hint;
static int64_t hint_now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1000000000ll + t.tv_nsec; }
static void hint_join(void) { hint.who[atomic_fetch_add(&hint.here, 1)] = gettid(); }
static void hint_report(Hint *h, const int32_t *who, int count, int64_t aim, int64_t start) {
    if (!h->asked) {
        h->asked = true;
        void *lib = dlopen("libandroid.so", RTLD_NOW);
        void *(*manager)(void) = (void *(*)(void))dlsym(lib, "APerformanceHint_getManager");
        void *(*create)(void *, const int32_t *, size_t, int64_t) = (void *(*)(void *, const int32_t *, size_t, int64_t))dlsym(lib, "APerformanceHint_createSession");
        int (*report)(void *, int64_t) = (int (*)(void *, int64_t))dlsym(lib, "APerformanceHint_reportActualWorkDuration");
        void *m = manager && create && report ? manager() : NULL;
        if (m) { h->report = report; h->session = create(m, who, (size_t)count, aim); }
    }
    if (h->session) h->report(h->session, hint_now() - start);
}
#endif

static void team_work(void) {
    uint64_t i;
    while ((i = atomic_fetch_add(&team.next, 1)) < team.count) {
        team.job(i, team.data);
        atomic_fetch_sub(&team.left, 1);
    }
}

static void *team_hand(void *unused) {
    (void)unused;
    crew_hurry();
#ifdef __ANDROID__
    hint_join();
#endif
    uint32_t seen = 0;
    for (;;) {
        pthread_mutex_lock(&team.lock);
        while (!atomic_load(&team.on)) pthread_cond_wait(&team.go, &team.lock);
        pthread_mutex_unlock(&team.lock);
        while (atomic_load(&team.on)) {
            uint32_t round = atomic_load(&team.round);
            if (round == seen || !(round & 1)) { team_pause(); continue; }
            seen = round;
            atomic_fetch_add(&team.in, 1);
            if (atomic_load(&team.round) == round) team_work();
            atomic_fetch_sub(&team.in, 1);
        }
    }
    return NULL;
}

static int team_size(void) {
    int cores = (int)sysconf(_SC_NPROCESSORS_CONF), fast = 0;
    long most = 0, speed[64] = {0};
    for (int i = 0; i < cores && i < 64; i++) {
        char path[80];
        snprintf(path, sizeof path, "/sys/devices/system/cpu/cpu%d/cpufreq/cpuinfo_max_freq", i);
        FILE *f = fopen(path, "r");
        if (!f) continue;
        if (fscanf(f, "%ld", &speed[i]) != 1) speed[i] = 0;
        fclose(f);
        if (speed[i] > most) most = speed[i];
    }
    for (int i = 0; i < cores && i < 64; i++) if (most && speed[i] * 5 >= most * 4) fast++;
    if (!most) fast = cores > 2 ? (cores + 1) / 2 : cores;
    return fast > HANDS ? HANDS : fast;
}

// What the core calls for jobs that may run at the same time. It answers when all are done.
void fl_matter_crew(uint64_t count, Job job, void *data) {
    if (team.hands < 0) {
        int want = team_size() - 1;
        team.hands = 0;
        pthread_t thread;
        while (team.hands < want && pthread_create(&thread, NULL, team_hand, NULL) == 0) team.hands++;
    }
    if (count < 2 || !team.hands) {
        for (uint64_t i = 0; i < count; i++) job(i, data);
        return;
    }
    if (!atomic_load(&team.on)) {
        pthread_mutex_lock(&team.lock);
        atomic_store(&team.on, true);
        pthread_cond_broadcast(&team.go);
        pthread_mutex_unlock(&team.lock);
    }
    team.job = job;
    team.data = data;
    team.count = count;
    atomic_store(&team.left, count);
    atomic_store(&team.next, 0);
    atomic_fetch_add(&team.round, 1);
    team_work();
    while (atomic_load(&team.left)) team_pause();
    atomic_fetch_add(&team.round, 1);
    while (atomic_load(&team.in)) team_pause();
}

static void crew_step(uint64_t job) {
#ifdef __ANDROID__
    int64_t start = hint_now();
#endif
    fl_matter_step(job);
    atomic_store(&team.on, false);
#ifdef __ANDROID__
    static Hint steps;
    if (team.hands < 0) return;
    if (!steps.asked) { hint_join(); while (atomic_load(&hint.here) <= team.hands) usleep(100); }
    hint_report(&steps, hint.who, team.hands + 1, 6000000, start);
#endif
}

#ifdef __ANDROID__
static int bell = -1; // rings on the main thread after each step
#endif

static void *crew_work(void *unused) {
    (void)unused;
    crew_hurry();
    pthread_mutex_lock(&crew.lock);
    for (;;) {
        while (!crew.busy) pthread_cond_wait(&crew.go, &crew.lock);
        uint64_t job = crew.job;
        pthread_mutex_unlock(&crew.lock);
        crew_step(job);
        pthread_mutex_lock(&crew.lock);
        crew.busy = false;
        pthread_cond_signal(&crew.done);
#ifdef __ANDROID__
        eventfd_write(bell, 1);
#endif
    }
    return NULL;
}

// Brings back a world whose step is done. `wait`: also one whose step is not.
static void crew_return(bool wait) {
    if (!crew.job) return;
    pthread_mutex_lock(&crew.lock);
    while (wait && crew.busy) pthread_cond_wait(&crew.done, &crew.lock);
    bool busy = crew.busy;
    pthread_mutex_unlock(&crew.lock);
    if (busy) return;
    fl_matter_return(crew.app, crew.number, crew.job);
    crew.job = 0;
}

// Hands over the work for the next step, if there is any.
static void crew_send(void) {
    if (crew.job || !(crew.job = fl_matter_lend(crew.app, crew.number + 1))) return;
    crew.number++;
    pthread_t thread;
    if (!crew.there) crew.there = pthread_create(&thread, NULL, crew_work, NULL) == 0;
    if (!crew.there) { crew_step(crew.job); return; }
    pthread_mutex_lock(&crew.lock);
    crew.busy = true;
    pthread_cond_signal(&crew.go);
    pthread_mutex_unlock(&crew.lock);
}

#ifdef __ANDROID__
// A step is done. When they come too late, the next one begins here and does not wait for a frame.
static int crew_rang(int fd, int events, void *unused) {
    (void)events, (void)unused;
    eventfd_t n;
    eventfd_read(fd, &n);
    if (!crew.job) return 1;
    crew_return(false);
    crew_send();
    return 1;
}
#endif

static uint32_t crew_frame(uint64_t app, double now, uint32_t *pixels, size_t len, int32_t *damage, size_t damage_len) {
#ifdef __ANDROID__
    if (bell < 0) {
        bell = eventfd(0, EFD_CLOEXEC | EFD_NONBLOCK);
        ALooper_addFd(ALooper_forThread(), bell, ALOOPER_POLL_CALLBACK, ALOOPER_EVENT_INPUT, crew_rang, NULL);
    }
#endif
    crew_return(false);
    uint32_t bits = fl_frame(app, now, pixels, len, damage, damage_len);
    if (crew.job) return bits;
    crew.app = app;
    crew_send();
    return bits;
}

static inline void crew_close(uint64_t app) {
    if (crew.app == app) crew_return(true);
    fl_matter_end(app);
    fl_close(app);
}

#ifdef __ANDROID__
// The host calls it after each frame that it drew, with the time when it began.
static void crew_drew(int64_t start) {
    static Hint frames;
    const int32_t me = gettid();
    if (crew.there) hint_report(&frames, &me, 1, 3000000, start);
}
#endif

#define fl_frame crew_frame
#define fl_close crew_close
