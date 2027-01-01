// Hot reload: takes the place of the app's code in a development build for Android, Linux and macOS. It passes every call on to the
// real core, which it loads from a file. When a newer file arrives in the folder of `flodd dev`, the next frame
// moves the app over: the old core gives its state as bytes, the new one goes on from them.
// An agent also uses the app through that folder: it puts a request into the file `ask`, and finds the screen after the next frame
// in the file `answer`, see packages/command/agent/live.blood.
// The host notices nothing. Everything runs on the main thread. A replaced core stays in memory, because
// unloading a library with thread-local data is not safe.
#include "../flodd_core.h"
#include "../numbers.h"
#include <dirent.h>
#include <dlfcn.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef __ANDROID__
#include <unistd.h>
#include <android/log.h>
#define LOG(...) __android_log_print(ANDROID_LOG_INFO, "Flodd", __VA_ARGS__)
#else
#define LOG(...) (fprintf(stderr, __VA_ARGS__), fputc('\n', stderr))
#endif

// Exports that only jobs.c, reader.c and platform/gpu declare, see examples/tasks/embed.blood.
uint32_t fl_boxes(uint64_t app, uint32_t *boxes, size_t boxes_len, uint8_t *atlas, size_t atlas_len, uint32_t side, uint32_t fresh, uint32_t *info, size_t info_len);
uint32_t fl_steps(uint64_t app, uint32_t *steps, size_t steps_len);
uint32_t fl_load(uint64_t app, uint32_t texture, uint32_t *pixels, size_t pixels_len);
uint32_t fl_semantics(uint64_t app, uint32_t *words, size_t count, uint8_t *text, size_t bytes, uint32_t *info, size_t info_len);
uint32_t fl_action(uint64_t app, uint64_t id, uint32_t kind, float value);
uint64_t fl_work(uint64_t app, uint8_t *out, size_t len);
uint32_t fl_answer(uint64_t app, uint32_t id, uint32_t code, const uint8_t *head, size_t head_len, const uint8_t *body, size_t body_len);
uint64_t fl_file(uint64_t app, uint32_t id, uint8_t *out, size_t len);
uint32_t fl_pixels(uint64_t app, uint32_t id, const uint32_t *px, size_t count);
uint32_t fl_loaded(uint64_t app, uint32_t id);
uint32_t fl_svg(const uint8_t *file, size_t len, uint32_t w, uint32_t *px, size_t count);
// platform/dev/embed_dev.blood; only the real core has them.
uint64_t fl_dev_save(uint64_t app, const uint8_t *given, size_t given_len, uint8_t *out, size_t len);
uint64_t fl_dev_restore(uint64_t app, const uint8_t *bytes, size_t len, uint32_t alive, uint8_t *lost, size_t lost_len);
uint64_t fl_dev_overflows(uint64_t app, uint8_t *out, size_t len);
uint32_t fl_dev_drive(uint64_t app, const uint8_t *ask, size_t ask_len, double now);
uint64_t fl_dev_seen(uint64_t app, uint32_t bits, uint8_t *out, size_t len);
uint32_t fl_scan(const uint8_t *gray, size_t gray_len, uint32_t w, uint32_t h, uint8_t *out, size_t len);

#define CALLS(X) X(fl_open) X(fl_close) X(fl_event) X(fl_picture) X(fl_text) X(fl_edit) X(fl_field) X(fl_copied) X(fl_size) \
    X(fl_frame) X(fl_boxes) X(fl_steps) X(fl_load) X(fl_semantics) X(fl_action) X(fl_work) X(fl_answer) X(fl_file) \
    X(fl_pixels) X(fl_loaded) X(fl_svg) X(fl_dev_save) X(fl_dev_restore) X(fl_dev_overflows) X(fl_dev_drive) X(fl_dev_seen) X(fl_scan) X(blood_last_trap_code) X(blood_last_trap_msg)

// platform/matter/embed_matter.blood; only a core in which solids fall has them.
uint64_t fl_matter_lend(uint64_t app, uint64_t number);
void fl_matter_step(uint64_t job);
void fl_matter_return(uint64_t app, uint64_t number, uint64_t job);
void fl_matter_end(uint64_t app);
// platform/compute/embed_compute.blood; only a core that has a `compute`.
uint64_t fl_compute(const uint8_t *task, size_t len);
uint64_t fl_computed(uint64_t found, uint8_t *out, size_t len);
#define SOME(X) X(fl_matter_lend) X(fl_matter_step) X(fl_matter_return) X(fl_matter_end) X(fl_compute) X(fl_computed)

typedef struct {
    uint64_t app;
#define FIELD(name) __typeof__(name) *name;
    CALLS(FIELD)
    SOME(FIELD)
} Core;

typedef struct { uint8_t *at; size_t len; } Bytes;
typedef struct { Bytes name, file; } Given;

typedef struct {
    Core core;
    char file[64];  // the newest one seen, also when it was of no use
    Bytes fonts;
    Given *pictures;
    size_t picture_count;
    float w, h, scale, insets[4];
    uint32_t around; // what EVENT_AROUND said last
    bool told;
    float accent, text_scale, language;
    float words;    // the scale for words that the system draws, 0 before the host said that it can
    Bytes state;    // from the last change of the code
    bool trapped;   // the core failed since then, so it can't give its state
    uint32_t round; // how often the code changed
    bool new_atlas; // the renderer still holds what the old core drew
    char large[1024]; // what was larger than its box when it was last logged
    uint32_t ask;     // the number of the request that waits for its answer, 0 for none
    uint32_t driven;  // what fl_dev_drive said to it
} Dev;

static Dev *shown; // for the calls without a handle; a process shows one app

static Dev *dev_of(uint64_t app) { return (Dev *)(uintptr_t)app; }

static bool set(Bytes *to, const uint8_t *from, size_t len) {
    uint8_t *copy = malloc(len + 1);
    if (!copy) return false;
    memcpy(copy, from, len);
    free(to->at);
    *to = (Bytes){copy, len};
    return true;
}

// Where `flodd dev` puts files for this app, NULL when it did not start the app.
static const char *dev_folder(void) {
    const char *folder = getenv("FLODD_DEV");
#ifdef __ANDROID__
    // Not from Java: in an emulator that translates ARM code, this code does not see what Java sets in the environment.
    static char path[256];
    char name[128] = "";
    if (folder || path[0]) return folder ? folder : path;
    FILE *file = fopen("/proc/self/cmdline", "rb"); // the package
    if (!file) return NULL;
    size_t len = fread(name, 1, sizeof name - 1, file);
    fclose(file);
    if (len) snprintf(path, sizeof path, "/data/user/%u/%s/code_cache/flodd", (unsigned)getuid() / 100000, name);
    return path[0] ? path : NULL;
#else
    return folder;
#endif
}

// The core with the highest number in dev_folder, such as core-000012.so. False when there is none.
static bool newest(char name[64]) {
    const char *folder = dev_folder();
    DIR *dir = folder ? opendir(folder) : NULL;
    name[0] = 0;
    if (!dir) return false;
    for (struct dirent *e; (e = readdir(dir));) {
        if (strncmp(e->d_name, "core-", 5) == 0 && strlen(e->d_name) < 64 && strcmp(e->d_name, name) > 0) strcpy(name, e->d_name);
    }
    closedir(dir);
    return name[0] != 0;
}

static bool load(Core *core, const char *path) {
    void *lib = dlopen(path, RTLD_NOW | RTLD_LOCAL);
    if (!lib) { LOG("reload: %s", dlerror()); return false; }
#define FIND(name) \
    core->name = (__typeof__(name) *)dlsym(lib, #name); \
    if (!core->name) { LOG("reload: the core lacks " #name); return false; }
    CALLS(FIND)
#define TRY(name) core->name = (__typeof__(name) *)dlsym(lib, #name);
    SOME(TRY)
    return true;
}

static bool load_named(Core *core, const char *name) {
    char path[512];
    snprintf(path, sizeof path, "%s/%s", dev_folder(), name);
    return load(core, path);
}

static bool open_app(Dev *d, Core *core) {
    core->app = core->fl_open(d->w, d->h, d->scale, d->fonts.at, d->fonts.len);
    if (!core->app) return false;
    for (size_t i = 0; i < d->picture_count; i++) {
        const Given *p = &d->pictures[i];
        core->fl_picture(core->app, p->name.at, p->name.len, p->file.at, p->file.len);
    }
    if (d->words > 0) core->fl_event(core->app, EVENT_SYSTEM_TEXT, 0, d->words, 0, 0, 0);
    if (d->told) core->fl_event(core->app, EVENT_AROUND, d->around, d->accent, d->text_scale, d->language, 0);
    return true;
}

// Asks the old core for the app. False while the app waits for its storage.
static bool save(Dev *d) {
    size_t names_len = 0;
    for (size_t i = 0; i < d->picture_count; i++) names_len += d->pictures[i].name.len + 1;
    uint8_t *names = malloc(names_len + 1), *to = names;
    if (!names) return false;
    for (size_t i = 0; i < d->picture_count; i++) {
        memcpy(to, d->pictures[i].name.at, d->pictures[i].name.len);
        to += d->pictures[i].name.len;
        *to++ = '\n';
    }
    uint8_t none;
    size_t len = (size_t)d->core.fl_dev_save(d->core.app, names, names_len, &none, 0);
    uint8_t *bytes = len ? malloc(len) : NULL;
    if (bytes && d->core.fl_dev_save(d->core.app, names, names_len, bytes, len) == len) {
        free(d->state.at);
        d->state = (Bytes){bytes, len};
        bytes = NULL;
    } else {
        len = 0;
    }
    free(bytes);
    free(names);
    return len != 0;
}

static void continue_app(Dev *d, Core *core) {
    uint8_t lost[512];
    uint64_t got = d->state.len ? core->fl_dev_restore(core->app, d->state.at, d->state.len, 1, lost, sizeof lost) : 0;
    if (!got) LOG("reload: the state could not be kept, the app starts again");
    else if (got > 1) LOG("reload: back to the default: %.*s", (int)(got - 1 < sizeof lost ? got - 1 : 0), (char *)lost);
}

typedef struct { double now; uint32_t *pixels; size_t pixels_len; int32_t *damage; size_t damage_len; } Frame;

static uint32_t draw(const Core *core, Frame f) { return core->fl_frame(core->app, f.now, f.pixels, f.pixels_len, f.damage, f.damage_len); }

// Moves the app to a new core, if there is one, and draws its first frame. False when the old core goes on.
static bool reload(Dev *d, Frame f, uint32_t *bits, bool *again) {
    char name[64];
    if (!newest(name) || strcmp(name, d->file) == 0) return false;
    if (!d->trapped && !save(d)) {
        if (!d->core.blood_last_trap_code()) { *again = true; return false; }
        d->trapped = true;
    }
    strcpy(d->file, name);
    Core core = {0};
    if (!load_named(&core, name)) return false;
    if (open_app(d, &core)) {
        continue_app(d, &core);
        // A failure is only known until the next call.
        core.fl_event(core.app, EVENT_INSETS_START, 0, d->insets[0], d->insets[1], 0, f.now);
        bool well = !core.blood_last_trap_code();
        if (well) core.fl_event(core.app, EVENT_INSETS_END, 0, d->insets[2], d->insets[3], 0, f.now);
        well = well && !core.blood_last_trap_code();
        if (well) *bits = draw(&core, f) | FRAME_CHANGED;
        if (well && !core.blood_last_trap_code()) {
            if (d->core.fl_matter_end) d->core.fl_matter_end(d->core.app);
            d->core.fl_close(d->core.app);
            d->core = core;
            d->trapped = false;
            d->new_atlas = true;
            d->round++;
            LOG("reload: running %s", name);
            return true;
        }
    }
    LOG("reload: the new code failed, the old one goes on: %s", core.blood_last_trap_msg());
    if (core.app) core.fl_close(core.app);
    // The failed frame may have drawn over the pixels.
    d->core.fl_event(d->core.app, EVENT_RESIZE, 0, d->w, d->h, d->scale, f.now);
    return false;
}

// Logs what is larger than its box whenever that changes. The app marks the same places on the screen.
static void log_overflows(Dev *d) {
    char now[sizeof d->large];
    uint64_t len = d->core.fl_dev_overflows(d->core.app, (uint8_t *)now, sizeof now - 1);
    if (len >= sizeof now) return;
    now[len] = 0;
    if (len && strcmp(now, d->large) != 0) LOG("overflow: %s", now);
    memcpy(d->large, now, len + 1);
}

static void look_for_trap(Dev *d) {
    if (d->core.blood_last_trap_code()) d->trapped = true;
}

static bool in_folder(char path[512], const char *name) {
    const char *folder = dev_folder();
    return folder && snprintf(path, 512, "%s/%s", folder, name) < 512;
}

// Carries out the request of an agent, if there is one: its number in 4 bytes, and what fl_dev_drive takes.
static void take_ask(Dev *d, double now) {
    char path[512];
    FILE *file = in_folder(path, "ask") ? fopen(path, "rb") : NULL;
    if (!file) return;
    static uint8_t ask[1 << 16];
    size_t len = fread(ask, 1, sizeof ask, file);
    fclose(file);
    remove(path);
    if (len < 4) return;
    memcpy(&d->ask, ask, 4);
    d->driven = d->trapped ? 0 : d->core.fl_dev_drive(d->core.app, ask + 4, len - 4, now);
    look_for_trap(d);
}

// Writes the number of the request, 1 when the app has stopped with an error, and then the screen or the error.
static void answer_ask(Dev *d) {
    char part[512], path[512];
    if (!in_folder(part, "answer-part") || !in_folder(path, "answer")) return;
    const uint8_t *body = NULL;
    uint8_t *room = NULL;
    size_t len = 0;
    if (!d->trapped) {
        for (size_t size = 1 << 16;; size = len) {
            uint8_t *more = realloc(room, size);
            if (!more) { free(room); return; }
            body = room = more;
            len = (size_t)d->core.fl_dev_seen(d->core.app, d->driven, room, size);
            look_for_trap(d);
            if (len <= size) break;
        }
    }
    if (d->trapped) { body = (const uint8_t *)d->core.blood_last_trap_msg(); len = strlen((const char *)body); }
    FILE *file = fopen(part, "wb");
    if (file) {
        fwrite((uint32_t[]){d->ask, d->trapped}, 4, 2, file);
        fwrite(body, 1, len, file);
        // Renamed when it is complete, because the agent may look at any time.
        if (!fclose(file)) rename(part, path);
    }
    free(room);
    d->ask = 0;
}

uint64_t fl_open(float w, float h, float scale, const uint8_t *fonts, size_t fonts_len) {
    Dev *d = calloc(1, sizeof *d);
    if (!d) return 0;
    d->w = w;
    d->h = h;
    d->scale = scale;
    const char *own = getenv("FLODD_APP");
    bool ready = set(&d->fonts, fonts, fonts_len) &&
                 ((newest(d->file) && load_named(&d->core, d->file)) || load(&d->core, own ? own : "libflodd_app.so"));
    if (ready) shown = d;
    if (!ready || !open_app(d, &d->core)) { fl_close((uint64_t)(uintptr_t)d); return 0; }
    return (uint64_t)(uintptr_t)d;
}

void fl_close(uint64_t app) {
    Dev *d = dev_of(app);
    if (d->core.app) d->core.fl_close(d->core.app);
    for (size_t i = 0; i < d->picture_count; i++) {
        free(d->pictures[i].name.at);
        free(d->pictures[i].file.at);
    }
    free(d->pictures);
    free(d->fonts.at);
    free(d->state.at);
    if (shown == d) shown = NULL;
    free(d);
}

uint32_t fl_picture(uint64_t app, const uint8_t *name, size_t name_len, const uint8_t *bytes, size_t len) {
    Dev *d = dev_of(app);
    uint32_t known = d->core.fl_picture(d->core.app, name, name_len, bytes, len);
    Given *all = known ? realloc(d->pictures, (d->picture_count + 1) * sizeof *all) : NULL;
    if (!all) return known;
    d->pictures = all;
    Given new = {0};
    if (set(&new.name, name, name_len) && set(&new.file, bytes, len)) all[d->picture_count++] = new;
    return known;
}

uint32_t fl_event(uint64_t app, uint32_t kind, uint32_t id, float a, float b, float c, double time_ms) {
    Dev *d = dev_of(app);
    if (kind == EVENT_RESIZE) { d->w = a; d->h = b; d->scale = c; }
    if (kind == EVENT_SYSTEM_TEXT) d->words = a;
    if (kind == EVENT_AROUND) { d->told = true; d->around = id; d->accent = a; d->text_scale = b; d->language = c; }
    if (kind == EVENT_INSETS_START) { d->insets[0] = a; d->insets[1] = b; }
    if (kind == EVENT_INSETS_END) { d->insets[2] = a; d->insets[3] = b; }
    uint32_t bits = d->core.fl_event(d->core.app, kind, id, a, b, c, time_ms);
    look_for_trap(d);
    return bits;
}

uint32_t fl_frame(uint64_t app, double now_ms, uint32_t *pixels, size_t pixels_len, int32_t *damage, size_t damage_len) {
    Dev *d = dev_of(app);
    Frame f = {now_ms, pixels, pixels_len, damage, damage_len};
    uint32_t bits = 0;
    bool again = false;
    // A request is for the newest code, and waits for the next frame when that has just come.
    if (reload(d, f, &bits, &again)) return bits | FRAME_ANIMATING;
    if (!again) take_ask(d, now_ms);
    bits = draw(&d->core, f);
    look_for_trap(d);
    if (d->ask && (d->trapped || !(bits & FRAME_AGAIN))) answer_ask(d);
    if (bits & FRAME_CHANGED && !d->trapped) log_overflows(d);
    return again ? bits | FRAME_ANIMATING : bits;
}

uint32_t fl_boxes(uint64_t app, uint32_t *boxes, size_t boxes_len, uint8_t *atlas, size_t atlas_len, uint32_t side, uint32_t fresh, uint32_t *info, size_t info_len) {
    Dev *d = dev_of(app);
    if (d->new_atlas) {
        memset(atlas, 0, atlas_len);
        fresh = 1;
        d->new_atlas = false;
    }
    return d->core.fl_boxes(d->core.app, boxes, boxes_len, atlas, atlas_len, side, fresh, info, info_len);
}

// Orders for words need nothing here: the host answers each one before it asks for the next frame, and the
// code changes only in a frame. A new core orders its words again.
// Every core numbers its DECODE orders from the start. The host gets numbers that also tell the round, so
// that pixels ordered by a replaced core don't end up in another picture.
enum { ROUND = 1000000 };

uint64_t fl_work(uint64_t app, uint8_t *out, size_t len) {
    Dev *d = dev_of(app);
    uint64_t need = d->core.fl_work(d->core.app, out, len);
    if (need < 8 || need > len || out[0] != ORDER_DECODE) return need;
    uint32_t id = (uint32_t)out[4] | (uint32_t)out[5] << 8 | (uint32_t)out[6] << 16 | (uint32_t)out[7] << 24;
    id += d->round * ROUND;
    for (int i = 0; i < 4; i++) out[4 + i] = (uint8_t)(id >> (8 * i));
    return need;
}

uint64_t fl_file(uint64_t app, uint32_t id, uint8_t *out, size_t len) {
    Dev *d = dev_of(app);
    return id / ROUND == d->round ? d->core.fl_file(d->core.app, id % ROUND, out, len) : 0;
}

uint32_t fl_pixels(uint64_t app, uint32_t id, const uint32_t *px, size_t count) {
    Dev *d = dev_of(app);
    return id / ROUND == d->round ? d->core.fl_pixels(d->core.app, id % ROUND, px, count) : 0;
}

uint32_t fl_loaded(uint64_t app, uint32_t id) {
    Dev *d = dev_of(app);
    return id / ROUND == d->round ? d->core.fl_loaded(d->core.app, id % ROUND) : 0;
}

// The rest passes through unchanged.
#define PASS(result, name, params, ...) \
    result name params { Dev *d = dev_of(app); result got = d->core.name(d->core.app, __VA_ARGS__); look_for_trap(d); return got; }
void fl_text(uint64_t app, const uint8_t *utf8, size_t len) { dev_of(app)->core.fl_text(dev_of(app)->core.app, utf8, len); }
uint64_t fl_size(uint64_t app) { return dev_of(app)->core.fl_size(dev_of(app)->core.app); }
PASS(uint32_t, fl_edit, (uint64_t app, const uint8_t *utf8, size_t len, const int32_t *at, size_t at_len), utf8, len, at, at_len)
PASS(uint32_t, fl_action, (uint64_t app, uint64_t id, uint32_t kind, float value), id, kind, value)
PASS(uint32_t, fl_answer, (uint64_t app, uint32_t id, uint32_t code, const uint8_t *head, size_t head_len, const uint8_t *body, size_t body_len), id, code, head, head_len, body, body_len)
PASS(uint64_t, fl_field, (uint64_t app, uint8_t *utf8, size_t cap, int32_t *at, size_t at_len), utf8, cap, at, at_len)
PASS(uint64_t, fl_copied, (uint64_t app, uint8_t *utf8, size_t cap), utf8, cap)
PASS(uint32_t, fl_steps, (uint64_t app, uint32_t *steps, size_t len), steps, len)
PASS(uint32_t, fl_load, (uint64_t app, uint32_t texture, uint32_t *pixels, size_t len), texture, pixels, len)
PASS(uint32_t, fl_semantics, (uint64_t app, uint32_t *words, size_t count, uint8_t *text, size_t bytes, uint32_t *info, size_t info_len), words, count, text, bytes, info, info_len)
// Not on the main thread, but a replaced core stays in memory.
uint32_t fl_scan(const uint8_t *gray, size_t gray_len, uint32_t w, uint32_t h, uint8_t *out, size_t len) {
    return shown ? shown->core.fl_scan(gray, gray_len, w, h, out, len) : 0;
}
uint32_t fl_svg(const uint8_t *file, size_t len, uint32_t w, uint32_t *px, size_t count) { return shown ? shown->core.fl_svg(file, len, w, px, count) : 0; }
uint64_t fl_compute(const uint8_t *task, size_t len) { return shown && shown->core.fl_compute ? shown->core.fl_compute(task, len) : 0; }
uint64_t fl_computed(uint64_t found, uint8_t *out, size_t len) { return shown && shown->core.fl_computed ? shown->core.fl_computed(found, out, len) : 0; }
// The world that is away belongs to the core that gave it. When that has been replaced meanwhile, nobody misses the world, and it stays in memory like the core.
static Core lender;
uint64_t fl_matter_lend(uint64_t app, uint64_t number) {
    lender = dev_of(app)->core;
    return lender.fl_matter_lend ? lender.fl_matter_lend(lender.app, number) : 0;
}
void fl_matter_step(uint64_t job) { lender.fl_matter_step(job); }
void fl_matter_return(uint64_t app, uint64_t number, uint64_t job) {
    const Core *core = &dev_of(app)->core;
    if (core->fl_open == lender.fl_open) core->fl_matter_return(core->app, number, job);
}
void fl_matter_end(uint64_t app) {
    const Core *core = &dev_of(app)->core;
    if (core->fl_matter_end) core->fl_matter_end(core->app);
}
int32_t blood_last_trap_code(void) { return shown && shown->core.app ? shown->core.blood_last_trap_code() : 0; }
const char *blood_last_trap_msg(void) { return shown ? shown->core.blood_last_trap_msg() : ""; }
