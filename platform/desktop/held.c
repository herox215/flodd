// What is held on the keyboard and on gamepads, for packages/flodd/core/input/held.blood. The window says what goes down and up.
#include "desk.h"
#include <math.h>
#include <stdio.h>
#include <string.h>

enum { KEYS_AT_ONCE = 24, KEY_NAME = 10, SAYS = 2048 };

static struct {
    uint32_t id; // of the order, 0 without one
    char keys[KEYS_AT_ONCE][KEY_NAME];
    int count;
    char pads[SAYS / 2], said[SAYS];
} held;

// Writes all that is held and answers whether that is news.
static bool changed(void) {
    char now[SAYS], *at = now, *end = now + sizeof now;
    for (int i = 0; i < held.count; i++) at += snprintf(at, (size_t)(end - at), "%s%s", i ? " " : "", held.keys[i]);
    snprintf(at, (size_t)(end - at), "%s%s", *held.pads ? "\n" : "", held.pads);
    if (!strcmp(now, held.said)) return false;
    memcpy(held.said, now, sizeof now);
    return true;
}

static void tell(void) {
    if (changed() && held.id) desk_answer(held.id, RESULT_PIECE, NULL, 0, held.said, strlen(held.said));
}

bool desk_hold(const char *key, bool down) {
    if (!held.id || !key) return false;
    // A field with the cursor keeps its keys, but one that was held before must not stay so.
    if (down && desk_field()->id) return false;
    int i = 0;
    while (i < held.count && strcmp(held.keys[i], key)) i++;
    if (!down && i < held.count) {
        memmove(held.keys[i], held.keys[i + 1], (size_t)(held.count - i - 1) * KEY_NAME);
        held.count--;
        tell();
    } else if (down && i == held.count && i < KEYS_AT_ONCE) {
        snprintf(held.keys[held.count++], KEY_NAME, "%s", key);
        tell();
    }
    bool window = !strcmp(key, "Tab") || !strcmp(key, "Enter") || !strcmp(key, "Escape") || (key[0] == 'F' && key[1]);
    return !window;
}

void desk_drop(void) {
    held.count = 0;
    tell();
}

void desk_pads(const char *lines) {
    snprintf(held.pads, sizeof held.pads, "%s", lines);
    tell();
}

void desk_controls(uint32_t id) {
    held.id = id;
    changed();
    fl_answer(desk_app, id, RESULT_PIECE, NULL, 0, (const uint8_t *)held.said, strlen(held.said));
    face_controls(true);
}

bool forget_controls(uint32_t id) {
    if (!id || id != held.id) return false;
    face_controls(false);
    memset(&held, 0, sizeof held);
    return true;
}

void add_stick(char **at, const char *end, float x, float y) {
    bool rests = hypotf(x, y) < 0.15f;
    *at += snprintf(*at, (size_t)(end - *at), " %ld %ld", rests ? 0 : lroundf(x * 100), rests ? 0 : lroundf(y * 100));
}
