// Compares a space or an effect of the OpenGL renderer with that of the software renderer, which draws it as sharp once nothing moves: some
// pixels at an edge may fall on the other side, and no more. PAUSE says how far from the middle the button is that stops the example.
#define main tasks
#include "compare.c"
#undef main

#ifndef PAUSE
#define PAUSE -50
#endif

enum { FEW = 1000 }; // one pixel in so many

static bool still(File fonts, float scale, float high, const char *picture) {
    Run r = {.app = fl_open(W, high, scale, fonts.data, fonts.len), .twin = fl_open(W, high, scale, fonts.data, fonts.len), .gl = flodd_gl_open()};
    need(r.app && r.twin && r.gl, "open");
    const uint64_t size = fl_size(r.app);
    r.w = (int32_t)(size >> 32);
    r.h = (int32_t)size;
    const size_t count = (size_t)r.w * r.h;
    r.soft = calloc(count, 4);
    r.hard = calloc(count, 4);
    GLuint target, frame;
    glGenRenderbuffers(1, &target);
    glBindRenderbuffer(GL_RENDERBUFFER, target);
    glRenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, r.w, r.h);
    glGenFramebuffers(1, &frame);
    glBindFramebuffer(GL_FRAMEBUFFER, frame);
    glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, target);
    int32_t damage[4];
    for (int i = 0; i < 200; i++, r.now += 16) {
        if (i == 30) { event(&r, DOWN, 0, W / 2 + PAUSE, high - 45, 0); event(&r, UP, 0, W / 2 + PAUSE, high - 45, 0); }
        const uint32_t bits = fl_frame(r.app, r.now, r.soft, count, damage, 4);
        need(fl_frame(r.twin, r.now, NULL, 0, damage, 4) == bits, "the same answer from both");
        if (!(bits & 1)) continue;
        r.off = 0;
        r.worst = 0;
        compare(&r, damage);
    }
    if (picture) save(&r, picture);
    printf("scale %.2f: %d x %d, %d frames, in the last %zu pixels off by more than 1, at most %d\n", scale, r.w, r.h, r.frames, r.off, r.worst);
    glDeleteFramebuffers(1, &frame);
    glDeleteRenderbuffers(1, &target);
    flodd_gl_close(r.gl);
    fl_close(r.app);
    fl_close(r.twin);
    free(r.soft);
    free(r.hard);
    need(glGetError() == GL_NO_ERROR, "OpenGL");
    return r.frames > 30 && r.frames < 150 && r.off < count / FEW;
}

int main(int argc, char **argv) {
    if (argc < 2) return 2;
    File fonts = load(argv[1]);
    open_context();
    bool ok = still(fonts, 1, H, NULL);
    ok &= still(fonts, 2.77f, H, argc > 2 ? argv[2] : NULL);
    puts(ok ? "ok" : "FAILED");
    return !ok;
}
