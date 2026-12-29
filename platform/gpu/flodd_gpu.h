// Draws Flodd on the GPU. One implementation is linked per platform: android.c with gl.c, or metal.m.
//
// Call everything on the thread that calls fl_*. A frame is
//   bits = fl_frame(app, now, NULL, 0, NULL, 0);  if (bits & 1) flodd_gpu_draw(...);
// Draw once after open and after a resize too, because a new surface has no picture.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct FloddGpu FloddGpu;

// `layer` is an ANativeWindow * or a CAMetalLayer *. NULL when the GPU can't be used; the layer is
// then untouched, so the host can fall back to pixels from the CPU.
FloddGpu *flodd_gpu_open(void *layer);

// Draws the last frame of `app` and presents it. The size is the surface's, in physical pixels.
// False: nothing was shown; close and open again, or fall back.
bool flodd_gpu_draw(FloddGpu *gpu, uint64_t app, int32_t width, int32_t height);

// Metal in a development build only: the last frame of `app` as BGRA pixels, which the caller frees. NULL when that fails.
uint8_t *flodd_gpu_pixels(FloddGpu *gpu, uint64_t app, int32_t width, int32_t height);

// Android only: when the next drawn frame shall be on the screen, in nanoseconds of System.nanoTime.
void flodd_gpu_show_at(FloddGpu *gpu, int64_t nanos);

// Android only: the answer to a DECODE order goes to the GPU on another thread, and not through fl_pixels.
// `release` frees the pixels, on the thread that calls this. False: use fl_pixels, they are still the caller's.
bool flodd_gpu_load(FloddGpu *gpu, uint32_t order, const uint32_t *pixels, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner);

// Android only: tells `app` which of these pictures the GPU has. Call it before fl_frame, and again before the
// next one if it answers true, because some are still on their way.
bool flodd_gpu_loads(FloddGpu *gpu, uint64_t app);

// Lets go of the layer. Call it before the layer goes away.
void flodd_gpu_close(FloddGpu *gpu);

#ifdef __cplusplus
}
#endif
