// Draws only what changed into the buffers of a window that take turns, as most phones do and no emulator does. The driver is played:
// what android.c does not draw again keeps what the buffer showed some pictures ago, and the screen must still show all of the newest.
#define _POSIX_C_SOURCE 199309L // for the clock of android.c
#include "../android.c"
#include <stdio.h>

#define W 24
#define H 40
#define MOST 6

static int32_t truth[H][W], buffers[MOST][H][W];
static int count, back, age[MOST], region[4], swaps;
static bool limited, refuse;
static char mine; // stands for the context of the window
static EGLContext current;

static void need(bool ok, const char *what) { if (!ok) { fprintf(stderr, "%d buffers, picture %d: %s\n", count, swaps, what); exit(1); } }

// The driver. Its rows count from the bottom.
static EGLBoolean limit(EGLDisplay d, EGLSurface s, EGLint *r, EGLint n) {
    (void)d; (void)s;
    need(n == 1 && !limited && r[2] > 0 && r[3] > 0, "one region a picture");
    need(r[0] >= 0 && r[1] >= 0 && r[0] + r[2] <= W && r[1] + r[3] <= H, "the region lies in the window");
    if (refuse) return EGL_FALSE;
    memcpy(region, r, sizeof region);
    return limited = true;
}
static EGLBoolean swap(EGLDisplay d, EGLSurface s, const EGLint *r, EGLint n) {
    (void)d; (void)s; (void)r; (void)n;
    need(current == &mine, "the context is that of this window");
    need(!memcmp(buffers[back], truth, sizeof truth), "the picture is complete");
    for (int i = 0; i < count; i++) if (age[i]) age[i]++;
    age[back] = 1;
    back = (back + 1 + rand() % (count > 2 ? 2 : 1)) % count;
    limited = false;
    swaps++;
    return EGL_TRUE;
}
EGLBoolean eglSwapBuffers(EGLDisplay d, EGLSurface s) { return swap(d, s, NULL, 0); }
EGLBoolean eglQuerySurface(EGLDisplay d, EGLSurface s, EGLint what, EGLint *out) { (void)d; (void)s; (void)what; *out = age[back]; return EGL_TRUE; }
bool flodd_gl_draw(FloddGl *gl, uint64_t app, int32_t width, int32_t height, const int32_t part[4]) {
    (void)gl; (void)app;
    need(limited == (part != NULL), "the driver knows of the part");
    for (int y = 0; y < height; y++)
        for (int x = 0; x < width; x++) {
            int up = height - 1 - y;
            bool in = !limited || (x >= region[0] && x < region[0] + region[2] && up >= region[1] && up < region[1] + region[3]);
            bool drawn = !part || (x >= part[0] && x < part[0] + part[2] && y >= part[1] && y < part[1] + part[3]);
            need(!part || in == drawn, "both mean the same part");
            if (drawn) buffers[back][y][x] = truth[y][x];
        }
    return true;
}

EGLContext eglGetCurrentContext(void) { return current; }
EGLBoolean eglMakeCurrent(EGLDisplay d, EGLSurface a, EGLSurface b, EGLContext c) { (void)d; (void)a; (void)b; current = c; return EGL_TRUE; }

// Not used here.
EGLDisplay eglGetDisplay(EGLNativeDisplayType id) { (void)id; return EGL_NO_DISPLAY; }
EGLBoolean eglInitialize(EGLDisplay d, EGLint *a, EGLint *b) { (void)d; (void)a; (void)b; return EGL_FALSE; }
EGLBoolean eglChooseConfig(EGLDisplay d, const EGLint *w, EGLConfig *c, EGLint n, EGLint *f) { (void)d; (void)w; (void)c; (void)n; (void)f; return EGL_FALSE; }
EGLContext eglCreateContext(EGLDisplay d, EGLConfig c, EGLContext s, const EGLint *a) { (void)d; (void)c; (void)s; (void)a; return EGL_NO_CONTEXT; }
const char *eglQueryString(EGLDisplay d, EGLint n) { (void)d; (void)n; return NULL; }
__eglMustCastToProperFunctionPointerType eglGetProcAddress(const char *n) { (void)n; return NULL; }
EGLBoolean eglDestroySurface(EGLDisplay d, EGLSurface s) { (void)d; (void)s; return EGL_FALSE; }
EGLBoolean eglDestroyContext(EGLDisplay d, EGLContext c) { (void)d; (void)c; return EGL_FALSE; }
EGLBoolean eglReleaseThread(void) { return EGL_TRUE; }
EGLBoolean eglTerminate(EGLDisplay d) { (void)d; return EGL_FALSE; }
EGLSurface eglCreateWindowSurface(EGLDisplay d, EGLConfig c, EGLNativeWindowType w, const EGLint *a) { (void)d; (void)c; (void)w; (void)a; return EGL_NO_SURFACE; }
EGLBoolean eglPresentationTimeANDROID(EGLDisplay d, EGLSurface s, EGLnsecsANDROID t) { (void)d; (void)s; (void)t; return EGL_FALSE; }
FloddGl *flodd_gl_open(void) { return NULL; }
bool flodd_gl_share(FloddGl *gl, float share) { (void)gl; (void)share; return false; }
void flodd_gl_ring(const int32_t b[4], int32_t line, int32_t height) { (void)b; (void)line; (void)height; }
bool flodd_gl_load(FloddGl *gl, uint32_t o, const uint32_t *p, uint32_t w, uint32_t h, void (*r)(void *), void *of) { (void)gl; (void)o; (void)p; (void)w; (void)h; (void)r; (void)of; return false; }
bool flodd_gl_loads(FloddGl *gl, uint64_t app) { (void)gl; (void)app; return false; }
void flodd_gl_close(FloddGl *gl) { (void)gl; }

// Plays a chip that needs `full` nanoseconds for a whole space, and answers how many of the `pictures` came too late.
static int late(FloddShare *s, int64_t full, int pictures) {
    int out = 0;
    for (int i = 0; i < pictures; i++) {
        const float share = flodd_share(s);
        const int64_t busy = (int64_t)((float)full * share * share);
        out += busy > FLODD_TURN;
        flodd_share_tell(s, busy);
    }
    return out;
}

static void shares(void) {
    FloddShare s = {0};
    late(&s, 16000000, 10000);
    for (int i = 0; i < 1000; i++) flodd_share_tell(&s, i % 3 ? 5000000 : 40000000);
    need(s.step == 0, "a chip that keeps up draws in full, also after some slow pictures");
    late(&s, 25000000, 20);
    need(s.step == 1, "three quarters for one that needs a bit longer");
    need(late(&s, 25000000, 36000) < 36000 / 100, "it tries in full less and less often"); // ten minutes
    late(&s, 60000000, 1000);
    need(s.step == 2, "half for a slow one");
    late(&s, 5000000, 2 * FLODD_PATIENCE);
    need(s.step == 0, "in full again once it can");
    puts("ok: a space is as fine as the chip can draw in time");
}

int main(void) {
    for (count = 1; count <= MOST; count++) {
        FloddGpu g = {.context = &mine, .limit = limit, .swap = swap};
        memset(age, 0, sizeof age);
        memset(buffers, 0xff, sizeof buffers);
        back = swaps = 0;
        for (int i = 0; i < 4000; i++) {
            // Nothing, one pixel, some part or all of it.
            int32_t part[4] = {rand() % W, rand() % H, 0, 0};
            int how = rand() % 8;
            if (how == 1) part[2] = part[3] = 1;
            if (how > 1) { part[2] = 1 + rand() % (W - part[0]); part[3] = 1 + rand() % (H - part[1]); }
            bool all = !i || how == 7;
            if (all) memcpy(part, (int32_t[4]){0, 0, W, H}, sizeof part);
            for (int y = part[1]; y < part[1] + part[3]; y++) for (int x = part[0]; x < part[0] + part[2]; x++) truth[y][x] = rand();
            refuse = rand() % 50 == 0;
            // The window gets new buffers now and then.
            if (rand() % 300 == 0) { memset(age, 0, sizeof age); memset(buffers, 0xff, sizeof buffers); }
            // Another activity of the app was at work in this thread.
            if (rand() % 100 == 0) current = EGL_NO_CONTEXT;
            need(flodd_gpu_draw(&g, 0, W, H, all && how == 7 ? NULL : part), "drawn");
        }
    }
    puts("ok: only the changed part, with 1 to 6 buffers");
    shares();
}
