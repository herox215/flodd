// OpenGL ES 3.0 renderer. Every call needs a current context, always the same one.
#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef struct FloddGl FloddGl;

FloddGl *flodd_gl_open(void);
// Into the bound framebuffer. Only within `part`, the damage of fl_frame, when it still holds the frame before; NULL draws all.
bool flodd_gl_draw(FloddGl *gl, uint64_t app, int32_t width, int32_t height, const int32_t part[4]);
// Spaces that move are drawn in this share of their size from now on, see share.h. Whether the last picture has one that is not in full.
bool flodd_gl_share(FloddGl *gl, float share);
// See flodd_gpu_load and flodd_gpu_loads.
bool flodd_gl_load(FloddGl *gl, uint32_t order, const uint32_t *pixels, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner);
bool flodd_gl_loads(FloddGl *gl, uint64_t app);
// A frame inside `box`, which is left, top, right and bottom.
void flodd_gl_ring(const int32_t box[4], int32_t line, int32_t height);
void flodd_gl_close(FloddGl *gl);
