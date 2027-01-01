// Compares looks of the OpenGL renderer with those of the software renderer, while the colours of a card turn: gradients, shadows and borders,
// and glass and mixed layers.
#define main tasks
#include "compare.c"
#undef main

// Channels may differ by this much, and one pixel in FEW by more: at a hard edge between two colours or two dashes a chip rounds in its own way.
enum { NEAR = 3, FEW = 4000 };

static void count_far(Run *r, size_t *far) {
    for (int32_t y = 0; y < r->h; y++) for (int32_t x = 0; x < r->w; x++) {
        const uint8_t *a = (uint8_t *)(r->soft + (size_t)y * r->w + x), *b = (uint8_t *)(r->hard + (size_t)(r->h - 1 - y) * r->w + x);
        for (int c = 0; c < 3; c++) if (abs(a[c] - b[c]) > NEAR) { ++*far; break; }
    }
}

static bool dressed(File fonts, float scale, const char *picture) {
    Run r = {.app = fl_open(W, H, scale, fonts.data, fonts.len), .twin = fl_open(W, H, scale, fonts.data, fonts.len), .gl = flodd_gl_open()};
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
    size_t far = 0;
    rest(&r);
    count_far(&r, &far);
    for (int i = 0; i < 3; i++) {
        tap(&r, 200, 110);
        count_far(&r, &far);
    }
    // Glass, a star, and all the ways to mix are further down.
    event(&r, EVENT_WHEEL, 0, 200, 400, 600);
    rest(&r);
    count_far(&r, &far);
    for (int i = 0; i < 2; i++) {
        tap(&r, 200, 500);
        count_far(&r, &far);
    }
    if (picture) save(&r, picture);
    printf("looks at scale %.2f: %d x %d, %d frames, largest difference %d, pixels off by more than %d in 7 of them: %zu\n", scale, r.w, r.h, r.frames, r.worst, NEAR, far);
    glDeleteFramebuffers(1, &frame);
    glDeleteRenderbuffers(1, &target);
    flodd_gl_close(r.gl);
    fl_close(r.app);
    fl_close(r.twin);
    free(r.soft);
    free(r.hard);
    need(glGetError() == GL_NO_ERROR, "OpenGL");
    return r.frames > 20 && far < count / FEW * 7;
}

int main(int argc, char **argv) {
    if (argc < 2) return 2;
    File fonts = load(argv[1]);
    open_context();
    bool ok = dressed(fonts, 1, NULL);
    ok &= dressed(fonts, 2.77f, argc > 2 ? argv[2] : NULL);
    puts(ok ? "ok" : "FAILED");
    return !ok;
}
