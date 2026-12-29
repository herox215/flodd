// Fills textures on a thread of its own, because a large photo takes longer than a frame.
#pragma once
#include <GLES3/gl3.h>
#include <stdbool.h>
#include <stdint.h>

typedef struct FloddLoader FloddLoader;

// Shares its textures with the current context. NULL when the driver can't.
FloddLoader *flodd_loader_open(void);
// Puts w * h RGBA pixels into a new texture. They stay the caller's until `release(owner)`, which comes
// from one of the calls below. False: no memory, nothing happened.
bool flodd_loader_start(FloddLoader *l, uint32_t id, const uint32_t *pixels, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner);
// The next texture that the GPU has, which is the caller's from now on, and its `id`. 0: none now.
GLuint flodd_loader_next(FloddLoader *l, uint32_t *id);
// Whether textures are still on their way.
bool flodd_loader_waits(const FloddLoader *l);
// Call it with the context current that was current at the start.
void flodd_loader_close(FloddLoader *l);

// The work itself, for the bound texture of the current context.
void flodd_fill_texture(const uint32_t *pixels, uint32_t w, uint32_t h);
