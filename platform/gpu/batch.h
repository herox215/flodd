// The buffers that the core writes a frame into, shared by the OpenGL and the Metal renderer.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// Bytes per box. packages/flodd/core/paint/gpu.blood describes the fields.
enum { FLODD_BOX = 32 };

// What to do with textures, in order: free one, fill one with FloddBatch pixels, or use one from
// the box `a` on, nothing for one that is done already, or draw the next `b` as layers of looks, copy what is behind the look that follows, or cut what comes next to a part of the window. packages/flodd/core/paint/gpu.blood describes the fields.
enum { FLODD_DROP = 0, FLODD_LOAD = 1, FLODD_BIND = 2, FLODD_DONE = 3, FLODD_LOOK = 4, FLODD_BEHIND = 5, FLODD_INTO = 6, FLODD_CUT = 7, FLODD_CLIP = 8 };
// What a renderer says that it can: draw parts of the page into textures, whose first row is the lowest, and move grains.
enum { FLODD_LEAVES = 1, FLODD_GRAINS = 2 };
// The kind of a box with a picture stretched to it.
enum { FLODD_STRETCHED = 3 };
#define FLODD_NO_TEXTURE 0xffffffffu
typedef struct { uint32_t op, texture, a, b; } FloddStep;

typedef struct {
    uint32_t *boxes;
    size_t words;
    uint32_t count;
    uint8_t *atlas; // side * side bytes of glyph coverage
    uint32_t can; // the sum of these
    uint32_t side, max_side;
    uint32_t from, to; // atlas rows to upload; from == 0 means that places may have a new meaning, while the rows after `to` are as before
    bool fresh;        // the core has not seen this atlas yet, and there are no pictures' textures
    FloddStep *steps;
    uint32_t step_count, step_room;
} FloddBatch;

bool flodd_batch_open(FloddBatch *b, uint32_t max_side);
void flodd_batch_close(FloddBatch *b);

// Whether the box `first` is a page over the whole window. As the colour to clear with, red, green and blue, it costs the GPU nothing.
bool flodd_batch_page(const FloddBatch *b, uint32_t first, int32_t width, int32_t height, float color[3]);

// Fetches the last frame of `app`. False: no memory, or its glyphs do not fit the largest atlas.
bool flodd_batch_fetch(FloddBatch *b, uint64_t app);

// The step->a by step->b RGBA pixels of a FLODD_LOAD step, premultiplied, or its step->a words when step->b is 0. Free them. NULL: no memory.
uint32_t *flodd_batch_pixels(uint64_t app, const FloddStep *step);
// Writes all words of a FLODD_LOAD step without a height to `to`, or for a smaller `count` the first ones, after which they are still there.
bool flodd_batch_words(uint64_t app, const FloddStep *step, uint32_t *to, size_t count);
