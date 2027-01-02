// Compares a space or an effect of the OpenGL renderer with that of the software renderer, which draws it as sharp once nothing moves: some
// pixels at an edge may fall on the other side, and no more. PAUSE says how far from the middle the button is that stops the example.
// Of a space it also compares what is left once everything in it was caught, which is nothing but a swarm.
#define main tasks
#include "compare.c"
#undef main

#ifndef PAUSE
#define PAUSE -50
#endif
#ifndef PAUSE_ROW
#define PAUSE_ROW 45 // and how far above the lower edge
#endif
#ifndef ROW
#define ROW 102 // so far above the lower edge is the button that SAMPLES names in the same way
#endif

#if defined(SPACE) && defined(SAMPLES)
enum { FEW = 500 }; // a shader makes whole lines of the edges of solids
#else
enum { FEW = 1000 }; // one pixel in so many
#endif

#ifdef DEPTHS
// Every space here calls `g.skip_hidden`, see packages/flodd/extras/space/space_gpu.blood. The linker puts this before fl_load.
uint32_t __real_fl_load(uint64_t app, uint32_t texture, uint32_t *to, size_t len);
uint32_t __wrap_fl_load(uint64_t app, uint32_t texture, uint32_t *to, size_t len);
uint32_t __wrap_fl_load(uint64_t app, uint32_t texture, uint32_t *to, size_t len) {
    const uint32_t done = __real_fl_load(app, texture, to, len);
    if (len > 16 && to[0] == 1) to[2] |= 1;
    return done;
}
#endif

#ifndef COARSE
#define COARSE false // whether the app has Camera.coarse_if_slow
#endif

static bool still(File fonts, float scale, float high, bool catch, bool fine, float share, const char *picture) {
    Run r = {.app = fl_open(W, high, scale, fonts.data, fonts.len), .twin = fl_open(W, high, scale, fonts.data, fonts.len), .gl = flodd_gl_open()};
    need(r.app && r.twin && r.gl, "open");
#ifdef SAMPLES
    for (int i = 0; i < 2; i++) add(i ? r.app : r.twin, "valley.jpg", load("assets/valley.jpg"));
#endif
#ifdef SURFACES
    for (int i = 0; i < 2; i++) { add(i ? r.app : r.twin, "meadow.jpg", load("assets/meadow.jpg")); add(i ? r.app : r.twin, "fox.png", load("assets/fox.png")); }
#endif
    const uint64_t size = fl_size(r.app);
    r.w = (int32_t)(size >> 32);
    r.h = (int32_t)size;
    const size_t count = (size_t)r.w * r.h;
    r.soft = calloc(count, 4);
    r.hard = calloc(count, 4);
    GLuint target, frame, deep[2];
    glGenRenderbuffers(1, &target);
    glBindRenderbuffer(GL_RENDERBUFFER, target);
    glRenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, r.w, r.h);
    glGenFramebuffers(1, &frame);
    glBindFramebuffer(GL_FRAMEBUFFER, frame);
    glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, target);
    r.plain = frame;
    if (fine) { // a space goes right into such a window
        glGenRenderbuffers(2, deep);
        glGenFramebuffers(1, &r.fine);
        glBindFramebuffer(GL_FRAMEBUFFER, r.fine);
        for (int i = 0; i < 2; i++) {
            glBindRenderbuffer(GL_RENDERBUFFER, deep[i]);
            glRenderbufferStorageMultisample(GL_RENDERBUFFER, 4, i ? GL_DEPTH_COMPONENT24 : GL_RGBA8, r.w, r.h);
            glFramebufferRenderbuffer(GL_FRAMEBUFFER, i ? GL_DEPTH_ATTACHMENT : GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, deep[i]);
        }
    }
    int32_t damage[4];
    // Those that are out of sight now have come back a few seconds later. In a window wider than high all of them do.
    for (int round = 0; catch && round < 60; round++, r.now += 5000) {
        for (float y = 5; y < high; y += 15) for (float x = 5; x < W; x += 15) {
            if (y > high - 75 && x > 70 && x < 320) continue; // the buttons
            event(&r, EVENT_DOWN, 0, x, y, 0);
            event(&r, EVENT_UP, 0, x, y, 0);
        }
        fl_frame(r.app, r.now, NULL, 0, damage, 4);
        fl_frame(r.twin, r.now, NULL, 0, damage, 4);
    }
    for (int i = 0; i < 200; i++, r.now += 16) {
        if (i == 30) { event(&r, EVENT_DOWN, 0, W / 2 + PAUSE, high - PAUSE_ROW, 0); event(&r, EVENT_UP, 0, W / 2 + PAUSE, high - PAUSE_ROW, 0); }
#ifdef SAMPLES // the button that shows an effect over a photo or a space
        if (i == 60) { event(&r, EVENT_DOWN, 0, W / 2 + SAMPLES, high - ROW, 0); event(&r, EVENT_UP, 0, W / 2 + SAMPLES, high - ROW, 0); }
#endif
#if defined(SURFACES) || defined(SAMPLES)
        need(pictures(r.app, NULL) == pictures(r.twin, r.gl), "the same pictures for both");
#endif
        const uint32_t bits = fl_frame(r.app, r.now, r.soft, count, damage, 4);
        need(fl_frame(r.twin, r.now, NULL, 0, damage, 4) == bits, "the same answer from both");
        if (!(bits & 1)) continue;
        flodd_gl_share(r.gl, share);
        r.off = 0;
        r.worst = 0;
        compare(&r, damage);
    }
    if (picture) save(&r, picture);
    bool ok = r.off < count / (fine ? FEW / 6 : FEW); // in a window the samples lie the other way round, which counts at each edge
    const bool coarse = share < 1 && flodd_gl_share(r.gl, 1);
    if (share < 1) need(coarse == COARSE, "only a space that allows it is drawn coarser");
    if (coarse) ok = r.off > count / FEW;
    if (fine || coarse) {
        const size_t off = r.off;
        r.off = 0;
        compare(&r, (int32_t[]){0, 0, r.w, r.h}); // the page changed and the space did not, so it has a texture from here on
        ok &= r.off < count / FEW;
        printf("%zu pixels at first, then ", off);
        need(!flodd_gl_share(r.gl, 1), "it is there in full");
    }
    printf("%sscale %.2f: %d x %d, %d frames, in the last %zu pixels off by more than %d, at most %d\n", fine ? "right into the window, " : "", scale, r.w, r.h, r.frames, r.off, SLACK, r.worst);
    glDeleteFramebuffers(1, &frame);
    if (fine) { glDeleteFramebuffers(1, &r.fine); glDeleteRenderbuffers(2, deep); }
    glDeleteRenderbuffers(1, &target);
    flodd_gl_close(r.gl);
    fl_close(r.app);
    fl_close(r.twin);
    free(r.soft);
    free(r.hard);
    need(glGetError() == GL_NO_ERROR, "OpenGL");
    return r.frames > 30 && r.frames < 150 && ok;
}

int main(int argc, char **argv) {
    if (argc < 2) return 2;
    File fonts = load(argv[1]);
    open_context();
    bool ok = still(fonts, 1, H, false, false, 1, NULL);
#ifdef SAMPLES
    const float fine = 1.2f; // where the software renderer still has a pixel for each one of the screen
#else
    const float fine = 2.77f;
#endif
    ok &= still(fonts, fine, H, false, false, 1, argc > 2 ? argv[2] : NULL);
#if defined(SPACE) && !defined(BEHIND) // glass copies the window, which works with samples only in one of the system's
    ok &= still(fonts, 2.77f, H, false, true, 1, argc > 4 ? argv[4] : NULL);
#endif
#if defined(SPACE) && !defined(SAMPLES)
    ok &= still(fonts, 2.77f, H, false, false, 0.5f, NULL); // as on a slow chip, and in full once it rests
#endif
#if defined(SPACE) && !defined(SHADE) && !defined(SAMPLES)
    ok &= still(fonts, 1, W - 10, true, false, 1, argc > 3 ? argv[3] : NULL);
#endif
    puts(ok ? "ok" : "FAILED");
    return !ok;
}
