#include "batch.h"
#include <stdlib.h>

// Exported by the app, see examples/tasks/embed.blood.
uint32_t fl_boxes(uint64_t app, uint32_t *boxes, size_t boxes_len, uint8_t *atlas, size_t atlas_len,
                  uint32_t side, uint32_t fresh, uint32_t *info, size_t info_len);

uint32_t fl_steps(uint64_t app, uint32_t *steps, size_t steps_len);
uint32_t fl_load(uint64_t app, uint32_t texture, uint32_t *pixels, size_t pixels_len);

static bool new_atlas(FloddBatch *b, uint32_t side) {
    uint8_t *atlas = calloc(side, side);
    if (!atlas) return false;
    free(b->atlas);
    b->atlas = atlas;
    b->side = side;
    return true;
}

static bool new_boxes(FloddBatch *b, size_t count) {
    uint32_t *boxes = malloc(count * FLODD_BOX);
    if (!boxes) return false;
    free(b->boxes);
    b->boxes = boxes;
    b->words = count * (FLODD_BOX / 4);
    return true;
}

bool flodd_batch_open(FloddBatch *b, uint32_t max_side) {
    *b = (FloddBatch){.max_side = max_side < 8192 ? max_side : 8192, .fresh = true};
    if (new_boxes(b, 1024) && new_atlas(b, 1024)) return true;
    flodd_batch_close(b);
    return false;
}

void flodd_batch_close(FloddBatch *b) {
    free(b->boxes);
    free(b->atlas);
    free(b->steps);
    *b = (FloddBatch){0};
}

static bool fetch_steps(FloddBatch *b, uint64_t app) {
    for (;;) {
        uint32_t words = fl_steps(app, (uint32_t *)b->steps, (size_t)b->step_room * 4);
        b->step_count = words / 4;
        if (b->step_count <= b->step_room) return true;
        FloddStep *steps = realloc(b->steps, sizeof *steps * b->step_count * 2);
        if (!steps) return false;
        b->steps = steps;
        b->step_room = b->step_count * 2;
    }
}

uint32_t *flodd_batch_pixels(uint64_t app, const FloddStep *step) {
    // Without a height it is a number of words, whose highest bit tells an effect.
    size_t count = step->b ? (size_t)step->a * step->b : step->a & 0x7fffffff;
    uint32_t *pixels = malloc(count * 4);
    if (pixels && fl_load(app, step->texture, pixels, count)) return pixels;
    free(pixels);
    return NULL;
}

bool flodd_batch_words(uint64_t app, const FloddStep *step, uint32_t *to, size_t count) {
    return to && fl_load(app, step->texture, to, count);
}

bool flodd_batch_page(const FloddBatch *b, uint32_t first, int32_t width, int32_t height, float color[3]) {
    const uint32_t *box = b->boxes + (size_t)first * (FLODD_BOX / 4), ink = first < b->count ? box[4] : 0;
    for (int i = 0; i < 3; i++) color[i] = (float)(ink >> i * 8 & 255) / 255;
    return first < b->count && !box[0] && box[1] == ((uint32_t)width | (uint32_t)height << 16) && ink >> 24 == 255 && !box[6] && !box[7];
}

bool flodd_batch_fetch(FloddBatch *b, uint64_t app) {
    for (;;) {
        uint32_t info[3] = {b->can};
        uint32_t need = fl_boxes(app, b->boxes, b->words, b->atlas, (size_t)b->side * b->side, b->side, b->fresh, info, 3);
        if (need == 0) {
            b->fresh = false;
            b->count = info[0];
            b->from = info[1];
            b->to = info[2];
            return fetch_steps(b, app);
        }
        if (need == 1) {
            b->fresh = false;
            if ((size_t)info[0] * (FLODD_BOX / 4) <= b->words || !new_boxes(b, (size_t)info[0] * 3 / 2)) return false;
        } else if (b->side * 2 > b->max_side || !new_atlas(b, b->side * 2)) {
            return false;
        }
    }
}
