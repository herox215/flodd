// Plays a session of the tasks example twice at once and compares every frame of the OpenGL renderer with
// the software renderer. Each app gets its pictures as a real host brings them: one takes the pixels, for the
// other a thread puts them into textures. Needs no window: Mesa draws into a framebuffer object.
//   compare FONTS PHOTO LOGO [frame.ppm]
#include "../gl.h"
#include "../../numbers.h"
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <GLES3/gl3.h>
#include <pthread.h>
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

uint64_t fl_open(float w, float h, float scale, const uint8_t *fonts, size_t);
uint32_t fl_picture(uint64_t, const uint8_t *name, size_t, const uint8_t *, size_t);
void fl_close(uint64_t);
uint32_t fl_event(uint64_t, uint32_t kind, uint32_t id, float a, float b, float c, double t);
void fl_text(uint64_t, const uint8_t *, size_t);
uint64_t fl_size(uint64_t);
uint64_t fl_work(uint64_t, uint8_t *, size_t);
uint32_t fl_answer(uint64_t, uint32_t id, uint32_t code, const uint8_t *head, size_t, const uint8_t *body, size_t);
uint32_t fl_frame(uint64_t, double now, uint32_t *px, size_t, int32_t *damage, size_t);
uint64_t fl_work(uint64_t, uint8_t *, size_t);
uint64_t fl_file(uint64_t, uint32_t id, uint8_t *, size_t);
uint32_t fl_pixels(uint64_t, uint32_t id, const uint32_t *, size_t);
uint32_t fl_decode(const uint8_t *, size_t, uint32_t level, uint32_t *, size_t);

// Chips read a picture that lies askew each a little differently.
#ifndef SLACK
#define SLACK 1
#endif
enum { W = 390, H = 720, WORST = 3 };

typedef struct { uint8_t *data; size_t len; } File;

static File load(const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) { perror(path); exit(2); }
    fseek(f, 0, SEEK_END);
    File out = {.len = (size_t)ftell(f)};
    rewind(f);
    out.data = malloc(out.len);
    if (fread(out.data, 1, out.len, f) != out.len) exit(2);
    fclose(f);
    return out;
}

static void need(bool ok, const char *what) {
    if (ok) return;
    fprintf(stderr, "failed: %s (EGL %x)\n", what, eglGetError());
    exit(2);
}

static void open_context(void) {
    PFNEGLGETPLATFORMDISPLAYEXTPROC get = (PFNEGLGETPLATFORMDISPLAYEXTPROC)eglGetProcAddress("eglGetPlatformDisplayEXT");
    need(get, "eglGetPlatformDisplayEXT");
    EGLDisplay d = get(EGL_PLATFORM_SURFACELESS_MESA, EGL_DEFAULT_DISPLAY, NULL);
    need(eglInitialize(d, NULL, NULL), "eglInitialize");
    const EGLint want[] = {EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT, EGL_SURFACE_TYPE, EGL_PBUFFER_BIT, EGL_NONE};
    const EGLint version[] = {EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE};
    EGLConfig config;
    EGLint found = 0;
    need(eglChooseConfig(d, want, &config, 1, &found) && found, "eglChooseConfig");
    EGLContext c = eglCreateContext(d, config, EGL_NO_CONTEXT, version);
    need(c != EGL_NO_CONTEXT && eglMakeCurrent(d, EGL_NO_SURFACE, EGL_NO_SURFACE, c), "eglMakeCurrent");
}

typedef struct {
    uint64_t app;  // drawn by the software renderer
    uint64_t twin; // drawn by OpenGL
    FloddGl *gl;
    int32_t w, h;
    uint32_t *soft, *hard;
    double now;
    int frames, worst;
    size_t off; // pixels that differ by more than SLACK in a channel
    GLuint plain, fine; // what is read, and what is drawn into instead when a window has four samples a pixel and a depth buffer
} Run;

// The framebuffer keeps the frame before, so only `part` is drawn, as Android does.
static void compare(Run *r, const int32_t part[4]) {
    if (r->fine) glBindFramebuffer(GL_FRAMEBUFFER, r->fine);
    need(flodd_gl_draw(r->gl, r->twin, r->w, r->h, r->frames ? part : NULL), "flodd_gl_draw");
    if (r->fine) {
        glBindFramebuffer(GL_DRAW_FRAMEBUFFER, r->plain);
        glBlitFramebuffer(0, 0, r->w, r->h, 0, 0, r->w, r->h, GL_COLOR_BUFFER_BIT, GL_NEAREST);
        glBindFramebuffer(GL_FRAMEBUFFER, r->plain);
    }
    glReadPixels(0, 0, r->w, r->h, GL_RGBA, GL_UNSIGNED_BYTE, r->hard);
    for (int32_t y = 0; y < r->h; y++) {
        const uint8_t *a = (uint8_t *)(r->soft + (size_t)y * r->w), *b = (uint8_t *)(r->hard + (size_t)(r->h - 1 - y) * r->w);
        for (int32_t x = 0; x < r->w; x++) {
            int most = 0;
            for (int c = 0; c < 3; c++) {
                int d = abs(a[x * 4 + c] - b[x * 4 + c]);
                if (d > most) most = d;
            }
            if (most > SLACK) r->off++;
            if (most > r->worst) r->worst = most;
        }
    }
    r->frames++;
}

typedef struct { uint8_t *file; size_t len, count; uint32_t level, *px, ok; } Picture;

static void *decode(void *p) {
    Picture *d = p;
    d->ok = fl_decode(d->file, d->len, d->level, d->px, d->count);
    return NULL;
}

// Carries out the orders for pictures, on another thread as a real host does. The app's other orders are left out.
// With `gl` they go to textures.
static bool pictures(uint64_t app, FloddGl *gl) {
    static uint8_t order[1 << 16];
    bool any = false;
    for (uint64_t n; (n = fl_work(app, order, sizeof order)); ) {
        need(n <= sizeof order, "short order");
        uint32_t w[9];
        memcpy(w, order, sizeof w);
        if (w[0] != ORDER_DECODE) continue;
        Picture d = {.level = w[2], .len = fl_file(app, w[1], order, 0), .count = (size_t)w[6] * w[7]};
        d.file = malloc(d.len);
        d.px = malloc(d.count * 4);
        fl_file(app, w[1], d.file, d.len);
        pthread_t thread;
        need(!pthread_create(&thread, NULL, decode, &d) && !pthread_join(thread, NULL), "thread");
        bool chip = gl && !w[8];
        if (chip) need(d.ok && flodd_gl_load(gl, w[1], d.px, w[6], w[7], free, d.px), "a texture");
        else need(d.ok && fl_pixels(app, w[1], d.px, d.count), "a picture");
        any = true;
        free(d.file);
        if (!chip) free(d.px);
        while (gl && flodd_gl_loads(gl, app)) sched_yield();
    }
    return any;
}

static void rest(Run *r) {
    int32_t damage[4], part[4];
    for (int i = 0; i < 600; i++) {
        uint32_t bits = fl_frame(r->app, r->now, r->soft, (size_t)r->w * r->h, damage, 4);
        need(fl_frame(r->twin, r->now, NULL, 0, part, 4) == bits, "the same answer from both");
        r->now += 16;
        if (bits & 1) compare(r, part);
        bool any = pictures(r->app, NULL);
        need(pictures(r->twin, r->gl) == any, "the same pictures for both");
        if (!any && !(bits & 2)) return;
    }
}

static void event(Run *r, uint32_t kind, uint32_t id, float a, float b, float c) {
    fl_event(r->app, kind, id, a, b, c, r->now);
    fl_event(r->twin, kind, id, a, b, c, r->now);
}

static void tap(Run *r, float x, float y) {
    event(r, EVENT_DOWN, 0, x, y, 0);
    rest(r);
    event(r, EVENT_UP, 0, x, y, 0);
    rest(r);
}

static void save(const Run *r, const char *path) {
    FILE *f = fopen(path, "wb");
    if (!f) { perror(path); exit(2); }
    fprintf(f, "P6 %d %d 255\n", r->w, r->h);
    for (int32_t y = r->h - 1; y >= 0; y--)
        for (int32_t x = 0; x < r->w; x++) fwrite(r->hard + (size_t)y * r->w + x, 1, 3, f);
    fclose(f);
}

static void add(uint64_t app, const char *name, File file) {
    need(fl_picture(app, (const uint8_t *)name, strlen(name), file.data, file.len), name);
}

// The app asks for its saved tasks. Without any it shows the sample.
static void start_empty(uint64_t app) {
    uint8_t order[256];
    uint64_t len = fl_work(app, order, sizeof order);
    need(len >= 8 && len <= sizeof order, "the order that loads the tasks");
    uint32_t id = order[4] | order[5] << 8 | order[6] << 16 | (uint32_t)order[7] << 24;
    need(fl_answer(app, id, RESULT_MISSING, order, 0, order, 0), "fl_answer");
}

static uint64_t open_app(File fonts, File photo, File logo, float scale) {
    uint64_t app = fl_open(W, H, scale, fonts.data, fonts.len);
    need(app, "fl_open");
    start_empty(app);
    add(app, "valley.jpg", photo);
    add(app, "drop.png", logo);
    return app;
}

static bool play(File fonts, File photo, File logo, float scale, const char *picture) {
    Run r = {.app = open_app(fonts, photo, logo, scale), .twin = open_app(fonts, photo, logo, scale), .gl = flodd_gl_open()};
    need(r.gl, "flodd_gl_open");
    uint64_t size = fl_size(r.app);
    r.w = (int32_t)(size >> 32);
    r.h = (int32_t)size;
    r.soft = calloc((size_t)r.w * r.h, 4);
    r.hard = calloc((size_t)r.w * r.h, 4);
    GLuint target, frame;
    glGenRenderbuffers(1, &target);
    glBindRenderbuffer(GL_RENDERBUFFER, target);
    glRenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, r.w, r.h);
    glGenFramebuffers(1, &frame);
    glBindFramebuffer(GL_FRAMEBUFFER, frame);
    glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, target);
    need(glCheckFramebufferStatus(GL_FRAMEBUFFER) == GL_FRAMEBUFFER_COMPLETE, "framebuffer");

    const char *typed = "Crème brûlée, naïve";
    rest(&r);
    tap(&r, 100, 150);
    fl_text(r.app, (const uint8_t *)typed, strlen(typed));
    fl_text(r.twin, (const uint8_t *)typed, strlen(typed));
    rest(&r);
    tap(&r, 60, 150);  // held until the frames rest: a word with handles and the menu
    tap(&r, 330, 150); // add
    tap(&r, 340, 42);  // dark mode
    tap(&r, 150, 265); // a task slides in
    tap(&r, 65, 359);  // a dialog fades in
    event(&r, EVENT_KEY, 0, KEY_BACK, 0, 0);
    rest(&r);
    event(&r, EVENT_KEY, 0, KEY_BACK, 0, 0);
    rest(&r);
    tap(&r, 155, 100); // the list of 10,000 rows
    event(&r, EVENT_WHEEL, 0, 200, 400, 260003);
    rest(&r);
    tap(&r, 200, 400);
    tap(&r, 240, 100); // pictures and icons
    for (int i = 0; i < 4; i++) tap(&r, 108, 512); // a card turns
    event(&r, EVENT_DOWN, 1, 170, 230, 0); // two fingers on the photo
    event(&r, EVENT_DOWN, 2, 190, 230, 0);
    for (int i = 0; i < 4; i++) {
        event(&r, EVENT_MOVE, 2, 200 + 13 * i, 230, 0);
        rest(&r);
    }
    event(&r, EVENT_UP, 1, 170, 230, 0);
    event(&r, EVENT_UP, 2, 239, 230, 0);
    for (int i = 0; i < 4; i++) {
        event(&r, EVENT_WHEEL, 0, 200, 400, 41);
        rest(&r);
    }
    if (picture) save(&r, picture);

    printf("scale %.2f: %d x %d, %d frames, largest difference %d, pixels off by more than 1: %zu\n",
           scale, r.w, r.h, r.frames, r.worst, r.off);
    glDeleteFramebuffers(1, &frame);
    glDeleteRenderbuffers(1, &target);
    flodd_gl_close(r.gl);
    fl_close(r.app);
    fl_close(r.twin);
    free(r.soft);
    free(r.hard);
    return r.worst <= WORST;
}

int main(int argc, char **argv) {
    if (argc < 4) { fprintf(stderr, "usage: compare FONTS PHOTO LOGO [frame.ppm]\n"); return 2; }
    File fonts = load(argv[1]), photo = load(argv[2]), logo = load(argv[3]);
    open_context();
    printf("%s, %s\n", glGetString(GL_RENDERER), glGetString(GL_VERSION));
    const float scales[] = {1, 2, 2.77f, 3};
    bool ok = true;
    for (int i = 0; i < 4; i++) ok &= play(fonts, photo, logo, scales[i], i == 1 && argc > 4 ? argv[4] : NULL);
    puts(ok ? "ok" : "FAILED");
    return !ok;
}
