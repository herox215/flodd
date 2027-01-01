// A window without a toolkit: it speaks the protocol of X11 itself and the core draws every pixel, so nothing but libc is loaded. It is what
// desk.c wants from a system, as window.c is with GTK. Made for programs that have to be there at once, see "Bare windows" in docs/guide.md.
#include "../desktop/desk.h"
#include "keys.h"
#include <dlfcn.h>
#include <math.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/eventfd.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/uio.h>
#include <time.h>
#include <unistd.h>

// What a notch of the wheel moves and how long it glides, the least time between two frames, and when the window rests.
enum { NOTCH = 100, GLIDE = 45, FRAME = 16, REST = 500 };
enum { PAGE = 1024 }; // pixels in a page of memory
enum { MOST_COPIED = (0xffff - 6) * 4 }; // the length of a request is a number of words below 65536, and 6 of them are its head
enum { KEY_PRESS = 2, BUTTON_PRESS = 4, BUTTON_RELEASE, MOTION, LEAVE = 8, EXPOSE = 12, CONFIGURE = 22, SELECTION_CLEAR = 29, SELECTION_REQUEST,
       SELECTION_NOTIFY, MESSAGE = 33, MAPPING };
enum { CREATE_WINDOW = 1, CHANGE_WINDOW, MAP_WINDOW = 8, INTERN = 16, SET_PROPERTY = 18, GET_PROPERTY = 20, OWN = 22, CONVERT = 24, SEND = 25,
       GET_FOCUS = 43, OPEN_FONT = 45, CREATE_GC = 55, CHANGE_GC, FILL = 70, PUT_IMAGE = 72, GLYPH_CURSOR = 94, GET_KEYS = 101 };
enum { ATOM = 4, CARDINAL = 6, RESOURCES = 23, STRING = 31, NAME = 39, SIZE_HINTS = 40, WM_SIZE_HINTS = 41, CLASS = 67 }; // atoms that X11 always has
static const char *const NAMES[] = {"WM_PROTOCOLS", "WM_DELETE_WINDOW", "_NET_WM_NAME", "UTF8_STRING", "CLIPBOARD", "TARGETS", "_NET_WM_PID"};
enum { PROTOCOLS, CLOSE, TITLE_NAME, UTF8, CLIPBOARD, TARGETS, PID, ATOMS };
#define PAIR(a, b) ((uint32_t)(uint16_t)(a) | (uint32_t)(uint16_t)(b) << 16)

static struct {
    int line, soon; // the connection, and what wakes the program from another thread
    uint16_t sent; // requests so far
    Bytes in, out, kept; // what came and is not read, what waits to go, and events that came before an answer
    size_t read;
    uint32_t base, root, window, gc, atoms[ATOMS], font, cursors[2], key_count, *keys;
    uint8_t first_key, last_key, per_key;
    int width, height; // in physical pixels
    float scale, text;
    uint32_t *pixels, *plain; // the colour of each page of them that rests, or 0
    bool lit, asked, busy; // the window is on the screen, a frame is due, and the last one is not there yet
    uint32_t ink; // the colour that the screen fills with
    uint16_t fence;
    double framed, wake; // when the last frame was, and when desk_wake is due
    uint32_t look;
    int ring[4];
    char *copied;
    size_t copied_len;
} win = {.wake = INFINITY};

static const char *desk_language(void);
static void fail(const char *why) { fprintf(stderr, "%s: %s\n", APP, why); exit(1); }

// The line to the screen

static void flush(void) {
    for (size_t at = 0; at < win.out.len; ) {
        ssize_t n = write(win.line, win.out.at + at, win.out.len - at);
        if (n <= 0) exit(0); // the screen is gone
        at += (size_t)n;
    }
    win.out.len = 0;
}

// One request with `count` words and then `len` bytes.
static uint16_t request(uint8_t op, uint8_t detail, const uint32_t *words, size_t count, const void *more, size_t len) {
    static const uint8_t none[4];
    uint32_t head = op | (uint32_t)detail << 8 | (uint32_t)(1 + count + (len + 3) / 4) << 16;
    add_bytes(&win.out, &head, 4);
    add_bytes(&win.out, words, count * 4);
    if (len) add_bytes(&win.out, more, len);
    add_bytes(&win.out, none, -len & 3);
    return ++win.sent;
}
#define ASK(op, detail, ...) request(op, detail, (const uint32_t[]){__VA_ARGS__}, sizeof((const uint32_t[]){__VA_ARGS__}) / 4, NULL, 0)

static void fill(void) {
    if (win.read) {
        memmove(win.in.at, win.in.at + win.read, win.in.len - win.read);
        win.in.len -= win.read;
        win.read = 0;
    }
    uint8_t some[4096];
    ssize_t n = read(win.line, some, sizeof some);
    if (n <= 0) exit(0);
    add_bytes(&win.in, some, (size_t)n);
}

static uint16_t u16(const uint8_t *at) { uint16_t v; memcpy(&v, at, 2); return v; }
static uint32_t u32(const uint8_t *at) { uint32_t v; memcpy(&v, at, 4); return v; }

// What came next, or NULL when not all of it is here. It is gone after the next `fill`.
static const uint8_t *next(void) {
    const uint8_t *at = win.in.at + win.read;
    size_t here = win.in.len - win.read, size = 32;
    if (here >= 32 && (*at == 1 || *at == 35)) size += (size_t)u32(at + 4) * 4;
    if (here < size) return NULL;
    win.read += size;
    return at;
}

// Waits for the answer to a request. NULL: there is none.
static const uint8_t *answer(uint16_t to) {
    flush();
    for (;;) {
        for (const uint8_t *at; (at = next()); ) {
            if (*at < 2 && u16(at + 2) == to) return *at ? at : NULL;
            if (*at > 1) add_bytes(&win.kept, at, 32); else if (u16(at + 2) == win.fence) win.busy = false;
        }
        fill();
    }
}

static void set(uint32_t name, uint32_t type, uint32_t format, const void *value, size_t count) {
    request(SET_PROPERTY, 0, (uint32_t[]){win.window, name, type, format, (uint32_t)count}, 5, value, count * (format / 8));
}

// Reads the cookie for the screen `number` out of the file where the system keeps it. Its four parts have their length before them, the highest byte first.
static size_t cookie(const char *number, uint8_t *to, size_t room) {
    char path[4096];
    if (getenv("XAUTHORITY")) snprintf(path, sizeof path, "%s", getenv("XAUTHORITY"));
    else snprintf(path, sizeof path, "%s/.Xauthority", getenv("HOME") ? getenv("HOME") : "");
    FILE *file = fopen(path, "rb");
    size_t found = 0;
    while (file && !found && fgetc(file) != EOF && fgetc(file) != EOF) {
        uint8_t part[4][256];
        size_t len[4];
        for (int i = 0; i < 4; i++) {
            len[i] = (size_t)fgetc(file) << 8;
            len[i] |= (size_t)fgetc(file);
            if (len[i] > 255 || fread(part[i], 1, len[i], file) != len[i]) { fclose(file); return 0; }
            part[i][len[i]] = 0;
        }
        if ((!len[1] || !strcmp((char *)part[1], number)) && !strcmp((char *)part[2], "MIT-MAGIC-COOKIE-1") && len[3] <= room) memcpy(to, part[3], found = len[3]);
    }
    if (file) fclose(file);
    return found;
}

static void connect_screen(void) {
    const char *name = getenv("DISPLAY"), *colon = name ? strrchr(name, ':') : NULL;
    if (!colon) fail("there is no X11 screen to open a window on");
    char number[16];
    int screen = 0;
    snprintf(number, sizeof number, "%.*s", (int)strcspn(colon + 1, "."), colon + 1);
    if (strchr(colon, '.')) screen = atoi(strchr(colon, '.') + 1);
    // First the name without a file, as Xlib does.
    struct sockaddr_un at = {.sun_family = AF_UNIX};
    int len = snprintf(at.sun_path + 1, sizeof at.sun_path - 1, "/tmp/.X11-unix/X%s", number);
    win.line = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (connect(win.line, (struct sockaddr *)&at, (socklen_t)(offsetof(struct sockaddr_un, sun_path) + 1 + (size_t)len))) {
        memmove(at.sun_path, at.sun_path + 1, (size_t)len + 1);
        if (connect(win.line, (struct sockaddr *)&at, sizeof at)) fail("the X11 screen does not answer");
    }
    static const char KIND[20] = "MIT-MAGIC-COOKIE-1";
    uint8_t secret[256] = {0};
    size_t n = cookie(number, secret, sizeof secret);
    add_bytes(&win.out, (uint32_t[]){'l' | 11 << 16, PAIR(0, n ? 18 : 0), PAIR(n, 0)}, 12);
    if (n) { add_bytes(&win.out, KIND, 20); add_bytes(&win.out, secret, (n + 3) & ~(size_t)3); }
    flush();
    do fill(); while (win.in.len < 8 || win.in.len < 8 + (size_t)u16(win.in.at + 6) * 4);
    const uint8_t *all = win.in.at;
    if (*all != 1) fail("the X11 screen lets no window in");
    win.base = u32(all + 12);
    win.first_key = all[34];
    win.last_key = all[35];
    const uint8_t *s = all + 40 + ((u16(all + 24) + 3) & ~3) + 8 * all[29];
    for (; screen > 0; screen--) {
        int depths = s[39];
        for (s += 40; depths > 0; depths--) s += 8 + 24 * u16(s + 2);
    }
    if (s[38] != 24) fail("the X11 screen has other colours than 24 bits");
    win.root = u32(s);
    win.width = u16(s + 20);
    win.height = u16(s + 22);
    win.read = 8 + (size_t)u16(all + 6) * 4;
}

static uint32_t fresh(void) { static uint32_t n; return win.base | ++n; }

// Frames

double face_now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (double)t.tv_sec * 1000 + (double)t.tv_nsec / 1e6;
}

// Most of a window has one colour. While nothing moves, the system gets the memory of these parts back.
static size_t pages(void) { return ((size_t)win.width * (size_t)win.height + PAGE - 1) / PAGE; }

static void rest(void) {
    win.plain = calloc(pages(), 4);
    for (size_t i = 0; win.plain && i < pages(); i++) {
        const uint32_t *page = win.pixels + i * PAGE;
        if (!page[0] || memcmp(page, page + 1, (PAGE - 1) * 4)) continue;
        win.plain[i] = page[0];
        madvise((void *)page, PAGE * 4, MADV_DONTNEED);
    }
}

static void wake_up(void) {
    if (!win.plain) return;
    for (size_t i = 0; i < pages(); i++) if (win.plain[i]) for (int k = 0; k < PAGE; k++) win.pixels[i * PAGE + (size_t)k] = win.plain[i];
    free(win.plain);
    win.plain = NULL;
}

static uint32_t swapped(uint32_t p) { return (p & 0xff00ff00u) | (p >> 16 & 0xff) | (p & 0xff) << 16; }

// Sends a part of the core's pixels, with red and blue swapped. Rows of one colour need only that.
enum { WIDE = 1 << 14 }; // no more goes at once
static void show(int x, int y, int w, int h) {
    if (w > WIDE) { show(x + WIDE, y, w - WIDE, h); w = WIDE; }
    int right = x + w < win.width ? x + w : win.width, bottom = y + h < win.height ? y + h : win.height;
    x = x < 0 ? 0 : x;
    y = y < 0 ? 0 : y;
    if (!win.lit || right <= x || bottom <= y) return;
    wake_up();
    w = right - x;
    static uint32_t part[WIDE];
    const int *r = win.ring, thick = (int)(2 * win.scale), most = WIDE / w;
    for (int rows; y < bottom; y += rows) {
        const uint32_t *from = win.pixels + (size_t)y * (size_t)win.width + x;
        #define PLAIN(line) (!memcmp(from, from + 1, (size_t)(w - 1) * 4) && !memcmp(from, from + (size_t)((line) - y) * (size_t)win.width, (size_t)w * 4))
        #define RINGED(line) (r[2] && (line) >= r[1] && (line) < r[3])
        rows = 0;
        while (y + rows < bottom && !RINGED(y + rows) && PLAIN(y + rows)) rows++;
        if (rows) {
            if (win.ink != swapped(*from)) ASK(CHANGE_GC, 0, win.gc, 1 << 2, win.ink = swapped(*from));
            ASK(FILL, 0, win.window, win.gc, PAIR(x, y), PAIR(w, rows));
            continue;
        }
        uint32_t *to = part;
        for (int line = y; line < bottom && rows < most; line++, rows++) {
            from = win.pixels + (size_t)line * (size_t)win.width;
            for (int i = x; i < right; i++) *to++ = swapped(from[i]);
            // The ring around the control that the keys are on.
            if (RINGED(line)) for (int i = x > r[0] ? x : r[0]; i < right && i < r[2]; i++)
                if (i < r[0] + thick || i >= r[2] - thick || line < r[1] + thick || line >= r[3] - thick) to[i - right] = 0xff3584e4;
        }
        request(PUT_IMAGE, 2, (uint32_t[]){win.window, win.gc, PAIR(w, rows), PAIR(x, y), 24 << 8}, 5, part, (size_t)w * (size_t)rows * 4);
        flush();
    }
    // Its answer tells that all of this is on the screen.
    win.fence = ASK(GET_FOCUS, 0, 0);
    win.busy = true;
}

static void frame(void) {
    win.asked = false;
    wake_up();
    win.framed = face_now();
    int32_t d[4] = {0};
    uint32_t bits = desk_frame(win.framed, win.pixels, (size_t)win.width * (size_t)win.height, d);
    if (bits & FRAME_CHANGED) show(d[0], d[1], d[2], d[3]);
}

static void size(int w, int h) {
    free(win.plain);
    win.plain = NULL;
    if (win.pixels) munmap(win.pixels, pages() * PAGE * 4);
    win.width = w;
    win.height = h;
    win.pixels = mmap(NULL, pages() * PAGE * 4, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
    if (win.pixels == MAP_FAILED) fail("there is no memory for the window");
    if (desk_app) desk_resize((float)w / win.scale, (float)h / win.scale, win.scale);
}

void face_ask(void) { win.asked = true; }
void face_wake(double ms) { win.wake = face_now() + ms; }
void face_soon(void) { uint64_t one = 1; if (write(win.soon, &one, 8) < 0) abort(); }

void face_ring(float x, float y, float w, float h) {
    int old[4];
    memcpy(old, win.ring, sizeof old);
    float s = win.scale;
    memcpy(win.ring, w > 0 ? (int[]){(int)((x - 3) * s), (int)((y - 3) * s), (int)((x + w + 3) * s), (int)((y + h + 3) * s)} : (int[4]){0}, sizeof old);
    show(old[0], old[1], old[2] - old[0], old[3] - old[1]);
    show(win.ring[0], win.ring[1], win.ring[2] - win.ring[0], win.ring[3] - win.ring[1]);
}

// The hand and the beam are letters of a font that X11 always has.
void face_look(uint32_t bits) {
    if (bits == win.look) return;
    win.look = bits;
    uint32_t cursor = 0;
    if (bits) {
        int i = !(bits & ANSWER_HAND), letter = i ? 152 : 60;
        if (!win.font) request(OPEN_FONT, 0, (uint32_t[]){win.font = fresh(), 6}, 2, "cursor", 6);
        if (!win.cursors[i]) ASK(GLYPH_CURSOR, 0, win.cursors[i] = fresh(), win.font, win.font, PAIR(letter, letter + 1), 0, PAIR(0, 0xffff), PAIR(0xffff, 0xffff));
        cursor = win.cursors[i];
    }
    ASK(CHANGE_WINDOW, 0, win.window, 1 << 14, cursor);
}

// Keys

// libxkbcommon knows the letters of all keys, and what a dead key makes of the next one. Every desktop has it, and only who writes needs it.
static struct { bool tried; uint32_t (*letter)(uint32_t); int (*feed)(void *, uint32_t), (*status)(void *), (*text)(void *, char *, size_t); void (*reset)(void *), *state; } xkb;

static void open_xkb(void) {
    xkb.tried = true;
    void *lib = dlopen("libxkbcommon.so.0", RTLD_NOW);
    if (!lib) return;
    #define FIND(to, name) *(void **)&to = dlsym(lib, name)
    void *(*context)(int), *(*table)(void *, const char *, int), *(*state)(void *, int);
    FIND(xkb.letter, "xkb_keysym_to_utf32"); FIND(xkb.feed, "xkb_compose_state_feed"); FIND(xkb.status, "xkb_compose_state_get_status");
    FIND(xkb.text, "xkb_compose_state_get_utf8"); FIND(xkb.reset, "xkb_compose_state_reset");
    FIND(context, "xkb_context_new"); FIND(table, "xkb_compose_table_new_from_locale"); FIND(state, "xkb_compose_state_new");
    void *all = context && table && state && xkb.feed && xkb.status && xkb.text && xkb.reset ? context(0) : NULL, *known = all ? table(all, desk_language(), 0) : NULL;
    if (known) xkb.state = state(known, 0);
}

static void type(uint32_t value) {
    char text[64];
    if (!xkb.tried) open_xkb();
    if (xkb.state && xkb.feed(xkb.state, value)) {
        int status = xkb.status(xkb.state); // 1: more keys follow, 2: this is the letter, 3: they make none
        if (status == 1) return;
        if (status == 2) desk_type(text, (size_t)xkb.text(xkb.state, text, sizeof text), -1, -1);
        if (status) { xkb.reset(xkb.state); return; }
    }
    uint32_t c = xkb.letter ? xkb.letter(value) : value < 0x100 ? value : value >> 24 == 1 ? value & 0xffffff : 0;
    if (c < 32 || c == 127) return;
    size_t n = 0;
    if (c < 0x80) text[n++] = (char)c;
    else {
        int more = c < 0x800 ? 1 : c < 0x10000 ? 2 : 3;
        text[n++] = (char)((0xff00 >> (more + 1) & 0xff) | c >> 6 * more);
        while (more--) text[n++] = (char)(0x80 | (c >> 6 * more & 63));
    }
    desk_type(text, n, -1, -1);
}

static uint32_t at_level(uint8_t code, uint32_t level) {
    uint32_t i = (uint32_t)(code - win.first_key) * win.per_key + level;
    return code >= win.first_key && level < win.per_key && i < win.key_count ? win.keys[i] : 0;
}

static void key(uint8_t code, uint32_t held) {
    if (!win.keys) {
        const uint8_t *all = answer(ASK(GET_KEYS, 0, win.first_key | (uint32_t)(win.last_key - win.first_key + 1) << 8));
        if (!all || !(win.keys = malloc(win.key_count = u32(all + 4) * 4))) return;
        win.per_key = all[1];
        memcpy(win.keys, all + 32, win.key_count);
        win.key_count /= 4;
    }
    bool shift = held & 1, ctrl = held & 4, alt = held & 8;
    uint32_t group = held >> 13 & 1 ? 2 : 0, up = shift, pad = at_level(code, 1);
    if (held & 16 && pad >= 0xffaa && pad <= 0xffb9) up = !shift; // the numbers beside the others
    uint32_t value = held & 128 ? at_level(code, group + 4 + up) : 0;
    if (!value) value = at_level(code, group + up);
    if (!value) value = at_level(code, group);
    if (held & 2 && !shift && ((value >= 'a' && value <= 'z') || (value >= 0xe0 && value <= 0xfe && value != 0xf7))) value -= 32;
    // Ctrl and C copy on a Russian keyboard too.
    if ((ctrl || alt) && (value < 32 || value > 126) && value < 0xff00) for (uint32_t i = 0; i < 4; i += 2) if (at_level(code, i) - 32 < 95) { value = at_level(code, i); break; }
    bool writes = desk_field()->id != 0;
    if (ctrl && (value == K_BACKSPACE || value == K_DELETE)) { desk_erase(value == K_DELETE ? KEY_WORD_RIGHT : KEY_WORD_LEFT); return; }
    if (ctrl && ((value | 32) == 'q' || (value | 32) == 'w')) exit(0);
    int k = key_of(value, &shift, ctrl, alt, writes);
    if (k >= 0) { desk_key(k, shift); return; }
    if (value >= 0xffaa && value <= 0xffb9) value -= 0xff80;
    if (writes && !ctrl && !alt && value && value < 0xff00) type(value);
    else if (writes && !ctrl && !alt && value >> 24 == 1) type(value);
}

void face_field(bool other) { if (other && xkb.state) xkb.reset(xkb.state); }

// What is copied stays here until another program asks for it.
void face_copy(const char *text, size_t len) {
    char *to = malloc(len + 1);
    if (!to) return;
    free(win.copied);
    win.copied = memcpy(to, text, len);
    win.copied_len = len;
    ASK(OWN, 0, win.window, win.atoms[CLIPBOARD], 0);
}

void face_paste(void) {
    if (win.copied) desk_paste(win.copied, win.copied_len);
    else ASK(CONVERT, 0, win.window, win.atoms[CLIPBOARD], win.atoms[UTF8], win.atoms[CLIPBOARD], 0);
}

static void hand_over(const uint8_t *e) {
    uint32_t to = u32(e + 12), what = u32(e + 20), where = u32(e + 24);
    if (!where) where = what;
    if (what == win.atoms[TARGETS]) request(SET_PROPERTY, 0, (uint32_t[]){to, where, ATOM, 32, 2}, 5, (uint32_t[]){win.atoms[TARGETS], win.atoms[UTF8]}, 8);
    else if (what == win.atoms[UTF8] && win.copied && win.copied_len <= MOST_COPIED) request(SET_PROPERTY, 0, (uint32_t[]){to, where, what, 8, (uint32_t)win.copied_len}, 5, win.copied, win.copied_len);
    else where = 0;
    ASK(SEND, 0, to, 0, SELECTION_NOTIFY, u32(e + 4), to, u32(e + 16), what, where, 0, 0);
}

static void take_over(const uint8_t *e) {
    if (!u32(e + 20)) return;
    const uint8_t *got = answer(ASK(GET_PROPERTY, 1, win.window, u32(e + 20), 0, 0, 1 << 22));
    if (got && got[1] == 8 && u32(got + 8) == win.atoms[UTF8]) desk_paste((const char *)got + 32, u32(got + 16));
}

// The rest of the desk

void face_title(const char *title) {
    set(NAME, STRING, 8, title, strlen(title));
    set(win.atoms[TITLE_NAME], win.atoms[UTF8], 8, title, strlen(title));
}

void face_open(const char *url) {
    if (fork()) return;
    setsid();
    execlp("xdg-open", "xdg-open", url, NULL);
    _exit(1);
}

// What needs a toolkit. The build takes no app that orders it, see bare.sh.
void face_fetch(uint32_t id, uint32_t ms, const char *url, char *head, const uint8_t *body, size_t len) { (void)id; (void)ms; (void)url; (void)head; (void)body; (void)len; }
void face_hang_up(uint32_t id) { (void)id; }
void face_decode(uint32_t id, uint32_t w, uint32_t h, uint8_t *file, size_t len) { (void)id; (void)w; (void)h; (void)len; free(file); }
void face_measure(Bytes *out, float size, uint32_t look, const char *text, size_t len) { (void)out; (void)size; (void)look; (void)text; (void)len; }
void face_draw_word(Bytes *out, float size, uint32_t look, const char *text, size_t len, int32_t left, int32_t right) { (void)out; (void)size; (void)look; (void)text; (void)len; (void)left; (void)right; }

static void button(const uint8_t *e, float x, float y) {
    bool down = (*e & 127) == BUTTON_PRESS;
    uint32_t held = u16(e + 28);
    if (e[1] == 1) { desk_pointer(down ? EVENT_DOWN : EVENT_UP, 0, x, y, true); return; }
    if (!down || e[1] < 4 || e[1] > 7) return;
    float way = e[1] & 1 ? NOTCH : -NOTCH;
    if (held & 4) desk_zoom(x, y, way);
    else if (e[1] > 5 || held & 1) desk_wheel(true, 0, x, y, way, 0);
    else desk_wheel(false, 0, x, y, way, GLIDE);
}

static void heard(const uint8_t *e) {
    float x = (float)(int16_t)u16(e + 24) / win.scale, y = (float)(int16_t)u16(e + 26) / win.scale;
    switch (*e & 127) {
    case 0: case 1: if (u16(e + 2) == win.fence) win.busy = false; break;
    case KEY_PRESS: key(e[1], u16(e + 28)); break;
    case BUTTON_PRESS: case BUTTON_RELEASE: button(e, x, y); break;
    case MOTION: {
        // Only the last one of several.
        const uint8_t *after = win.in.at + win.read;
        if (win.in.len - win.read >= 32 && (*after & 127) == MOTION) break;
        if (u16(e + 28) & 1 << 8) desk_pointer(EVENT_MOVE, 0, x, y, true); else desk_hover(x, y);
        break;
    }
    case LEAVE: desk_hover(-1, -1); break;
    case EXPOSE: win.lit = true; show(u16(e + 8), u16(e + 10), u16(e + 12), u16(e + 14)); break;
    case CONFIGURE: if (u16(e + 20) != win.width || u16(e + 22) != win.height) { size(u16(e + 20), u16(e + 22)); frame(); } break;
    case SELECTION_CLEAR: free(win.copied); win.copied = NULL; break;
    case SELECTION_REQUEST: hand_over(e); break;
    case SELECTION_NOTIFY: take_over(e); break;
    case MESSAGE: if (u32(e + 12) == win.atoms[CLOSE]) exit(0); break;
    case MAPPING: free(win.keys); win.keys = NULL; break;
    }
}

static const char *desk_language(void) {
    for (const char *const *name = (const char *[]){"LC_ALL", "LC_MESSAGES", "LANG", NULL}; *name; name++) if (getenv(*name) && *getenv(*name)) return getenv(*name);
    return "C";
}

static void open_window(void) {
    uint16_t names[ATOMS];
    for (int i = 0; i < ATOMS; i++) names[i] = request(INTERN, 0, (uint32_t[]){(uint32_t)strlen(NAMES[i])}, 1, NAMES[i], strlen(NAMES[i]));
    uint16_t wishes = ASK(GET_PROPERTY, 0, win.root, RESOURCES, STRING, 0, 1 << 16);
    for (int i = 0; i < ATOMS; i++) { const uint8_t *got = answer(names[i]); win.atoms[i] = got ? u32(got + 8) : 0; }
    // How many dots an inch has: 96 are usual, and the double a dense screen.
    const uint8_t *got = answer(wishes);
    const char *dots = got ? memmem(got + 32, u32(got + 16), "Xft.dpi:", 8) : NULL;
    double dpi = dots ? strtod(dots + 8, NULL) : 96;
    if (!(dpi > 48 && dpi < 1000)) dpi = 96;
    win.scale = dpi < 144 ? 1 : (float)round(dpi / 96);
    win.text = (float)(dpi / 96) / win.scale;
    int w = (int)(960 * win.scale), h = (int)(720 * win.scale);
    size(w < win.width ? w : win.width, h < win.height ? h : win.height);
    win.window = fresh();
    // What was drawn stays at its place while the size changes. Keys, buttons, moves, leaving, what came to light and the size are heard.
    ASK(CREATE_WINDOW, 0, win.window, win.root, 0, PAIR(win.width, win.height), PAIR(0, 1), 0, 1 << 4 | 1 << 11, 1, 1 | 4 | 8 | 1 << 5 | 1 << 6 | 1 << 15 | 1 << 17);
    ASK(CREATE_GC, 0, win.gc = fresh(), win.window, 0);
    set(win.atoms[PROTOCOLS], ATOM, 32, &win.atoms[CLOSE], 1);
    uint32_t least = (uint32_t)(320 * win.scale), pid = (uint32_t)getpid();
    set(SIZE_HINTS, WM_SIZE_HINTS, 32, (uint32_t[18]){1 << 4, [5] = least, least}, 18);
    set(CLASS, STRING, 8, APP_ID "\0" APP_ID, sizeof APP_ID * 2);
    set(win.atoms[PID], CARDINAL, 32, &pid, 1);
    face_title(TITLE);
    ASK(MAP_WINDOW, 0, win.window);
    flush();
}

int main(int count, char **words) {
    connect_screen();
    win.soon = eventfd(0, EFD_CLOEXEC);
    open_window();
    if (!desk_open((float)win.width / win.scale, (float)win.height / win.scale, win.scale, count > 1 ? words[1] : "")) fail("the app did not open");
    desk_around(-1, AROUND_MOUSE, win.text, desk_language());
    frame();
    for (;;) {
        for (size_t at = 0; at < win.kept.len; at += 32) { uint8_t e[32]; memcpy(e, win.kept.at + at, 32); heard(e); }
        win.kept.len = 0;
        for (const uint8_t *at; (at = next()); ) heard(at);
        double now = face_now(), due = win.asked && !win.busy ? win.framed + FRAME : INFINITY;
        if (now >= win.wake) { win.wake = INFINITY; desk_wake(); continue; }
        if (now >= due) { frame(); continue; }
        flush();
        if (win.kept.len) continue;
        double rests = win.plain || due < INFINITY ? INFINITY : win.framed + REST, until = fmin(fmin(due, win.wake), rests) - now;
        if (now >= rests) { rest(); continue; }
        struct pollfd on[] = {{win.line, POLLIN, 0}, {win.soon, POLLIN, 0}};
        if (poll(on, 2, until < 1e9 ? (int)ceil(until) : -1) < 0) continue;
        if (on[0].revents) fill();
        uint64_t times;
        if (on[1].revents && read(win.soon, &times, 8) == 8) desk_stored();
    }
}
