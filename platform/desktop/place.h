// Where a screen reader goes on when the screen changes under it: into what opened, back to where it came from, to the title of a new page, or
// to the neighbour of what is gone. Nobody can see it happen for them. The readers of Linux, macOS and iOS include it.
#pragma once
#include "desk.h"
#include <string.h>

typedef struct {
    uint64_t to;        // the id of the entry to go to, 0 to stay
    bool screen;        // another page, menu or dialog came or went
    const Sense *title; // the name of what came, when the reader does not get to it by itself, or NULL
} Place;

typedef struct { const Sense *list; uint32_t n; const char *text; } Seen; // a list with its texts

static uint64_t id_of(const Sense *s) { return (uint64_t)s->id[1] << 32 | s->id[0]; }

static const Sense *seen_as(Seen v, uint64_t id) {
    for (uint32_t i = 0; id && i < v.n; i++) if (id_of(&v.list[i]) == id) return &v.list[i];
    return NULL;
}

// Stands for a name without its digits, so that `Inbox (3)` and `Inbox (2)` are one page.
static uint64_t words_of(Seen v, const Sense *s) {
    uint64_t sum = 0xcbf29ce484222325u;
    for (uint32_t i = 0; i < s->label_len; i++) {
        const uint8_t c = (uint8_t)v.text[s->label + i];
        if (c < '0' || c > '9') sum = (sum ^ c) * 0x100000001b3u;
    }
    return sum;
}

// Has nothing to say itself.
static bool silent(const Sense *s) { return s->role == ROLE_HIDDEN || (!s->label_len && s->role >= ROLE_IMAGE && s->role != ROLE_LINK); }
static bool can_stop(const Sense *s) { return s && !(s->flags & (FLAG_AWAY | FLAG_ASIDE)) && !silent(s); }

// Whether what one writes there stays secret. The value of a field is what it is for.
__attribute__((unused)) static bool is_secret(const Sense *s) { return s->role == ROLE_FIELD && (s->value == PURPOSE_PASSWORD || s->value == PURPOSE_NEW_PASSWORD); }

// The place of the row that a handle moves, from 1. Its value is 1 for the first row.
static uint32_t place_of(const Sense *handle) { return (uint32_t)((1 - handle->value) * (float)(handle->row - 1) + 0.5f) + 1; }

static const Sense *title_of(Seen v) {
    for (uint32_t i = 0; i < v.n; i++) if (v.list[i].role == ROLE_HEADING && v.list[i].label_len) return &v.list[i];
    return NULL;
}

static bool has_title(Seen v, uint64_t words) {
    for (uint32_t i = 0; i < v.n; i++) if (v.list[i].role == ROLE_HEADING && words_of(v, &v.list[i]) == words) return true;
    return false;
}

// Another page has another first heading. One that scrolled out of a long list is no other page.
static bool other_page(Seen old, Seen now) {
    const Sense *was = title_of(old), *is = title_of(now);
    if (!was || !is || has_title(now, words_of(old, was)) || has_title(old, words_of(now, is))) return false;
    for (uint32_t up = was->parent; up < old.n; up = old.list[up].parent) {
        const Sense *s = old.list[up].role == ROLE_LIST ? seen_as(now, id_of(&old.list[up])) : NULL;
        if (s && s->value != old.list[up].value) return false;
    }
    return true;
}

// The number of the list, table or group that an entry is in. A row is only a part of one.
static uint32_t box_of(Seen v, uint32_t i) {
    uint32_t up = v.list[i].parent;
    while (up < v.n && (v.list[up].role == ROLE_ROW || v.list[up].role == ROLE_CELL || v.list[up].role == ROLE_HEAD)) up = v.list[up].parent;
    return up;
}

// What came after `id` in its list and is still there, or else before it, or else what is near the list.
static uint64_t next_to(Seen old, uint64_t id, Seen now) {
    const Sense *s = seen_as(old, id);
    if (!s) return 0;
    const uint32_t from = (uint32_t)(s - old.list);
    for (uint32_t at = from, box; at < old.n; at = box) {
        box = box_of(old, at);
        for (uint32_t k = 1; k < old.n; k++) {
            const uint32_t i = at + k < old.n ? at + k : old.n - 1 - k; // onwards to the end, then back from `at`
            const Sense *is = box_of(old, i) == box && can_stop(&old.list[i]) ? seen_as(now, id_of(&old.list[i])) : NULL;
            if (can_stop(is) && words_of(now, is) == words_of(old, &old.list[i])) return id_of(is);
        }
    }
    for (uint32_t i = from; i--;) if (can_stop(seen_as(now, id_of(&old.list[i])))) return id_of(&old.list[i]);
    return 0;
}

// Where to begin on what just opened: the field that is typed into, the choice of a menu that is on, or the title. Without one, such as in a calendar,
// what is chosen.
static uint64_t start_of(Seen v, bool menu, const Sense **title) {
    const Sense *first = NULL, *control = NULL, *on = NULL, *name = NULL;
    for (uint32_t i = 0; i < v.n; i++) {
        const Sense *s = &v.list[i];
        if (!can_stop(s) || s->role == ROLE_DIALOG || s->role == ROLE_MENU) continue;
        if (s->role == ROLE_FIELD && s->flags & FLAG_FOCUSED) { *title = title_of(v); return id_of(s); }
        if (!first) first = s;
        if (!control && s->flags & FLAG_TAPS) control = s;
        if (!on && s->role == ROLE_CHOICE && s->flags & FLAG_ON) on = s;
        if (!name && s->role == ROLE_HEADING) name = s;
    }
    const Sense *to = menu ? (on ? on : control) : name ? name : first && first->role != ROLE_TEXT ? on : NULL;
    return to ? id_of(to) : first ? id_of(first) : 0;
}

static void keep(Bytes *list, Bytes *names, Seen now) {
    uint32_t len = 0;
    for (uint32_t i = 0; i < now.n; i++) if (now.list[i].label + now.list[i].label_len > len) len = now.list[i].label + now.list[i].label_len;
    list->len = names->len = 0;
    add_bytes(list, now.list, now.n * sizeof(Sense));
    add_bytes(names, now.text, len);
}

// Tells once for each new list where the reader goes from `here`, the id of what it is on, or 0 when nobody knows.
static Place next_place(uint64_t here, const Sense *list, uint32_t count, const char *text) {
    static Bytes last, last_names, page, page_names; // the list before, and the one before a menu or dialog lay on it
    static struct { uint64_t id, words; } trail[16]; // what the reader was on when it went away, the latest at the end
    static uint32_t far;
    static uint64_t layer, layer_words;
    const Seen now = {list, count, text}, old = {(const Sense *)(const void *)last.at, (uint32_t)(last.len / sizeof(Sense)), (const char *)last_names.at},
        under = {(const Sense *)(const void *)page.at, (uint32_t)(page.len / sizeof(Sense)), (const char *)page_names.at};
    const bool menu = count && list->role == ROLE_MENU, over = menu || (count && list->role == ROLE_DIALOG);
    Place p = {0};
    if (old.n && count) {
        const Sense *was = seen_as(old, here);
        const bool gone = here && !seen_as(now, here), opened = over && !(layer == id_of(list) && layer_words == words_of(now, list));
        const bool other = !over && other_page(under, now), lost = gone || !here;
        if (gone && was) {
            if (far == sizeof trail / sizeof *trail) memmove(trail, trail + 1, --far * sizeof *trail);
            trail[far].id = here;
            trail[far++].words = words_of(old, was);
        }
        p.screen = opened || other || (layer && !over);
        if (gone && !opened) for (uint32_t k = far; !p.to && k--;) {
            // On another page the same id can be something else.
            const Sense *back = seen_as(now, trail[k].id);
            if (can_stop(back) && (!other || words_of(now, back) == trail[k].words)) p.to = trail[k].id;
            else if (!other) p.to = next_to(seen_as(old, trail[k].id) ? old : under, trail[k].id, now);
            if (p.to) far = k;
        }
        if (!p.to && (opened || gone || (other && lost))) p.to = start_of(now, menu, &p.title);
        if (!p.to && other) p.title = title_of(now);
    }
    keep(&last, &last_names, now);
    if (!over) keep(&page, &page_names, now);
    layer = over ? id_of(list) : 0;
    layer_words = over ? words_of(now, list) : 0;
    return p;
}
