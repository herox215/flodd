// Plays the Android host for core.c: opens the example app, uses it, and changes its code meanwhile.
#include "../../../flodd_core.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

uint32_t fl_boxes(uint64_t app, uint32_t *boxes, size_t boxes_len, uint8_t *atlas, size_t atlas_len, uint32_t side, uint32_t fresh, uint32_t *info, size_t info_len);
uint32_t fl_semantics(uint64_t app, uint32_t *words, size_t count, uint8_t *text, size_t bytes, uint32_t *info, size_t info_len);
uint32_t fl_action(uint64_t app, uint64_t id, uint32_t kind, float value);
uint64_t fl_work(uint64_t app, uint8_t *out, size_t len);
uint32_t fl_answer(uint64_t app, uint32_t id, uint32_t code, const uint8_t *head, size_t head_len, const uint8_t *body, size_t body_len);
uint64_t fl_file(uint64_t app, uint32_t id, uint8_t *out, size_t len);
uint32_t fl_pixels(uint64_t app, uint32_t id, const uint32_t *px, size_t count);
uint32_t fl_loaded(uint64_t app, uint32_t id);

enum { W = 400, H = 800, WHEEL = 5, TAP = 1, FOCUS = 5, LOAD = 3, SAVE = 4, DECODE = 7, WORDS = 8, PIECES = 9, MISSING = 3, SIDE = 1024 };

static uint64_t app;
static double now = 1000;
static uint32_t pixels[W * H], before[W * H], words[4096], boxes[200000];
static uint8_t text[65536], atlas[SIDE * SIDE];
static const char *built;
static int versions;
#define CHECK(ok) do { if (!(ok)) { fprintf(stderr, "reload.c:%d: %s (after version %d)\n", __LINE__, #ok, versions); exit(1); } } while (0)

static int measured, drawn; // words

// Answers the order for words that a frame waits for. A word is as wide as its letters are high, and a black box.
static void answer_words(void) {
    static uint8_t order[65536], reply[1 << 20];
    size_t len = (size_t)fl_work(app, order, sizeof order), at = 24, to = 0;
    CHECK(len > at && len <= sizeof order && (order[0] == WORDS || order[0] == PIECES));
    uint32_t id;
    memcpy(&id, order + 4, 4);
    while (at < len) {
        float size;
        uint32_t text_len, side;
        memcpy(&size, order + at, 4);
        side = (uint32_t)size;
        at += 16;
        memcpy(&text_len, order + at, 4);
        at += 4 + text_len;
        if (order[0] == WORDS) {
            memcpy(reply + to, (float[]){size, size, 0}, 12);
            memcpy(reply + to + 12, (uint32_t[]){0}, 4);
            to += 16;
            measured++;
        } else {
            memcpy(reply + to, (int32_t[]){(int32_t)side, (int32_t)side, 0, -(int32_t)side, 0}, 20);
            memset(reply + to + 20, 255, side * side);
            to += 20 + side * side;
            drawn++;
        }
    }
    CHECK(fl_answer(app, id, 0, reply, 0, reply, to));
}

static uint32_t frame(void) {
    int32_t at[4];
    now += 16;
    uint32_t bits = fl_frame(app, now, pixels, W * H, at, 4);
    for (int i = 0; i < 8 && bits & FL_AGAIN; i++) {
        answer_words();
        bits = fl_frame(app, now, pixels, W * H, at, 4);
    }
    CHECK(!(bits & FL_AGAIN));
    return bits;
}
static void settle(void) {
    for (int i = 0; i < 200 && frame() & FL_ANIMATING; i++) { }
}

// Puts a core into the folder like dev.py does. A change waits for orders that nobody took, so a host takes them first.
static uint32_t order(uint32_t kind);
static void change(const char *name) {
    char command[1024];
    order(0);
    snprintf(command, sizeof command, "cp '%s/%s.so' '%s/new/part' && mv '%s/new/part' '%s/new/core-%06d.so'", built, name, built, built, built, ++versions);
    CHECK(system(command) == 0);
}

// The id of the control with this name, or 0.
static uint64_t find(const char *name) {
    uint32_t info[2] = {0};
    if (fl_semantics(app, words, 4096, text, sizeof text, info, 2) == 2) return 0;
    for (uint32_t i = 0; i < info[0]; i++) {
        const uint32_t *w = words + i * 18;
        if (w[12] == strlen(name) && memcmp(text + w[11], name, w[12]) == 0) return (uint64_t)w[1] << 32 | w[0];
    }
    return 0;
}
static void tap(const char *name) {
    uint64_t id = find(name);
    if (!id) fprintf(stderr, "no %s\n", name);
    CHECK(id);
    fl_action(app, id, TAP, 0);
    settle();
}

// Whether the focused field holds this text with the caret behind it.
static int typed(const char *want) {
    char got[256];
    int32_t at[FL_FIELD] = {0};
    uint64_t len = fl_field(app, (uint8_t *)got, sizeof got, at, FL_FIELD);
    // Positions count UTF-16 units.
    int32_t units = 0;
    for (const char *c = want; *c; c++) units += (*c & 0xc0) != 0x80 ? 1 + ((*c & 0xf8) == 0xf0) : 0;
    return len == strlen(want) && memcmp(got, want, len) == 0 && at[0] == units && at[1] == units;
}

// Takes the next order of a kind, answers its number and passes over others. Saves are done at once.
static uint32_t order(uint32_t kind) {
    static uint8_t bytes[65536];
    while (fl_work(app, bytes, sizeof bytes)) {
        uint32_t id;
        memcpy(&id, bytes + 4, 4);
        if (bytes[0] == kind) return id;
        if (bytes[0] == SAVE) fl_answer(app, id, 0, text, 0, text, 0);
    }
    return 0;
}

static uint8_t *file(const char *path, size_t *len) {
    FILE *f = fopen(path, "rb");
    CHECK(f);
    fseek(f, 0, SEEK_END);
    *len = (size_t)ftell(f);
    rewind(f);
    uint8_t *bytes = malloc(*len);
    CHECK(bytes && fread(bytes, 1, *len, f) == *len);
    fclose(f);
    return bytes;
}

int main(int argc, char **argv) {
    CHECK(argc == 5);
    built = argv[1];
    size_t regular_len, bold_len, drop_len;
    uint8_t *regular = file(argv[2], &regular_len), *bold = file(argv[3], &bold_len), *drop = file(argv[4], &drop_len);
    app = fl_open(W, H, 1, regular, regular_len, bold, bold_len);
    CHECK(app && fl_picture(app, (const uint8_t *)"drop.png", 8, drop, drop_len));
    free(regular);
    free(bold);
    free(drop);
    fl_event(app, FL_SYSTEM_TEXT, 0, 1, 0, 0, now);
    fl_event(app, FL_INSETS_START, 0, 0, 24, 0, now);

    // The app waits for its storage, so the change waits too.
    uint32_t load = order(LOAD);
    CHECK(load);
    settle();
    change("changed");
    CHECK(frame() & FL_ANIMATING && find("Anlegen") && !find("Dazu"));
    fl_answer(app, load, MISSING, text, 0, text, 0);
    order(0);
    settle();
    CHECK(find("Dazu"));
    change("first");
    settle();
    CHECK(find("Anlegen"));

    // The same code again shows the same pixels, and typing goes on.
    fl_action(app, find("Neue Aufgabe"), FOCUS, 0);
    fl_text(app, (const uint8_t *)"Hallo", 5);
    settle();
    CHECK(typed("Hallo"));
    memcpy(before, pixels, sizeof pixels);
    change("first");
    settle();
    CHECK(typed("Hallo") && memcmp(before, pixels, sizeof pixels) == 0);

    // Words that the system draws are ordered again for the new code, and look the same.
    fl_text(app, (const uint8_t *)" 😀 सब", strlen(" 😀 सब"));
    settle();
    CHECK(measured == 2 && drawn == 2 && typed("Hallo 😀 सब"));
    memcpy(before, pixels, sizeof pixels);
    change("first");
    settle();
    CHECK(measured == 4 && drawn == 4 && typed("Hallo 😀 सब") && memcmp(before, pixels, sizeof pixels) == 0);
    for (int i = 0; i < 5; i++) fl_event(app, FL_KEY, 0, 0, 0, 0, now); // Backspace
    settle();
    CHECK(typed("Hallo"));

    // Other code: a new label, and a field of the state that has another type now.
    change("changed");
    settle();
    CHECK(find("Dazu") && !find("Anlegen") && typed("Hallo"));
    fl_text(app, (const uint8_t *)"!", 1);
    settle();
    CHECK(typed("Hallo!"));
    tap("Dazu");
    tap("Hallo!");
    CHECK(find("Titel"));

    // Code that fails at once is not used.
    memcpy(before, pixels, sizeof pixels);
    change("broken");
    settle();
    CHECK(find("Titel") && memcmp(before, pixels, sizeof pixels) == 0);
    change("late");
    settle();
    CHECK(find("Titel"));
    tap("Zurück");
    // Code that fails later leaves the state from before that change.
    tap("Dunkles Design");
    CHECK(!find("Dazu"));
    change("first");
    settle();
    CHECK(find("Titel"));
    tap("Zurück");
    CHECK(find("Anlegen") && find("Erledigt: Hallo!"));

    // A renderer on the GPU gets a whole new atlas. Pixels that the old core ordered are not used.
    uint32_t info[3];
    tap("Bilder");
    fl_event(app, WHEEL, 0, 200, 400, 400, now); // to drop.png
    settle();
    CHECK(fl_boxes(app, boxes, 200000, atlas, sizeof atlas, SIDE, 1, info, 3) == 0);
    uint32_t old = order(DECODE);
    CHECK(old);
    memset(atlas, 0xAA, sizeof atlas);
    change("first");
    settle();
    CHECK(fl_boxes(app, boxes, 200000, atlas, sizeof atlas, SIDE, 0, info, 3) == 0);
    CHECK(info[0] > 0 && info[2] > info[1] && atlas[sizeof atlas - 1] == 0);
    uint32_t new = order(DECODE);
    CHECK(new && new != old && fl_file(app, old, NULL, 0) == 0 && fl_file(app, new, text, 0) == drop_len);
    CHECK(fl_pixels(app, old, NULL, 0) == 0 && fl_loaded(app, old) == 0);

    fl_close(app);
    puts("ok: core.c");
}
