// Draws Flodd on the GPU. One implementation is linked per platform: android.c with gl.c, or metal.m.
//
// Call everything on the thread that calls fl_*. A frame is
//   bits = fl_frame(app, now, NULL, 0, NULL, 0);  if (bits & 1) flodd_gpu_draw(..);
// Draw once after open and after a resize too, because a new surface has no picture.
#pragma once
#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct FloddGpu FloddGpu;

// `layer` is a CAMetalLayer *. NULL when the GPU can't be used, then the host falls back to pixels from the CPU.
FloddGpu *flodd_gpu_open(void *layer);

// Metal only, and nobody has to call it: the first flodd_gpu_open is faster the longer this is ago. Call it before the system opens the window.
void flodd_gpu_warm(void);

// Android has these two instead. The first needs no window and may run on a thread of its own, before anything else.
// The second puts the renderer on an ANativeWindow *, or on none, which keeps all it knows for the next one.
// False: close it. The window is then untouched.
FloddGpu *flodd_gpu_prepare(void);
bool flodd_gpu_window(FloddGpu *gpu, void *window);

// Android only: a frame `width` wide around `box`, which is left, top, right and bottom in pixels, over every frame. No width: none.
void flodd_gpu_ring(FloddGpu *gpu, const int32_t box[4], int32_t width);

// Draws the last frame of `app` and presents it. The size is the surface's, in physical pixels. `part` is the damage of
// fl_frame since the frame drawn before, for Android; NULL draws all, as Metal always does.
// False: nothing was shown; close and open again, or fall back.
bool flodd_gpu_draw(FloddGpu *gpu, uint64_t app, int32_t width, int32_t height, const int32_t *part);

// Metal in a development build only: the last frame of `app` as BGRA pixels, which the caller frees. NULL when that fails.
uint8_t *flodd_gpu_pixels(FloddGpu *gpu, uint64_t app, int32_t width, int32_t height);

// Android only: when the next drawn frame shall be on the screen, in nanoseconds of System.nanoTime.
void flodd_gpu_show_at(FloddGpu *gpu, int64_t nanos);

// Android only: how long one of the last frames took the GPU, in nanoseconds, with the time in which it waited for the display; 0 when the driver does not tell.
int64_t flodd_gpu_busy(FloddGpu *gpu);

// Android only, when built with CALL: the same without that time, from the second or third frame after the first ask on.
int64_t flodd_gpu_work(FloddGpu *gpu);

// Android only, before each picture: whether something `moves` in it. Then a space can be drawn coarser on a chip that is too slow for it.
// True: the last picture has such a space, so draw once more even if nothing changed.
bool flodd_gpu_moves(FloddGpu *gpu, bool moves);

// Android only: the answer to a DECODE order goes to the GPU on another thread, and not through fl_pixels. Not for one
// whose third number says that the core needs the pixels itself.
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
