#include "desk.h"
#ifdef DATABASE
#include "../database/worker.h"
#endif
#include <ctype.h>
#include <errno.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#ifdef MATTER
#include "../matter/crew.h"
#endif

// A line of text in logical pixels, for the arrow keys, and how long a step of the keys glides, as on the web.
enum { LINE = 40, GLIDE = 45 };

typedef struct { uint32_t id; double at; } Timer;

uint64_t desk_app;
float desk_scale;

// A control as the list had it: its number there, the list or region that it lies in, and a sum of its role and name.
typedef struct { uint64_t id, in; uint32_t at, name; } Stop;

static struct {
    float w, h, insets[4];
    const char *address; // for the next VISIT
    uint32_t visit;      // the one that waits for an address
    Bytes order;
    Timer *timers;
    size_t timer_count, timer_room;
    // The field as the core last told it, and whether the change came from the input method.
    Field field;
    Bytes text;
    bool typing;
    // The way that is left to scroll.
    float rest, rest_x, rest_y, tau;
    uint32_t rest_pad;
    double glided;
    float mouse_x, mouse_y;
    bool mouse;
    // The list for screen readers. `stale`: a frame changed it; `news`: desk_senses has not told of it.
    Bytes senses, names;
    uint32_t sense_count;
    bool stale, news;
    uint64_t ring; // the control that the keys are on, 0 for none
    bool ring_later; // it is shown with the next frame
    Stop on, opener; // where the ring is or a reader without one, and where that was before a menu or dialog lay on the page
    bool over;       // one does
    float ring_box[4];
    uint64_t ringed; // whose box that is
} desk;

// Bytes

static void *checked(void *memory) {
    if (memory) return memory;
    fputs("out of memory\n", stderr);
    abort();
}

static void grow(Bytes *b, size_t room) {
    if (room <= b->room) return;
    b->room = room * 2 + 64;
    b->at = checked(realloc(b->at, b->room));
}

void add_bytes(Bytes *b, const void *from, size_t len) {
    grow(b, b->len + len);
    if (len) memcpy(b->at + b->len, from, len);
    b->len += len;
}

// All systems that this runs on keep the lowest byte first.
void add_number(Bytes *b, uint32_t n) { add_bytes(b, &n, 4); }
void add_length(Bytes *b, float n) { add_bytes(b, &n, 4); }
uint32_t take_number(const uint8_t **from) { uint32_t n; memcpy(&n, *from, 4); *from += 4; return n; }
float take_length(const uint8_t **from) { float n; memcpy(&n, *from, 4); *from += 4; return n; }

uint32_t units_of(const char *text, size_t len) {
    uint32_t n = 0;
    for (size_t i = 0; i < len; i++) n += ((uint8_t)text[i] & 0xc0) != 0x80, n += (uint8_t)text[i] >= 0xf0;
    return n;
}

size_t bytes_of(const char *text, size_t len, int32_t units) {
    size_t i = 0;
    while (i < len && units > 0) {
        units -= (uint8_t)text[i] >= 0xf0 ? 2 : 1;
        do i++; while (i < len && ((uint8_t)text[i] & 0xc0) == 0x80);
    }
    return i;
}

static void check(const char *call) {
    if (blood_last_trap_code()) fprintf(stderr, "%s: %s\n", call, blood_last_trap_msg());
}

// Storage: a file per key in the folder of the app, the same that its program for the terminal uses

enum { PATH = 4096 + 64 }; // no system takes one that fills it, so a key that is cut off is never found

static void path_of(char *path, size_t room, const char *key, size_t len) {
    const char *home = getenv("HOME");
    if (!home) home = ".";
#ifdef __APPLE__
    int at = snprintf(path, room, "%s/Library/Application Support/flodd/%s/", home, APP);
#else
    const char *data = getenv("XDG_DATA_HOME");
    int at = data && *data ? snprintf(path, room, "%s/flodd/%s/", data, APP) : snprintf(path, room, "%s/.local/share/flodd/%s/", home, APP);
#endif
    if (!len) snprintf(path + at, room - (size_t)at, "+");
    int start = at;
    for (size_t i = 0; i < len && (size_t)at + 8 < room; i++) {
        uint8_t c = (uint8_t)key[i];
        // A name can hold 255 bytes, so a longer one goes on in a folder. No other name has a +.
        if (at - start > 240) start = at += snprintf(path + at, room - (size_t)at, "+/");
        bool plain = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '_';
        at += snprintf(path + at, room - (size_t)at, plain ? "%c" : "%%%d.", c);
    }
}

static void make_folders(char *path) {
    for (char *c = path + 1; *c; c++) {
        if (*c != '/') continue;
        *c = 0;
        mkdir(path, 0700);
        *c = '/';
    }
}

static uint32_t load(const char *path, Bytes *out) {
    FILE *f = fopen(path, "rb");
    if (!f) return errno == ENOENT ? RESULT_MISSING : RESULT_STORAGE;
    uint8_t part[16384];
    for (size_t n; (n = fread(part, 1, sizeof part, f)) > 0; ) add_bytes(out, part, n);
    bool ok = !ferror(f);
    fclose(f);
    return ok ? RESULT_DONE : RESULT_STORAGE;
}

// A crash leaves the old file or the new one.
static uint32_t save(char *path, const uint8_t *bytes, size_t len) {
    char fresh[PATH + 8];
    make_folders(path);
    snprintf(fresh, sizeof fresh, "%s.new", path);
    FILE *f = fopen(fresh, "wb");
    if (!f) return RESULT_STORAGE;
    bool ok = fwrite(bytes, 1, len, f) == len;
    ok = fclose(f) == 0 && ok;
    return ok && rename(fresh, path) == 0 ? RESULT_DONE : RESULT_STORAGE;
}

static void keep(uint32_t kind, uint32_t id, const char *key, size_t key_len, const uint8_t *body, size_t len) {
    char path[PATH];
    Bytes found = {0};
    path_of(path, sizeof path, key, key_len);
    uint32_t code = kind == ORDER_LOAD ? load(path, &found) : kind == ORDER_SAVE ? save(path, body, len) : remove(path) == 0 || errno == ENOENT ? RESULT_DONE : RESULT_STORAGE;
    fl_answer(desk_app, id, code, NULL, 0, found.at, found.len);
    free(found.at);
}

// Databases, in the same folder. The build defines DATABASE for an app that has one.

#ifdef DATABASE
static void ask_database(bool change, uint32_t id, uint32_t count, const char *name, size_t name_len, const uint8_t *steps, size_t steps_len, const uint8_t *body, size_t len) {
    char path[PATH + 4];
    path_of(path, PATH, name, name_len);
    make_folders(path);
    strcat(path, ".db");
    if (!flodd_worker_ready) {
        flodd_worker_ready = face_soon;
        atexit(flodd_worker_stop); // a change that was ordered happens, also when the window closes
    }
    flodd_worker_ask(id, path, steps, steps_len, change, count, body, len);
}
#endif

#ifdef DATABASE
// Gives the app the next answer of the database, if there is one.
static bool hand_stored(void) {
    uint32_t id, code;
    size_t len;
    if (!flodd_worker_done(&id, &code, &len)) return false;
    uint8_t *body = checked(malloc(len + 1));
    flodd_worker_take(body, len);
    desk_answer(id, code, NULL, 0, body, len);
    free(body);
    return true;
}
#endif

void desk_stored(void) {
#ifdef RELOAD
    dev_look();
#endif
#ifdef DATABASE
    while (hand_stored()) {}
#endif
}

// Timers

static void set_alarm(void) {
    double first = INFINITY;
    for (size_t i = 0; i < desk.timer_count; i++) first = fmin(first, desk.timers[i].at);
    if (first != INFINITY) face_wake(fmax(0, first - face_now()));
}

static void add_timer(uint32_t id, uint32_t ms) {
    if (desk.timer_count == desk.timer_room) {
        desk.timer_room = desk.timer_room * 2 + 8;
        desk.timers = checked(realloc(desk.timers, desk.timer_room * sizeof *desk.timers));
    }
    desk.timers[desk.timer_count++] = (Timer){id, face_now() + ms};
    set_alarm();
}

static bool drop_timer(uint32_t id) {
    for (size_t i = 0; i < desk.timer_count; i++) {
        if (desk.timers[i].id != id) continue;
        memmove(desk.timers + i, desk.timers + i + 1, (--desk.timer_count - i) * sizeof *desk.timers);
        return true;
    }
    return false;
}

void desk_wake(void) {
    // The earliest first. An answer can add and stop others. One that it adds waits for the next time, so that the window stays alive.
    double now = face_now();
    for (;;) {
        Timer ripe = {0, now};
        for (size_t i = 0; i < desk.timer_count; i++) if (desk.timers[i].at <= ripe.at) ripe = desk.timers[i];
        if (!ripe.id) break;
        drop_timer(ripe.id);
        desk_answer(ripe.id, RESULT_DONE, NULL, 0, NULL, 0);
    }
    set_alarm();
}

// Orders

// Links leave the app only for the browser, mail and telephone.
static bool may_open(const char *url) {
    static const char *const kinds[] = {"https://", "http://", "mailto:", "tel:"};
    for (size_t i = 0; i < sizeof kinds / sizeof *kinds; i++) if (strncasecmp(url, kinds[i], strlen(kinds[i])) == 0) return true;
    return false;
}

static void words(uint32_t kind, uint32_t id, const uint8_t *at, size_t len) {
    Bytes out = {0};
    for (const uint8_t *end = at + len; at < end; ) {
        float size = take_length(&at);
        uint32_t look = take_number(&at);
        int32_t left = (int32_t)take_number(&at), right = (int32_t)take_number(&at);
        size_t n = take_number(&at);
        if (kind == ORDER_WORDS) face_measure(&out, size, look, (const char *)at, n);
        else face_draw_word(&out, size, look, (const char *)at, n, left, right);
        at += n;
    }
    fl_answer(desk_app, id, RESULT_DONE, NULL, 0, out.at, out.len);
    free(out.at);
}

static void decode(uint32_t id, const uint8_t *size) {
    uint32_t w = take_number(&size), h = take_number(&size);
    size_t len = fl_file(desk_app, id, NULL, 0);
    uint8_t *file = checked(malloc(len + 1));
    fl_file(desk_app, id, file, len);
    face_decode(id, w, h, file, len);
}

// The address in the app that a link from outside leads to, the same as a browser gives: without what its links begin with, and readable.
static char *inside(const char *link) {
    char *address = checked(strdup(link));
#ifdef LINKS
    for (const char *one = LINKS; *one; one += strlen(one) + 1) {
        if (strncasecmp(link, one, strlen(one))) continue;
        link += strlen(one);
        link += strspn(link, "/#");
        char *to = address;
        for (; *link; link++) {
            unsigned byte;
            // Signs with a meaning in an address stay as they are.
            if (*link == '%' && isxdigit((uint8_t)link[1]) && isxdigit((uint8_t)link[2]) && sscanf(link + 1, "%2x", &byte) == 1 && byte && !strchr(";/?:@&=+$,#", (int)byte)) { *to++ = (char)byte; link += 2; }
            else *to++ = *link;
        }
        while (to > address && to[-1] == '/') to--;
        *to = 0;
        break;
    }
#endif
    return address;
}

void desk_visit(const char *link) {
    char *address = inside(link);
    uint32_t id = desk.visit;
    desk.visit = 0;
    if (id) { desk_answer(id, RESULT_DONE, NULL, 0, address, strlen(address)); free(address); }
    else desk.address = address;
}

#ifdef DEVICE
// Cuts a line off, so that the string ends with it.
static char *line(char **rest) {
    char *from = *rest, *end = strchr(from, '\n');
    *rest = end ? end + 1 : from + strlen(from);
    if (end) *end = 0;
    return from;
}

// When a notification comes: nothing for now, milliseconds from now, or a day and a time here.
static double time_of(const char *when) {
    int n[5];
    int count = sscanf(when, "%d %d %d %d %d", &n[0], &n[1], &n[2], &n[3], &n[4]);
    if (count == 5) return (double)mktime(&(struct tm){.tm_year = n[0] - 1900, .tm_mon = n[1] - 1, .tm_mday = n[2], .tm_hour = n[3], .tm_min = n[4], .tm_isdst = -1});
    struct timespec now;
    timespec_get(&now, TIME_UTC);
    return *when ? (double)now.tv_sec + (double)now.tv_nsec / 1e9 + strtod(when, NULL) / 1000 : 0;
}

static void device(uint32_t kind, uint32_t id, uint32_t ms, const char *name, char *head, const uint8_t *body, size_t len) {
    if (kind == ORDER_FILE) { face_share_file(id, name, head, body, len); return; }
    if (kind == ORDER_PHOTO) { face_photo(id, ms == 0); return; }
    const char *first = line(&head), *second = line(&head);
    if (kind == ORDER_SHARE) { face_share(id, first, second, head); return; }
    const char *title = line(&head);
    if (*title) face_note(id, first, time_of(second), title, head, name);
    else face_withdraw(first);
}
#endif

#ifdef GEAR
static struct { uint32_t shortcuts, returned; char *keys; } gear;

bool desk_shortcut(bool mod, bool alt, bool shift, const char *key) {
    if (!gear.shortcuts || !*key || (!mod && !alt && desk_field()->id)) return false;
    // A sign such as ? needs Shift on many keyboards, so it counts with and without.
    bool sign = !key[1] && !isalnum((unsigned char)*key);
    char *rest = gear.keys;
    while (*rest) {
        char want[64], *wanted = rest, *stop = strchr(rest, '\n');
        if (!stop) break;
        rest = stop + 1;
        for (int with = 0; with < 2; with++) {
            if (with != shift && !(sign && !with)) continue;
            int n = snprintf(want, sizeof want, "%s%s%s%s", mod ? "Mod+" : "", alt ? "Alt+" : "", with ? "Shift+" : "", key);
            if (n != stop - wanted || memcmp(want, wanted, (size_t)n)) continue;
            uint32_t id = gear.shortcuts;
            gear.shortcuts = 0;
            desk_answer(id, RESULT_DONE, NULL, 0, want, (size_t)n);
            return true;
        }
    }
    return false;
}

void desk_back(void) {
    uint32_t id = gear.returned;
    gear.returned = 0;
    if (id) desk_answer(id, RESULT_DONE, NULL, 0, NULL, 0);
}

static bool forget_gear(uint32_t id) {
    if (id == gear.shortcuts) gear.shortcuts = 0;
    else if (id == gear.returned) gear.returned = 0;
    else return gear_hang_up(id);
    return true;
}
#else
#define forget_gear(id) false
#endif

// What else goes on until it is over or the app stops it.
static bool forget_more(uint32_t id) {
    (void)id; // an app without any of these
#ifdef PROVES
    if (prove_hang_up(id)) return true;
#endif
#ifdef ENTERS
    if (enter_hang_up(id)) return true;
#endif
#ifdef RECORDS
    if (record_hang_up(id)) return true;
#endif
#ifdef TALKS
    if (talk_hang_up(id)) return true;
#endif
#ifdef HOLDS
    if (forget_controls(id)) return true;
#endif
#ifdef CATCHES
    if (forget_catch(id)) return true;
#endif
#ifdef CALLS
    if (call_hang_up(id)) return true;
#endif
    return forget_gear(id);
}

static bool take_order(void) {
    size_t len;
    while ((len = fl_work(desk_app, desk.order.at, desk.order.room)) > desk.order.room) grow(&desk.order, len);
    if (!len) return false;
    const uint8_t *at = desk.order.at;
    uint32_t kind = take_number(&at), id = take_number(&at), ms = take_number(&at);
    // Name, head and body. The first two become strings of C: what follows them is already read.
    char *part[3];
    size_t size[3];
    for (int i = 0; i < 3; i++) { size[i] = take_number(&at); part[i] = (char *)at; at += size[i]; }
    // An order can lead to the next one, so this one gets its own copy.
    char *name = checked(malloc(len + 3)), *head = name + size[0] + 1, *body = head + size[1] + 1;
    memcpy(name, part[0], size[0]); name[size[0]] = 0;
    memcpy(head, part[1], size[1]); head[size[1]] = 0;
    memcpy(body, part[2], size[2]);
    switch (kind) {
    case ORDER_FETCH: case ORDER_STREAM:
        // A GET with a body is refused everywhere, because a browser refuses it.
        if ((strncasecmp(name, "https://", 8) && strncasecmp(name, "http://", 7)) || (size[2] && (!strncmp(head, "GET", 3) || !strncmp(head, "HEAD", 4))))
            fl_answer(desk_app, id, RESULT_REFUSED, NULL, 0, NULL, 0);
#ifdef STREAMS
        else if (kind == ORDER_STREAM) face_stream(id, ms, name, head, (uint8_t *)body, size[2]);
#endif
        else face_fetch(id, ms, name, head, (uint8_t *)body, size[2]);
        break;
    case ORDER_TIMER: add_timer(id, ms); break;
    case ORDER_LOAD: case ORDER_SAVE: case ORDER_REMOVE: keep(kind, id, name, size[0], (uint8_t *)body, size[2]); break;
    case ORDER_FORGET: if (id == desk.visit) desk.visit = 0; else if (!drop_timer(id) && !forget_more(id)) face_hang_up(id); break;
    case ORDER_DECODE: decode(id, (uint8_t *)body); break;
    case ORDER_WORDS: case ORDER_PIECES: words(kind, id, (uint8_t *)body, size[2]); break;
    case ORDER_OPEN: if (may_open(name)) face_open(name); break;
    case ORDER_ADDRESS: dev_title(*head ? head : TITLE); break;
    case ORDER_VISIT:
        if (desk.address) fl_answer(desk_app, id, RESULT_DONE, NULL, 0, (const uint8_t *)desk.address, strlen(desk.address));
        else desk.visit = id;
        desk.address = NULL;
        break;
#ifdef DEVICE
    case ORDER_SHARE: case ORDER_FILE: case ORDER_PHOTO: case ORDER_NOTE: device(kind, id, ms, name, head, (uint8_t *)body, size[2]); break;
#endif
#ifdef GEAR
    case ORDER_SHORTCUTS:
        gear.shortcuts = id;
        gear.keys = checked(realloc(gear.keys, size[2] + 1));
        memcpy(gear.keys, body, size[2]);
        gear.keys[size[2]] = 0;
        break;
    case ORDER_RETURNED: gear.returned = id; break;
    case ORDER_PICK: case ORDER_CLIP: case ORDER_BUZZ: case ORDER_AWAKE: case ORDER_SOUND: case ORDER_SOCKET: case ORDER_TELL: case ORDER_ONLINE: case ORDER_FULL:
        gear_order(kind, id, ms, name, head, (uint8_t *)body, size[2]);
        break;
#endif
#ifdef HOLDS
    case ORDER_CONTROLS: desk_controls(id); break;
#endif
#ifdef RUMBLES
    case ORDER_RUMBLE: face_rumble(ms >> 27, (float)(ms >> 20 & 127) / 100, (float)(ms >> 13 & 127) / 100, ms & 8191); break;
#endif
#ifdef CATCHES
    case ORDER_CATCH: desk_catch(id); break;
#endif
#ifdef ASSETS
    case ORDER_ASSET: {
        const DeskFile *f = desk_assets;
        while (f->name && strcmp(f->name, name)) f++;
        fl_answer(desk_app, id, f->name ? RESULT_DONE : RESULT_MISSING, NULL, 0, f->from, (size_t)(f->to - f->from));
        break;
    }
#endif
#ifdef COMPUTES
    case ORDER_COMPUTE: compute_order(id, (uint8_t *)body, size[2]); break;
#endif
#ifdef VIEW
    case ORDER_VIEWS: views_order((uint8_t *)body, size[2]); break;
#endif
#ifdef TALKS
    case ORDER_TALK: talk_order(id, ms, name, body, size[2]); break;
#endif
#ifdef DATABASE
    case ORDER_QUERY: case ORDER_CHANGE: ask_database(kind == ORDER_CHANGE, id, ms, name, size[0], (uint8_t *)head, size[1], (uint8_t *)body, size[2]); break;
#endif
    case ORDER_NOW: {
        time_t seconds = time(NULL);
        struct tm now;
        char text[64];
        localtime_r(&seconds, &now);
        int length = snprintf(text, sizeof text, "%d %d %d %d %d", now.tm_year + 1900, now.tm_mon + 1, now.tm_mday, now.tm_hour, now.tm_min);
        fl_answer(desk_app, id, RESULT_DONE, NULL, 0, (const uint8_t *)text, (size_t)length);
        break;
    }
#ifdef PLACES
    case ORDER_PLACE: face_place(id, ms); break;
#endif
#ifdef SCANS
    case ORDER_SCAN: face_scan(id, name, head); break;
#endif
#ifdef SECRETS
    case ORDER_SECRET: face_secret(id, ms, name, (uint8_t *)body, size[2]); break;
#endif
#ifdef PROVES
    case ORDER_PROVE: face_prove(id, name); break;
#endif
#ifdef CALLS
    case ORDER_CALL: face_call(id, name, (uint8_t *)body, size[2]); break;
#endif
    // What this app was built without. One branch for all, so that an app with none of them does not grow.
#ifndef PROVES
    case ORDER_PROVE:
#endif
#ifndef CALLS
    case ORDER_CALL:
#endif
#ifndef CATCHES
    case ORDER_CATCH:
#endif
#if !defined(PROVES) || !defined(CALLS) || !defined(CATCHES)
        fl_answer(desk_app, id, RESULT_REFUSED, NULL, 0, NULL, 0); break;
#endif
#ifdef ENTERS
    case ORDER_ENTER: face_enter(id, name, head); break;
#endif
#ifdef RECORDS
    case ORDER_RECORD: face_record(id, ms); break;
    case ORDER_RECORDED: face_recorded(ms); break;
#endif
    default: break;
    }
    free(name);
    return true;
}

void desk_work(void) {
    while (take_order()) {}
    check("fl_work");
#ifdef DATABASE
    // The answer to a small order is often here already. A long chain of them still leaves the window time for its frames.
    static bool chained;
    if (chained) return;
    chained = true;
    for (double from = face_now(); hand_stored() && face_now() - from < 4; ) while (take_order()) {}
    chained = false;
#endif
}

void desk_answer(uint32_t id, uint32_t code, const void *head, size_t head_len, const void *body, size_t body_len) {
    fl_answer(desk_app, id, code, head, head_len, body, body_len);
    check("fl_answer");
    desk_work();
    face_ask();
}

void desk_pixels(uint32_t id, const uint32_t *pixels, size_t count) {
    fl_pixels(desk_app, id, pixels, count);
    check("fl_pixels");
    desk_work();
    face_ask();
}

// The field

const Field *desk_field(void) { return &desk.field; }

// Reads the field again and tells the window what became different.
static void look_at_field(void) {
    int32_t at[FL_FIELD] = {0};
    size_t len;
    while ((len = fl_field(desk_app, desk.text.at, desk.text.room, at, FL_FIELD)) > desk.text.room) grow(&desk.text, len);
    check("fl_field");
    Field old = desk.field;
    desk.field = (Field){(const char *)desk.text.at, len, at[0], at[1], at[2], at[3], at[4], at[5], at[6], at[7], at[8], at[9]};
    bool other = old.id != at[7] || old.purpose != at[9];
    if (!desk.typing && (other || old.len != len || old.anchor != at[0] || old.caret != at[1] || old.from != at[2] || old.to != at[3])) face_field(other);
}

static void edit(const char *text, size_t len, int32_t from, int32_t to, int32_t anchor, int32_t caret, bool preview) {
    const Field *f = &desk.field;
    if (!f->id) return;
    if (from < 0) {
        bool open = f->from != f->to;
        from = open ? f->from : f->anchor < f->caret ? f->anchor : f->caret;
        to = open ? f->to : f->anchor < f->caret ? f->caret : f->anchor;
    }
    int32_t n = (int32_t)units_of(text, len);
    bool open = preview && n;
    int32_t at[FL_EDIT] = {from, to, from + anchor, from + caret, open ? from : 0, open ? from + n : 0, f->id};
    desk.typing = true;
    fl_edit(desk_app, (const uint8_t *)text, len, at, FL_EDIT);
    check("fl_edit");
    desk_work();
    look_at_field();
    desk.typing = false;
    face_ask();
}

void desk_type(const char *text, size_t len, int32_t from, int32_t to) {
    int32_t n = (int32_t)units_of(text, len);
    edit(text, len, from, to, n, n, false);
}

void desk_preview(const char *text, size_t len, int32_t anchor, int32_t caret, int32_t from, int32_t to) { edit(text, len, from, to, anchor, caret, true); }

void desk_paste(const char *text, size_t len) {
    fl_text(desk_app, (const uint8_t *)text, len);
    check("fl_text");
    desk_work();
    look_at_field();
    face_ask();
}

static uint32_t after(uint32_t bits) {
    check("fl_event");
    if (bits & ANSWER_COPY) {
        Bytes text = {0};
        while ((text.len = fl_copied(desk_app, text.at, text.room)) > text.room) grow(&text, text.len);
        face_copy((const char *)text.at, text.len);
        free(text.at);
    }
    desk_work();
    look_at_field();
    face_ask();
    if (bits & ANSWER_PASTE) face_paste();
    return bits;
}

static uint32_t event(uint32_t kind, uint32_t id, float a, float b, float c) { return after(fl_event(desk_app, kind, id, a, b, c, face_now())); }

// What a screen reader is told, which also is where the keys can go

static void read_senses(void) {
    if (!desk.stale) return;
    desk.stale = false;
    uint32_t info[2] = {0};
    for (;;) {
        uint32_t answer = fl_semantics(desk_app, (uint32_t *)(void *)desk.senses.at, desk.senses.room / 4, desk.names.at, desk.names.room, info, 2);
        check("fl_semantics");
        if (answer == 0) return;
        if (answer == 1) break;
        grow(&desk.senses, info[0] * sizeof(Sense));
        grow(&desk.names, info[1]);
    }
    desk.sense_count = info[0];
    desk.names.len = info[1];
    desk.news = true;
}

static const Sense *senses(void) { return (const Sense *)(const void *)desk.senses.at; }

bool desk_senses(const Sense **list, uint32_t *count, const char **text) {
    read_senses();
    bool news = desk.news;
    desk.news = false;
    *list = senses();
    *count = desk.sense_count;
    *text = (const char *)desk.names.at;
    return news;
}

#define NONE UINT32_MAX // the `parent` of an entry that lies in no other

static uint64_t id_of(const Sense *s) { return (uint64_t)s->id[1] << 32 | s->id[0]; }

uint32_t desk_box(const Sense *list, const Sense *s) {
    for (uint32_t up = s->parent; up != NONE; up = list[up].parent) if (list[up].role >= ROLE_TABS && list[up].role <= ROLE_TABLE) return list[up].role;
    return 0;
}

const Sense *desk_column(const Sense *list, uint32_t count, const Sense *cell) {
    uint32_t table = cell->parent, column = 0;
    while (table != NONE && list[table].role != ROLE_TABLE) table = list[table].parent;
    if (table == NONE || cell->role != ROLE_CELL) return NULL;
    for (const Sense *s = list + cell->parent + 1; s < cell; s++) column += s->parent == cell->parent;
    for (uint32_t i = table + 1; i < count; i++) {
        if (list[i].role != ROLE_HEAD || column--) continue;
        // One that sorts holds a button with the name.
        return list[i].label_len || i + 1 == count ? &list[i] : &list[i + 1];
    }
    return NULL;
}

// A menu or dialog that is open is all that the list tells of.
static bool lies_over(const Bytes *list) { const Sense *first = (const Sense *)(const void *)list->at; return list->len && (first->role == ROLE_DIALOG || first->role == ROLE_MENU); }

void desk_heard(void (*say)(const char *text, size_t len, bool urgent)) {
    static Bytes last, last_names, page, page_names; // as they were the last time, and before a menu or dialog lay on the page
    static Bytes words;
    const Bytes now_list = {.at = desk.senses.at, .len = desk.sense_count * sizeof(Sense)};
    const bool over = lies_over(&now_list), closed = !over && lies_over(&last);
    // Behind a menu that closed is the same page as before, and what is new there came of the choice.
    Bytes *list = closed ? &page : &last, *names = closed ? &page_names : &last_names;
    const Sense *old = (const Sense *)(const void *)list->at, *now = senses();
    const uint32_t before = (uint32_t)(list->len / sizeof(Sense)), n = desk.sense_count;
    bool moved = !before;
    // First whether this is another screen, then what is new.
    for (int round = 0; round < 2; round++) for (uint32_t i = 0; i < n; i++) {
        const Sense *s = &now[i], *o = NULL;
        const bool news = s->role == ROLE_STATUS || s->role == ROLE_ALERT, page = s->role == ROLE_HEADING || s->role == ROLE_DIALOG || s->role == ROLE_MENU;
        if (round ? !news : !page && s->role != ROLE_SCROLL && s->role != ROLE_LIST) continue;
        // Mostly it is where it was.
        for (uint32_t k = 0; !o && k < before; k++) if (id_of(&old[(i + k) % before]) == id_of(s)) o = &old[(i + k) % before];
        const char *text = (const char *)desk.names.at + s->label;
        if (!round) moved |= o ? !page && s->value != o->value : page;
        else if (o ? s->label_len != o->label_len || memcmp(text, names->at + o->label, s->label_len) : !moved && !(s->flags & FLAG_AWAY)) {
            // With the button that came with it, such as "Undo".
            const Sense *button = !o && i + 1 < n && s[1].flags & FLAG_TAPS && s[1].parent == s->parent ? s + 1 : NULL;
            for (uint32_t k = 0; button && k < before; k++) if (id_of(&old[k]) == id_of(button)) button = NULL;
            words.len = 0;
            add_bytes(&words, text, s->label_len);
            if (button) add_bytes(&words, ", ", 2);
            if (button) add_bytes(&words, (const char *)desk.names.at + button->label, button->label_len);
            say((const char *)words.at, words.len, s->role == ROLE_ALERT);
        }
    }
    for (int k = 0; k < (over ? 1 : 2); k++) {
        list = k ? &page : &last;
        names = k ? &page_names : &last_names;
        list->len = names->len = 0;
        add_bytes(list, now, n * sizeof(Sense));
        add_bytes(names, desk.names.at, desk.names.len);
    }
}

void desk_act(const Sense *s, uint32_t kind, float value) { after(fl_action(desk_app, id_of(s), kind, value)); }

// The ring around the control that the keys are on

static bool is_control(const Sense *s) { return s->flags & FLAG_TAPS || s->role == ROLE_FIELD || s->role == ROLE_SLIDER; }

static const Sense *find(uint64_t id) {
    for (uint32_t i = 0; id && i < desk.sense_count; i++) if (id_of(&senses()[i]) == id) return &senses()[i];
    return NULL;
}

static Stop stop_at(uint32_t i) {
    const Sense *s = &senses()[i];
    Stop on = {.id = id_of(s), .at = i, .name = s->role};
    for (uint32_t k = 0; k < s->label_len; k++) on.name = on.name * 31 + desk.names.at[s->label + k];
    uint32_t up = s->parent;
    while (up != NONE && senses()[up].role != ROLE_SCROLL && senses()[up].role != ROLE_LIST) up = senses()[up].parent;
    if (up != NONE) on.in = id_of(&senses()[up]);
    return on;
}

// Finds the place in a new list. In a menu it goes to the choice that is on, and after that back to what opened it.
static void keep_place(void) {
    const uint32_t n = desk.sense_count;
    const bool menu = n && senses()->role == ROLE_MENU, over = menu || (n && senses()->role == ROLE_DIALOG);
    const Sense *s = find(desk.on.id);
    if (over && !desk.over) {
        desk.opener = s ? (Stop){0} : desk.on;
        uint32_t first = NONE;
        for (uint32_t i = 0; menu && !s && i < n; i++) if (is_control(&senses()[i]) && (first == NONE || (senses()[i].flags & FLAG_ON && !(senses()[first].flags & FLAG_ON)))) first = i;
        if (first != NONE) s = &senses()[first];
    } else if (!over && desk.over && !s) s = find((desk.on = desk.opener).id);
    desk.over = over;
    // What comes before a control can give it another id. It must be the only one of its name, or it is not known which.
    if (!s && !over && desk.on.id) for (uint32_t i = 0, many = 0; i < n; i++) {
        const Stop one = is_control(&senses()[i]) ? stop_at(i) : (Stop){0};
        if (one.name == desk.on.name && one.in == desk.on.in) s = many++ ? NULL : &senses()[i];
    }
    if (s) desk.on = stop_at((uint32_t)(s - senses()));
    if (desk.ring) desk.ring = desk.on.id;
}

// Its control may have moved or be gone. Gone for a moment, its place still counts.
static void show_ring(void) {
    if (desk.on.id) {
        read_senses();
        keep_place();
    }
    const Sense *s = find(desk.ring);
    float box[4] = {0};
    if (s && !(s->flags & FLAG_AWAY)) memcpy(box, &s->x, sizeof box);
    // The two ends of a stretch lie in the same place.
    if (desk.ringed == desk.ring && !memcmp(box, desk.ring_box, sizeof box)) return;
    desk.ringed = desk.ring;
    memcpy(desk.ring_box, box, sizeof box);
    face_ring(box[0], box[1], box[2], box[3]);
}

uint64_t desk_ring(void) { return desk.ring; }

static void set_ring(uint64_t id) {
    desk.ring = id;
    desk.on = (Stop){.id = id};
    show_ring();
}

void desk_go(uint64_t id) {
    const Sense *s = find(id);
    if (desk.ring && s && is_control(s)) set_ring(id);
}

void desk_note(uint64_t id) {
    const Sense *s = find(id);
    if (!desk.ring && s) desk.on = stop_at((uint32_t)(s - senses()));
}

// The place of the tabs, choices or menu that an entry is in, or NONE.
static uint32_t set_of(uint32_t i) {
    uint32_t up = senses()[i].parent;
    while (up != NONE && senses()[up].role != ROLE_TABS && senses()[up].role != ROLE_CHOICES && senses()[up].role != ROLE_MENU) up = senses()[up].parent;
    return up;
}

// Tab stops once in tabs and choices, at the one that is on or else the first. The arrows go on from there.
static bool is_stop(uint32_t i, uint32_t from) {
    if (!is_control(&senses()[i])) return false;
    uint32_t set = set_of(i);
    if (set == NONE || senses()[set].role == ROLE_MENU || senses()[i].role != ROLE_CHOICE) return true;
    if (from != NONE && set_of(from) == set) return false;
    uint32_t first = NONE;
    for (uint32_t k = set; k < desk.sense_count; k++) {
        if (senses()[k].role != ROLE_CHOICE || set_of(k) != set) continue;
        if (senses()[k].flags & FLAG_ON) return k == i;
        if (first == NONE) first = k;
    }
    return first == i;
}

// An arrow, Home or End in such a box. Going to a choice makes it, except in a menu, where Enter does.
static bool step_in_set(uint32_t at, int key) {
    uint32_t set = set_of(at), first = NONE, last = NONE, before = NONE, after = NONE, to = NONE;
    if (set == NONE) return false;
    for (uint32_t k = set; k < desk.sense_count; k++) {
        if (!is_control(&senses()[k]) || set_of(k) != set) continue;
        if (first == NONE) first = k;
        if (k < at) before = k;
        if (k > at && after == NONE) after = k;
        last = k;
    }
    if (before == NONE) before = last;
    if (after == NONE) after = first;
    uint32_t role = senses()[set].role;
    bool turned = senses()[at].flags & FLAG_BACK;
    if (key == KEY_HOME) to = first;
    if (key == KEY_END) to = last;
    if (role != ROLE_TABS && key == KEY_UP) to = before;
    if (role != ROLE_TABS && key == KEY_DOWN) to = after;
    if (role != ROLE_MENU && key == KEY_LEFT) to = turned ? after : before;
    if (role != ROLE_MENU && key == KEY_RIGHT) to = turned ? before : after;
    if (to == NONE) return false;
    Sense next = senses()[to];
    desk_act(&next, ACT_SHOW, 0);
    if (role != ROLE_MENU && next.role == ROLE_CHOICE && !(next.flags & FLAG_ON)) {
        // It must be on by the time a reader comes to it.
        desk_act(&next, ACT_TAP, 0);
        desk.on = stop_at(to);
        desk.ring = desk.on.id;
        desk.ring_later = true;
        face_ask();
    } else set_ring(id_of(&next));
    return true;
}

// Tab: the next control in reading order.
static void step(bool back) {
    read_senses();
    uint32_t n = desk.sense_count, at = back ? 0 : n - 1, from = NONE;
    // On the same page the keys go on beside what is gone.
    if (desk.on.in && find(desk.on.in) && desk.on.at <= n) at = back ? desk.on.at : desk.on.at - 1;
    for (uint32_t i = 0; i < n; i++) {
        const Sense *s = &senses()[i];
        if (desk.field.id ? s->role == ROLE_FIELD && s->flags & FLAG_FOCUSED : desk.on.id && id_of(s) == desk.on.id) at = from = i;
    }
    for (uint32_t i = 0; i < n; i++) {
        at = (at + (back ? n - 1 : 1)) % n;
        if (is_stop(at, from)) break;
    }
    if (!n || !is_control(&senses()[at])) return;
    Sense next = senses()[at];
    desk_act(&next, ACT_SHOW, 0);
    if (next.role == ROLE_FIELD) {
        set_ring(0);
        desk_act(&next, ACT_FOCUS, 0);
    } else {
        if (desk.field.id) event(EVENT_KEY, 0, KEY_ESCAPE, 0, 0); // the field gives up the focus
        set_ring(id_of(&next));
    }
}

// Scrolling

static void glide(uint32_t pad, float x, float y, float way, float tau) {
    if (!desk.rest) desk.glided = face_now();
    desk.rest += way;
    desk.rest_x = x;
    desk.rest_y = y;
    desk.tau = tau;
    desk.rest_pad = pad;
    face_ask();
}

static void glide_on(double now) {
    if (!desk.rest) return;
    float part = fabsf(desk.rest) < 1 ? desk.rest : desk.rest * (1 - expf((float)fmin(0, desk.glided - now) / desk.tau));
    desk.rest -= part;
    desk.glided = now;
    fl_event(desk_app, EVENT_WHEEL, desk.rest_pad, desk.rest_x, desk.rest_y, part, now);
}

void desk_wheel(bool side, uint32_t pad, float x, float y, float way, float ms) {
    if (ms && !side) { glide(pad, x, y, way, ms); return; }
    desk.rest = 0;
    event(EVENT_WHEEL, side | pad, x, y, way);
}

void desk_zoom(float x, float y, float way) { event(EVENT_WHEEL, 2, x, y, way); }

// The keys scroll what the ring is in, or else the largest region.
static void scroll(float way) {
    read_senses();
    float x = desk.w / 2, y = desk.h / 2, most = 0;
    const Sense *on = find(desk.ring);
    float at_x = on ? on->x + on->w / 2 : -1, at_y = on ? on->y + on->h / 2 : -1;
    for (uint32_t i = 0; i < desk.sense_count; i++) {
        const Sense *s = &senses()[i];
        if ((s->role != ROLE_SCROLL && s->role != ROLE_LIST) || s->flags & FLAG_AWAY) continue;
        if (at_x >= s->x && at_x < s->x + s->w && at_y >= s->y && at_y < s->y + s->h) { x = at_x; y = at_y; break; }
        if (s->w * s->h > most) { most = s->w * s->h; x = s->x + s->w / 2; y = s->y + s->h / 2; }
    }
    if (fabsf(way) >= 1e6f) desk_wheel(false, 0, x, y, way, 0);
    else glide(0, x, y, way, GLIDE);
}

// Events

bool desk_key(int key, bool shift) {
    bool typing = desk.field.id != 0;
    if (key == KEY_TAB) { step(shift); return true; }
    if (key == KEY_ESCAPE) {
        if (event(EVENT_KEY, 0, KEY_ESCAPE, 0, 0) & ANSWER_USED || event(EVENT_KEY, 0, KEY_BACK, 0, 0) & ANSWER_USED) return true;
        set_ring(0);
        return false;
    }
    float page = desk.h * 0.9f;
    if (key == KEY_PAGE_UP || key == KEY_PAGE_DOWN) { scroll(key == KEY_PAGE_UP ? -page : page); return true; }
    if (!typing) {
        read_senses();
        const Sense *on = find(desk.ring);
        if (key == KEY_ENTER || key == KEY_SPACE) {
            if (on && on->flags & FLAG_TAPS) desk_act(&(Sense){.id = {on->id[0], on->id[1]}}, ACT_TAP, 0);
            else if (key == KEY_SPACE) scroll(shift ? -page : page);
            return true;
        }
        // The handle of a row is a slider too, with the most at the top.
        const bool turned = on && on->flags & FLAG_BACK;
        const bool more = key == KEY_UP || key == (turned ? KEY_LEFT : KEY_RIGHT), less = key == KEY_DOWN || key == (turned ? KEY_RIGHT : KEY_LEFT);
        if (on && on->role == ROLE_SLIDER && (more || less)) {
            desk_act(&(Sense){.id = {on->id[0], on->id[1]}}, ACT_SET, on->value + (more ? 0.05f : -0.05f));
            return true;
        }
        if (on && !shift && step_in_set((uint32_t)(on - senses()), key)) return true;
        // With Shift they change what is selected in a text that nobody types into.
        if (!shift && (key == KEY_UP || key == KEY_DOWN)) { scroll(key == KEY_UP ? -LINE : LINE); return true; }
        if (!shift && (key == KEY_HOME || key == KEY_TOP)) { scroll(-1e7f); return true; }
        if (!shift && (key == KEY_END || key == KEY_BOTTOM)) { scroll(1e7f); return true; }
    }
    return key < KEY_TAB && event(EVENT_KEY, 0, (float)key, shift, 0) & ANSWER_USED;
}

void desk_erase(int key) {
    if (!desk.field.id) return;
    if (desk.field.anchor == desk.field.caret) desk_key(key, true);
    if (desk.field.anchor != desk.field.caret) desk_key(KEY_BACKSPACE, false);
}

void desk_pointer(uint32_t kind, uint32_t id, float x, float y, bool mouse) {
    desk.mouse = false;
    if (kind == EVENT_DOWN) { desk.rest = 0; set_ring(0); }
    if (kind == EVENT_MOVE) {
        // Nothing it does changes the field but the selection, which the next frame tells.
        fl_event(desk_app, kind, id, x, y, mouse, face_now());
        check("fl_event");
        desk_work();
        face_ask();
    } else event(kind, id, x, y, mouse);
}

void desk_hover(float x, float y) {
    desk.mouse = x >= 0;
    desk.mouse_x = x;
    desk.mouse_y = y;
    uint32_t bits = fl_event(desk_app, EVENT_HOVER, 0, x, y, 0, face_now());
    if (bits & ANSWER_USED) face_ask();
    face_look(bits & (ANSWER_HAND | ANSWER_BEAM));
}

uint32_t desk_frame(double now, uint32_t *pixels, size_t count, int32_t damage[4]) {
    glide_on(now);
#ifdef CATCHES
    tell_mouse();
#endif
    uint32_t bits = FRAME_AGAIN;
    // Words come in a few rounds: measured, then drawn, and once more for rows that came into view.
    for (int round = 0; bits & FRAME_AGAIN && round < 8; round++) {
        bits = fl_frame(desk_app, now, pixels, count, damage, damage ? 4 : 0);
        check("fl_frame");
        desk_work();
    }
    if (bits & (FRAME_CHANGED | FRAME_REWORDED)) desk.stale = true;
    if (bits & (FRAME_CHANGED | FRAME_REWORDED) || desk.ring_later) show_ring();
    desk.ring_later = false;
    if (bits & FRAME_EDITED) look_at_field();
    // What lies under the mouse also changes when the page moves.
    if (desk.mouse && bits & FRAME_CHANGED) desk_hover(desk.mouse_x, desk.mouse_y);
    if (bits & (FRAME_ANIMATING | FRAME_AGAIN) || desk.rest) face_ask();
    return bits;
}

void desk_resize(float w, float h, float scale) {
    if (w == desk.w && h == desk.h && scale == desk_scale) return;
    bool dense = scale != desk_scale;
    desk.w = w;
    desk.h = h;
    desk_scale = scale;
    if (dense && !BARE) event(EVENT_SYSTEM_TEXT, 0, scale, 0, 0);
    event(EVENT_RESIZE, 0, w, h, scale);
}

void desk_insets(float left, float top, float right, float bottom) {
    float now[4] = {left, top, right, bottom};
    if (!memcmp(now, desk.insets, sizeof now)) return;
    memcpy(desk.insets, now, sizeof now);
    event(EVENT_INSETS_START, 0, left, top, 0);
    event(EVENT_INSETS_END, 0, right, bottom, 0);
}

void desk_pause(void) { event(EVENT_PAUSE, 0, 0, 0, 0); }

bool desk_back_swipe(uint32_t step, float far) { return event(EVENT_BACK_SWIPE, step, far, 0, 0) & ANSWER_USED; }

// Two letters as ten bits, or 0 when there are other signs or a third letter.
static uint32_t two_letters(const char *t) {
    if (!isalpha((unsigned char)t[0]) || !isalpha((unsigned char)t[1]) || isalpha((unsigned char)t[2])) return 0;
    return (uint32_t)(t[0] & 31) << 5 | (uint32_t)(t[1] & 31);
}

void desk_around(int32_t accent, uint32_t is, float text, const char *language) {
    uint32_t first = language && *language ? two_letters(language) : 0;
    // The region is the last part, behind a script such as `zh-Hant-TW`.
    const char *last = first ? language + 2 : "";
    for (const char *t = last; *t && *t != '.' && *t != '@'; t++) if (*t == '-' || *t == '_') last = t;
    uint32_t region = first && *last && *last != '.' && *last != '@' ? two_letters(last + 1) : 0;
    event(EVENT_AROUND, is, (float)accent, text, (float)(first << 10 | region));
}

bool desk_open(float w, float h, float scale, const char *address) {
    const DeskFile *f = desk_files;
#ifdef PLAIN_FONTS
    desk_app = fl_open_plain(w, h, scale, f->from, (size_t)(f->to - f->from));
#else
    desk_app = fl_open(w, h, scale, f->from, (size_t)(f->to - f->from));
#endif
    check("fl_open");
    if (!desk_app) return false;
    desk.w = w;
    desk.h = h;
    desk_scale = scale;
    desk.address = inside(address);
    for (f++; f->name; f++) fl_picture(desk_app, (const uint8_t *)f->name, strlen(f->name), f->from, (size_t)(f->to - f->from));
    if (!BARE) event(EVENT_SYSTEM_TEXT, 0, scale, 0, 0);
#ifdef RELOAD
    dev_start();
#endif
    return true;
}
