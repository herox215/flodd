#include "loader.h"
#include <EGL/egl.h>
#include <pthread.h>
#include <stdlib.h>

typedef struct Load Load;
struct Load {
    uint32_t id;
    GLuint texture;
    const uint32_t *pixels;
    uint32_t w, h;
    void (*release)(void *owner);
    void *owner;
    GLsync done; // under `lock`; set when the pixels are handed to the driver
    Load *next;
};

struct FloddLoader {
    EGLDisplay display;
    EGLContext context;
    EGLSurface surface; // one pixel that nobody sees, since not every driver goes without
    pthread_t thread;
    pthread_mutex_t lock;
    pthread_cond_t wake;
    Load *first, *last; // in the order they came; the thread never changes the list
    // The rest is under `lock`.
    Load *todo; // the first one that the thread did not begin
    bool quit;
    enum { STARTING, RUNS, FAILED } state;
};

void flodd_fill_texture(const uint32_t *pixels, uint32_t w, uint32_t h) {
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, (GLsizei)w, (GLsizei)h, 0, GL_RGBA, GL_UNSIGNED_BYTE, pixels);
}

static void forget(Load *load) {
    if (load->done) glDeleteSync(load->done);
    load->release(load->owner);
    free(load);
}

static void *run(void *raw) {
    FloddLoader *l = raw;
    bool ok = eglMakeCurrent(l->display, l->surface, l->surface, l->context);
    pthread_mutex_lock(&l->lock);
    l->state = ok ? RUNS : FAILED;
    pthread_cond_signal(&l->wake);
    while (ok) {
        while (!l->todo && !l->quit) pthread_cond_wait(&l->wake, &l->lock);
        if (l->quit) break;
        Load *load = l->todo;
        pthread_mutex_unlock(&l->lock);
        glBindTexture(GL_TEXTURE_2D, load->texture);
        flodd_fill_texture(load->pixels, load->w, load->h);
        GLsync done = glFenceSync(GL_SYNC_GPU_COMMANDS_COMPLETE, 0);
        glFlush();
        pthread_mutex_lock(&l->lock);
        load->done = done;
        l->todo = load->next;
    }
    pthread_mutex_unlock(&l->lock);
    eglMakeCurrent(l->display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
    eglReleaseThread();
    return NULL;
}

static void let_go(FloddLoader *l) {
    if (l->surface != EGL_NO_SURFACE) eglDestroySurface(l->display, l->surface);
    if (l->context != EGL_NO_CONTEXT) eglDestroyContext(l->display, l->context);
    free(l);
}

FloddLoader *flodd_loader_open(void) {
    EGLDisplay display = eglGetCurrentDisplay();
    const EGLint want[] = {
        EGL_SURFACE_TYPE, EGL_PBUFFER_BIT, EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT,
        EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8, EGL_NONE};
    EGLConfig config;
    EGLint found = 0;
    if (!eglChooseConfig(display, want, &config, 1, &found) || found < 1) return NULL;
    FloddLoader *l = calloc(1, sizeof *l);
    if (!l) return NULL;
    l->display = display;
    l->context = eglCreateContext(display, config, eglGetCurrentContext(), (const EGLint[]){EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE});
    l->surface = eglCreatePbufferSurface(display, config, (const EGLint[]){EGL_WIDTH, 1, EGL_HEIGHT, 1, EGL_NONE});
    if (l->context != EGL_NO_CONTEXT && l->surface != EGL_NO_SURFACE) {
        pthread_mutex_init(&l->lock, NULL);
        pthread_cond_init(&l->wake, NULL);
        if (pthread_create(&l->thread, NULL, run, l) == 0) {
            pthread_mutex_lock(&l->lock);
            while (l->state == STARTING) pthread_cond_wait(&l->wake, &l->lock);
            bool runs = l->state == RUNS;
            pthread_mutex_unlock(&l->lock);
            if (runs) return l;
            pthread_join(l->thread, NULL);
        }
        pthread_cond_destroy(&l->wake);
        pthread_mutex_destroy(&l->lock);
    }
    let_go(l);
    return NULL;
}

bool flodd_loader_start(FloddLoader *l, uint32_t id, const uint32_t *pixels, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner) {
    Load *load = malloc(sizeof *load);
    if (!load) return false;
    *load = (Load){.id = id, .pixels = pixels, .w = w, .h = h, .release = release, .owner = owner};
    glGenTextures(1, &load->texture);
    pthread_mutex_lock(&l->lock);
    if (l->last) l->last->next = load;
    else l->first = load;
    l->last = load;
    if (!l->todo) l->todo = load;
    pthread_cond_signal(&l->wake);
    pthread_mutex_unlock(&l->lock);
    return true;
}

static GLuint take_first(FloddLoader *l) {
    Load *load = l->first;
    GLuint texture = load->texture;
    l->first = load->next;
    if (!l->first) l->last = NULL;
    forget(load);
    return texture;
}

GLuint flodd_loader_next(FloddLoader *l, uint32_t *id) {
    if (!l->first) return 0;
    pthread_mutex_lock(&l->lock);
    GLsync done = l->first->done;
    pthread_mutex_unlock(&l->lock);
    if (!done || glClientWaitSync(done, 0, 0) == GL_TIMEOUT_EXPIRED) return 0;
    *id = l->first->id;
    return take_first(l);
}

bool flodd_loader_waits(const FloddLoader *l) { return l->first != NULL; }

void flodd_loader_close(FloddLoader *l) {
    if (!l) return;
    pthread_mutex_lock(&l->lock);
    l->quit = true;
    pthread_cond_signal(&l->wake);
    pthread_mutex_unlock(&l->lock);
    pthread_join(l->thread, NULL);
    while (l->first) {
        GLuint texture = take_first(l);
        glDeleteTextures(1, &texture);
    }
    pthread_cond_destroy(&l->wake);
    pthread_mutex_destroy(&l->lock);
    let_go(l);
}
