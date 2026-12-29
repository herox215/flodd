// Puts the OpenGL renderer on an ANativeWindow.
#include "flodd_gpu.h"
#include "gl.h"
#define EGL_EGLEXT_PROTOTYPES
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <stdlib.h>

struct FloddGpu {
    EGLDisplay display;
    EGLContext context;
    EGLSurface surface;
    FloddGl *gl;
};

static bool connect(FloddGpu *g, void *window) {
    g->display = eglGetDisplay(EGL_DEFAULT_DISPLAY);
    if (g->display == EGL_NO_DISPLAY || !eglInitialize(g->display, NULL, NULL)) return false;
    const EGLint want[] = {
        EGL_SURFACE_TYPE, EGL_WINDOW_BIT, EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT,
        EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8, EGL_NONE};
    EGLConfig config;
    EGLint found = 0;
    if (!eglChooseConfig(g->display, want, &config, 1, &found) || found < 1) return false;
    const EGLint version[] = {EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE};
    g->context = eglCreateContext(g->display, config, EGL_NO_CONTEXT, version);
    if (g->context == EGL_NO_CONTEXT) return false;
    g->surface = eglCreateWindowSurface(g->display, config, (EGLNativeWindowType)window, NULL);
    if (g->surface == EGL_NO_SURFACE || !eglMakeCurrent(g->display, g->surface, g->surface, g->context)) return false;
    return (g->gl = flodd_gl_open()) != NULL;
}

FloddGpu *flodd_gpu_open(void *layer) {
    FloddGpu *g = calloc(1, sizeof *g);
    if (!g) return NULL;
    g->display = EGL_NO_DISPLAY;
    g->context = EGL_NO_CONTEXT;
    g->surface = EGL_NO_SURFACE;
    if (connect(g, layer)) return g;
    flodd_gpu_close(g);
    return NULL;
}

bool flodd_gpu_draw(FloddGpu *g, uint64_t app, int32_t width, int32_t height) {
    return flodd_gl_draw(g->gl, app, width, height) && eglSwapBuffers(g->display, g->surface);
}

void flodd_gpu_show_at(FloddGpu *g, int64_t nanos) { eglPresentationTimeANDROID(g->display, g->surface, nanos); }

bool flodd_gpu_load(FloddGpu *g, uint32_t order, const uint32_t *pixels, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner) {
    return flodd_gl_load(g->gl, order, pixels, w, h, release, owner);
}

bool flodd_gpu_loads(FloddGpu *g, uint64_t app) { return flodd_gl_loads(g->gl, app); }

// The surface goes first and only once it is not current, which frees the window for other uses.
void flodd_gpu_close(FloddGpu *g) {
    if (!g) return;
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
