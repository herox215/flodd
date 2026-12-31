// Puts the OpenGL renderer on an ANativeWindow.
#include "flodd_gpu.h"
#include "gl.h"
#include "share.h"
#define EGL_EGLEXT_PROTOTYPES
#include <EGL/egl.h>
#include <EGL/eglext.h>
#ifdef CALL
#include <GLES3/gl3.h>
#include <GLES2/gl2ext.h>
#endif
#include <stdlib.h>
#include <string.h>
#include <time.h>

#ifdef CALL
// When the chip begins a picture and when it is done with it, for the last few pictures. The first ask for it opens this.
enum { WATCHED = 4 };
typedef struct {
    bool open;
    PFNGLQUERYCOUNTEREXTPROC mark; // NULL where the driver does not tell
    PFNGLGETQUERYOBJECTUI64VEXTPROC read;
    GLuint moments[2 * WATCHED];
    uint32_t turn; // how many pictures there were
    int64_t took;
} FloddWatch;
#endif

struct FloddGpu {
    EGLDisplay display;
    EGLConfig config;
    EGLContext context;
    EGLSurface surface;
    FloddGl *gl;
    int32_t ring[4], ring_width;
    PFNEGLSETDAMAGEREGIONKHRPROC limit; // NULL where the driver can't draw only a part
    PFNEGLSWAPBUFFERSWITHDAMAGEKHRPROC swap;
    // Both NULL where the driver does not tell when frames were done.
    PFNEGLGETNEXTFRAMEIDANDROIDPROC next;
    PFNEGLGETFRAMETIMESTAMPSANDROIDPROC times;
    struct { EGLuint64KHR id; int64_t sent; } sent[4]; // the latest first
    int64_t busy;
#ifdef CALL
    FloddWatch watch;
#endif
    FloddShare share;
    bool coarse; // the last picture has a space that is not in full
    int32_t past[3][4]; // what the last frames changed, the latest first: the buffer to draw into misses some of it
};

static bool connect(FloddGpu *g) {
    g->display = eglGetDisplay(EGL_DEFAULT_DISPLAY);
    if (g->display == EGL_NO_DISPLAY || !eglInitialize(g->display, NULL, NULL)) return false;
    const EGLint want[] = {
        EGL_SURFACE_TYPE, EGL_WINDOW_BIT, EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT,
        EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8, EGL_NONE};
    EGLint found = 0;
#if defined SPACE && !defined BEHIND // glass copies the window, which takes longer with samples
    // A space can go right into a window like this, see goes_direct in space.h. The samples never leave the chip.
    const EGLint fine[] = {
        EGL_SURFACE_TYPE, EGL_WINDOW_BIT, EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT,
        EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8, EGL_DEPTH_SIZE, 24, EGL_SAMPLES, 4, EGL_NONE};
    if (!eglChooseConfig(g->display, fine, &g->config, 1, &found)) found = 0;
#endif
    if (found < 1 && (!eglChooseConfig(g->display, want, &g->config, 1, &found) || found < 1)) return false;
    const EGLint version[] = {EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE};
    g->context = eglCreateContext(g->display, g->config, EGL_NO_CONTEXT, version);
    if (g->context == EGL_NO_CONTEXT) return false;
    const char *can = eglQueryString(g->display, EGL_EXTENSIONS);
    if (can && strstr(can, "EGL_KHR_partial_update")) g->limit = (PFNEGLSETDAMAGEREGIONKHRPROC)eglGetProcAddress("eglSetDamageRegionKHR");
    if (can && strstr(can, "EGL_KHR_swap_buffers_with_damage")) g->swap = (PFNEGLSWAPBUFFERSWITHDAMAGEKHRPROC)eglGetProcAddress("eglSwapBuffersWithDamageKHR");
    // A driver that needs a window for this gets the shaders in flodd_gpu_window.
    if (!eglMakeCurrent(g->display, EGL_NO_SURFACE, EGL_NO_SURFACE, g->context)) return true;
    g->gl = flodd_gl_open();
    eglMakeCurrent(g->display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
    return g->gl != NULL;
}

FloddGpu *flodd_gpu_prepare(void) {
    FloddGpu *g = calloc(1, sizeof *g);
    if (!g) return NULL;
    g->display = EGL_NO_DISPLAY;
    g->context = EGL_NO_CONTEXT;
    g->surface = EGL_NO_SURFACE;
    if (connect(g)) return g;
    flodd_gpu_close(g);
    return NULL;
}

bool flodd_gpu_window(FloddGpu *g, void *window) {
    if (!g) return false;
    eglMakeCurrent(g->display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
    if (g->surface != EGL_NO_SURFACE) eglDestroySurface(g->display, g->surface);
    g->surface = EGL_NO_SURFACE;
    if (!window) return true;
    g->surface = eglCreateWindowSurface(g->display, g->config, (EGLNativeWindowType)window, NULL);
    if (g->surface == EGL_NO_SURFACE || !eglMakeCurrent(g->display, g->surface, g->surface, g->context)) return false;
    const char *can = eglQueryString(g->display, EGL_EXTENSIONS);
    bool timed = can && strstr(can, "EGL_ANDROID_get_frame_timestamps") && eglSurfaceAttrib(g->display, g->surface, EGL_TIMESTAMPS_ANDROID, EGL_TRUE);
    g->next = timed ? (PFNEGLGETNEXTFRAMEIDANDROIDPROC)eglGetProcAddress("eglGetNextFrameIdANDROID") : NULL;
    g->times = timed ? (PFNEGLGETFRAMETIMESTAMPSANDROIDPROC)eglGetProcAddress("eglGetFrameTimestampsANDROID") : NULL;
    memset(g->sent, 0, sizeof g->sent);
    return g->gl || (g->gl = flodd_gl_open());
}

static int64_t clock_now(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec * 1000000000LL + t.tv_nsec;
}

int64_t flodd_gpu_busy(FloddGpu *g) {
    // The latest one that is done. The one before it can have held it up.
    const EGLint what = EGL_RENDERING_COMPLETE_TIME_ANDROID;
    for (int i = 0; g->times && i < 3; i++) {
        EGLnsecsANDROID done = 0, before = 0;
        if (!g->sent[i].id || !g->times(g->display, g->surface, g->sent[i].id, 1, &what, &done) || done <= 0) continue;
        if (!g->sent[i + 1].id || !g->times(g->display, g->surface, g->sent[i + 1].id, 1, &what, &before)) before = 0;
        int64_t from = before > g->sent[i].sent ? before : g->sent[i].sent;
        if (done > from) g->busy = done - from;
        break;
    }
    return g->busy;
}

bool flodd_gpu_moves(FloddGpu *g, bool moves) {
#ifdef SPACE
    if (moves) flodd_share_tell(&g->share, flodd_gpu_busy(g));
    g->coarse = g->gl && flodd_gl_share(g->gl, moves ? flodd_share(&g->share) : 1);
    return g->coarse && !moves;
#else
    (void)g; (void)moves;
    return false;
#endif
}

// Android can put two activities of an app into one thread, and what the other one did last left its own context there, or none.
static bool use(FloddGpu *g) {
    return eglGetCurrentContext() == g->context || eglMakeCurrent(g->display, g->surface, g->surface, g->context);
}

void flodd_gpu_ring(FloddGpu *g, const int32_t box[4], int32_t width) {
    memcpy(g->ring, box, sizeof g->ring);
    g->ring_width = width;
}

#ifdef CALL
int64_t flodd_gpu_work(FloddGpu *g) {
    FloddWatch *w = &g->watch;
    if (!w->open && g->gl && use(g)) {
        w->open = true;
        const char *can = (const char *)glGetString(GL_EXTENSIONS);
        if (can && strstr(can, "GL_EXT_disjoint_timer_query")) {
            w->read = (PFNGLGETQUERYOBJECTUI64VEXTPROC)eglGetProcAddress("glGetQueryObjectui64vEXT");
            w->mark = w->read ? (PFNGLQUERYCOUNTEREXTPROC)eglGetProcAddress("glQueryCounterEXT") : NULL;
            glGenQueries(2 * WATCHED, w->moments);
        }
    }
    return w->took;
}

// Reads the oldest picture and gives its place to the one that begins.
static void watch_begin(FloddWatch *w) {
    if (!w->mark) return;
    const GLuint *at = w->moments + w->turn % WATCHED * 2;
    GLuint done = 0;
    GLint torn = 0; // the clock of the chip jumped
    if (w->turn >= WATCHED) glGetQueryObjectuiv(at[1], GL_QUERY_RESULT_AVAILABLE, &done);
    glGetIntegerv(GL_GPU_DISJOINT_EXT, &torn);
    if (done && !torn) {
        GLuint64 from = 0, to = 0;
        w->read(at[0], GL_QUERY_RESULT, &from);
        w->read(at[1], GL_QUERY_RESULT, &to);
        if (to > from) w->took = (int64_t)(to - from);
    }
    w->mark(at[0], GL_TIMESTAMP_EXT);
}

static void watch_end(FloddWatch *w) { if (w->mark) w->mark(w->moments[w->turn++ % WATCHED * 2 + 1], GL_TIMESTAMP_EXT); }
#endif

static int32_t min(int32_t a, int32_t b) { return a < b ? a : b; }
static int32_t max(int32_t a, int32_t b) { return a > b ? a : b; }

static void add(int32_t to[4], const int32_t part[4]) {
    if (part[2] <= 0 || part[3] <= 0) return;
    int32_t right = max(to[0] + to[2], part[0] + part[2]), bottom = max(to[1] + to[3], part[1] + part[3]);
    if (to[2] <= 0) { memcpy(to, part, sizeof(int32_t[4])); return; }
    to[0] = min(to[0], part[0]);
    to[1] = min(to[1], part[1]);
    to[2] = right - to[0];
    to[3] = bottom - to[1];
}

bool flodd_gpu_draw(FloddGpu *g, uint64_t app, int32_t width, int32_t height, const int32_t *part) {
    if (!use(g)) return false;
    if (g->coarse) part = NULL;
    const int32_t all[4] = {0, 0, width, height};
    int32_t now[4], area[4];
    memcpy(now, part && g->ring_width <= 0 ? part : all, sizeof now);
    memcpy(area, now, sizeof area);
    EGLint age = 0; // the frames since this buffer was on the screen, 0 for a new one
    if (g->limit) eglQuerySurface(g->display, g->surface, EGL_BUFFER_AGE_KHR, &age);
    for (EGLint i = 0; i + 1 < min(age, 4); i++) add(area, g->past[i]);
    bool whole = age < 1 || age > 4 || (area[2] >= width && area[3] >= height);
    memmove(g->past[1], g->past[0], sizeof g->past[0] * 2);
    memcpy(g->past[0], now, sizeof now);
    if (area[2] <= 0) area[2] = area[3] = 1; // no part at all would mean everything
    if (!whole && !g->limit(g->display, g->surface, (EGLint[4]){area[0], height - area[1] - area[3], area[2], area[3]}, 1)) whole = true;
#ifdef CALL
    watch_begin(&g->watch);
#endif
    if (!flodd_gl_draw(g->gl, app, width, height, whole ? NULL : area)) return false;
    if (g->ring_width > 0) flodd_gl_ring(g->ring, g->ring_width, height);
#ifdef CALL
    watch_end(&g->watch);
#endif
    EGLuint64KHR id = 0;
    if (g->next && g->next(g->display, g->surface, &id)) {
        memmove(g->sent + 1, g->sent, sizeof g->sent[0] * 3);
        g->sent[0].id = id;
        g->sent[0].sent = clock_now();
    }
    if (!g->swap || now[2] <= 0) return eglSwapBuffers(g->display, g->surface);
    return g->swap(g->display, g->surface, (EGLint[4]){now[0], height - now[1] - now[3], now[2], now[3]}, 1);
}

void flodd_gpu_show_at(FloddGpu *g, int64_t nanos) { if (use(g)) eglPresentationTimeANDROID(g->display, g->surface, nanos); }

bool flodd_gpu_load(FloddGpu *g, uint32_t order, const uint32_t *pixels, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner) {
    return use(g) && flodd_gl_load(g->gl, order, pixels, w, h, release, owner);
}

bool flodd_gpu_loads(FloddGpu *g, uint64_t app) { return use(g) && flodd_gl_loads(g->gl, app); }

void flodd_gpu_close(FloddGpu *g) {
    if (!g) return;
    if (g->context != EGL_NO_CONTEXT) eglMakeCurrent(g->display, g->surface, g->surface, g->context);
    flodd_gl_close(g->gl);
    if (g->display != EGL_NO_DISPLAY) {
        eglMakeCurrent(g->display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
        if (g->surface != EGL_NO_SURFACE) eglDestroySurface(g->display, g->surface);
        if (g->context != EGL_NO_CONTEXT) eglDestroyContext(g->display, g->context);
        eglTerminate(g->display);
        eglReleaseThread();
    }
    free(g);
}
