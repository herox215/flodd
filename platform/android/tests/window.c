// The window and the GPU that host.c finds in WindowTest.java: pixels in memory, and a GPU that fails at the first picture.
#include "flodd_gpu.h"
#include <android/native_window_jni.h>
#include <stddef.h>

enum { WIDE = 800, HIGH = 1600 };
struct ANativeWindow { uint32_t pixels[WIDE * HIGH]; int32_t format; };
static ANativeWindow window = {.format = WINDOW_FORMAT_RGB_565};

ANativeWindow *ANativeWindow_fromSurface(JNIEnv *env, jobject surface) { (void)env; (void)surface; return &window; }
void ANativeWindow_release(ANativeWindow *w) { (void)w; }
int32_t ANativeWindow_getWidth(ANativeWindow *w) { (void)w; return WIDE; }
int32_t ANativeWindow_getHeight(ANativeWindow *w) { (void)w; return HIGH; }
int32_t ANativeWindow_setBuffersGeometry(ANativeWindow *w, int32_t wide, int32_t high, int32_t format) { (void)wide; (void)high; w->format = format; return 0; }
int32_t ANativeWindow_unlockAndPost(ANativeWindow *w) { (void)w; return 0; }
int32_t ANativeWindow_lock(ANativeWindow *w, ANativeWindow_Buffer *out, ARect *dirty) {
    (void)dirty;
    *out = (ANativeWindow_Buffer){WIDE, HIGH, WIDE, w->format, w->pixels};
    return 0;
}

struct FloddGpu { int none; };
FloddGpu *flodd_gpu_prepare(void) { static FloddGpu gpu; return &gpu; }
bool flodd_gpu_window(FloddGpu *gpu, void *w) { (void)gpu; (void)w; return true; }
void flodd_gpu_ring(FloddGpu *gpu, const int32_t box[4], int32_t width) { (void)gpu; (void)box; (void)width; }
bool flodd_gpu_draw(FloddGpu *gpu, uint64_t app, int32_t w, int32_t h, const int32_t *part) { (void)gpu; (void)app; (void)w; (void)h; (void)part; return false; }
void flodd_gpu_show_at(FloddGpu *gpu, int64_t nanos) { (void)gpu; (void)nanos; }
int64_t flodd_gpu_busy(FloddGpu *gpu) { (void)gpu; return 0; }
int64_t flodd_gpu_work(FloddGpu *gpu) { (void)gpu; return 0; }
bool flodd_gpu_moves(FloddGpu *gpu, bool moves) { (void)gpu; (void)moves; return false; }
bool flodd_gpu_loads(FloddGpu *gpu, uint64_t app) { (void)gpu; (void)app; return false; }
// As EGL does, it gives the window back with the pixels that one has at first.
void flodd_gpu_close(FloddGpu *gpu) { if (gpu) window.format = WINDOW_FORMAT_RGB_565; }
bool flodd_gpu_load(FloddGpu *gpu, uint32_t order, const uint32_t *px, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner) {
    (void)gpu; (void)order; (void)px; (void)w; (void)h; (void)release; (void)owner;
    return false;
}

// How many colours the window shows, at most 9.
JNIEXPORT jint JNICALL Java_dev_flodd_WindowTest_colors(JNIEnv *env, jclass type) {
    (void)env; (void)type;
    uint32_t seen[9];
    int count = 0;
    for (size_t i = 0; i < WIDE * HIGH && count < 9; i++) {
        int k = 0;
        while (k < count && seen[k] != window.pixels[i]) k++;
        if (k == count) seen[count++] = window.pixels[i];
    }
    return count;
}
