// OpenGL ES 3.0 renderer. Every call needs a current context, always the same one.
#pragma once
#include <stdbool.h>
#include <stdint.h>

typedef struct FloddGl FloddGl;

FloddGl *flodd_gl_open(void);
bool flodd_gl_draw(FloddGl *gl, uint64_t app, int32_t width, int32_t height); // into the bound framebuffer
// See flodd_gpu_load and flodd_gpu_loads.
bool flodd_gl_load(FloddGl *gl, uint32_t order, const uint32_t *pixels, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner);
bool flodd_gl_loads(FloddGl *gl, uint64_t app);
void flodd_gl_close(FloddGl *gl);
