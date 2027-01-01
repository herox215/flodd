// The native half of Core.java: puts the app's frames on the window. The GPU draws them; if
// it can't, the core draws into our pixel buffer and we copy the damage.
// Everything runs on the main thread.
#include "../flodd_core.h"
#include "flodd_gpu.h"
#include <android/log.h>
#include <android/native_window_jni.h>
#include <jni.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdlib.h>
#include <string.h>
#ifdef MATTER
#include "../matter/crew.h"
#endif

#define LOG(...) __android_log_print(ANDROID_LOG_ERROR, "Flodd", __VA_ARGS__)
#define JAVA(result, name) JNIEXPORT result JNICALL Java_dev_flodd_Core_##name

// The graphics driver starts here, which takes longer than everything else at the start.
static pthread_t starter;
static bool starting;

typedef struct {
    uint64_t core;
    ANativeWindow *window;
    int32_t window_w, window_h; // when it came
    FloddGpu *gpu;  // NULL: pixels from the CPU
    uint32_t *pixels; // only without `gpu`
    int32_t width, height;
    float w, h, scale; // as last told to the core
    int32_t ring[4], line; // what a screen reader reads: left, top, right, bottom, and how thick the frame is
    bool repaint;      // the window is new or missed a frame: show everything
} Host;

// For jobs.c and reader.c, which hold the same number as FloddView.
uint64_t flodd_app(jlong raw) { return ((Host *)(intptr_t)raw)->core; }

// For jobs.c: the pixels of a DECODE order, see flodd_gpu_load.
bool flodd_load(jlong raw, uint32_t order, const uint32_t *pixels, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner) {
    FloddGpu *gpu = ((Host *)(intptr_t)raw)->gpu;
    return gpu && flodd_gpu_load(gpu, order, pixels, w, h, release, owner);
}

static void check(const char *call) {
    if (blood_last_trap_code()) LOG("%s: %s", call, blood_last_trap_msg());
}

static bool allocate(Host *h) {
    uint64_t size = fl_size(h->core);
    check("fl_size");
    free(h->pixels);
    h->width = (int32_t)(size >> 32);
    h->height = (int32_t)(uint32_t)size;
    h->pixels = calloc((size_t)h->width * h->height, 4);
    if (!h->pixels) LOG("no memory for %d x %d pixels", h->width, h->height);
    return h->pixels != NULL;
}

// Makes the core draw everything again, into a buffer of our own.
static bool use_cpu(Host *h) {
    // A window that EGL had forgets the size of its pixels, and would get half of the memory that `show` fills.
    ANativeWindow_setBuffersGeometry(h->window, 0, 0, WINDOW_FORMAT_RGBA_8888);
    fl_event(h->core, EVENT_RESIZE, 0, h->w, h->h, h->scale, 0);
    check("fl_event");
    return allocate(h);
}

static void drop_gpu(Host *h) {
    flodd_gpu_close(h->gpu);
    h->gpu = NULL;
}

static void leave_window(Host *h) {
    if (h->gpu) flodd_gpu_window(h->gpu, NULL);
    if (h->window) ANativeWindow_release(h->window);
    h->window = NULL;
}

static int32_t min(int32_t a, int32_t b) { return a < b ? a : b; }
static int32_t max(int32_t a, int32_t b) { return a > b ? a : b; }

// Android may enlarge `dirty`, so rows come from our own complete picture.
static void show(Host *h, ARect dirty) {
    ANativeWindow_Buffer out;
    if (ANativeWindow_lock(h->window, &out, &dirty) != 0) { h->repaint = true; return; }
    if (out.format != WINDOW_FORMAT_RGBA_8888 && out.format != WINDOW_FORMAT_RGBX_8888) { LOG("the window has pixels of another size: %d", out.format); ANativeWindow_unlockAndPost(h->window); return; }
    int32_t left = dirty.left > 0 ? dirty.left : 0, right = min(dirty.right, min(h->width, out.width));
    int32_t top = dirty.top > 0 ? dirty.top : 0, bottom = min(dirty.bottom, min(h->height, out.height));
    for (int32_t y = top; y < bottom && left < right; y++)
        memcpy((uint32_t *)out.bits + (size_t)y * out.stride + left, h->pixels + (size_t)y * h->width + left, (size_t)(right - left) * 4);
    const int32_t *r = h->ring;
    for (int32_t y = max(top, r[1]); h->line > 0 && y < min(bottom, r[3]); y++) {
        uint32_t *row = (uint32_t *)out.bits + (size_t)y * out.stride;
        bool edge = y < r[1] + h->line || y >= r[3] - h->line;
        for (int32_t x = max(left, r[0]); x < min(right, r[2]); x++)
            if (edge || x < r[0] + h->line || x >= r[2] - h->line) row[x] = 0xffe8731a;
    }
    ANativeWindow_unlockAndPost(h->window);
}

static void *start_gpu(void *unused) {
    (void)unused;
    return flodd_gpu_prepare();
}

// An activity that never got a window leaves its driver to the next one.
JAVA(void, prepare)(JNIEnv *env, jclass type) {
    (void)env; (void)type;
    if (!starting) starting = pthread_create(&starter, NULL, start_gpu, NULL) == 0;
}

static FloddGpu *new_gpu(void) {
    if (!starting) return flodd_gpu_prepare();
    void *gpu = NULL;
    starting = pthread_join(starter, &gpu) != 0;
    return gpu;
}

// The memory is needed elsewhere. The next window makes the core send everything again.
JAVA(void, forget)(JNIEnv *env, jclass type, jlong raw) {
    (void)env; (void)type;
    Host *h = (Host *)(intptr_t)raw;
    if (!h->window) drop_gpu(h);
}

// Marks what a screen reader reads, `line` pixels thick. The system draws no such mark in a window that is the app's own.
JAVA(void, ring)(JNIEnv *env, jclass type, jlong raw, jint left, jint top, jint right, jint bottom, jint line) {
    (void)env; (void)type;
    Host *h = (Host *)(intptr_t)raw;
    memcpy(h->ring, (int32_t[4]){left, top, right, bottom}, sizeof h->ring);
    h->line = line;
    h->repaint = true;
}

JAVA(jlong, open)(JNIEnv *env, jclass type, jbyteArray fonts, jfloat w, jfloat h, jfloat scale) {
    (void)type;
    Host *host = calloc(1, sizeof *host);
    if (!host) return 0;
    jbyte *bytes = (*env)->GetByteArrayElements(env, fonts, NULL);
#ifdef PLAIN_FONTS
    if (bytes) host->core = fl_open_plain(w, h, scale, (uint8_t *)bytes, (size_t)(*env)->GetArrayLength(env, fonts));
#else
    if (bytes) host->core = fl_open(w, h, scale, (uint8_t *)bytes, (size_t)(*env)->GetArrayLength(env, fonts));
#endif
    check("fl_open");
    if (bytes) (*env)->ReleaseByteArrayElements(env, fonts, bytes, JNI_ABORT);
    if (!host->core) { LOG("the app did not open"); free(host); return 0; }
    host->w = w;
    host->h = h;
    host->scale = scale;
    return (jlong)(intptr_t)host;
}

JAVA(void, close)(JNIEnv *env, jclass type, jlong raw) {
    (void)env; (void)type;
    Host *h = (Host *)(intptr_t)raw;
    leave_window(h);
    drop_gpu(h);
    fl_close(h->core);
    free(h->pixels);
    free(h);
}

// `surface` is null when the window goes away. `gpu` is false to test the CPU path.
JAVA(void, surface)(JNIEnv *env, jclass type, jlong raw, jobject surface, jboolean gpu) {
    (void)type;
    Host *h = (Host *)(intptr_t)raw;
    ANativeWindow *window = surface ? ANativeWindow_fromSurface(env, surface) : NULL;
    int32_t w = window ? ANativeWindow_getWidth(window) : 0, high = window ? ANativeWindow_getHeight(window) : 0;
    // Android tells of the same one again, for example with another frame rate. With another size it needs new buffers.
    if (window && window == h->window && w == h->window_w && high == h->window_h) {
        ANativeWindow_release(window);
        h->repaint = true;
        return;
    }
    leave_window(h);
    if (!surface) return;
    h->window = window;
    h->window_w = w;
    h->window_h = high;
    if (!h->window) { LOG("the surface has no window"); return; }
    h->repaint = true;
    if (gpu && !h->gpu) h->gpu = new_gpu();
    if (!gpu || !flodd_gpu_window(h->gpu, h->window)) drop_gpu(h);
    __android_log_print(ANDROID_LOG_INFO, "Flodd", "renderer: %s", h->gpu ? "GPU" : "CPU");
    if (!h->gpu) use_cpu(h);
}

JAVA(jint, event)(JNIEnv *env, jclass type, jlong raw, jint kind, jint id, jfloat a, jfloat b, jfloat c, jdouble time) {
    (void)env; (void)type;
    Host *h = (Host *)(intptr_t)raw;
    uint32_t bits = fl_event(h->core, (uint32_t)kind, (uint32_t)id, a, b, c, time);
    check("fl_event");
    if (kind == EVENT_RESIZE) {
        h->w = a;
        h->h = b;
        h->scale = c;
        h->repaint = true;
        if (!h->gpu) allocate(h);
    }
    return (jint)bits;
}

// The bytes of a Java array, until give_back.
typedef struct { jbyteArray array; jbyte *bytes; size_t len; } Bytes;

static Bytes borrow(JNIEnv *env, jbyteArray array) {
    return (Bytes){array, (*env)->GetByteArrayElements(env, array, NULL), (size_t)(*env)->GetArrayLength(env, array)};
}
static void give_back(JNIEnv *env, Bytes b) {
    if (b.bytes) (*env)->ReleaseByteArrayElements(env, b.array, b.bytes, JNI_ABORT);
}

JAVA(jboolean, picture)(JNIEnv *env, jclass type, jlong raw, jbyteArray name, jbyteArray picture) {
    (void)type;
    Bytes n = borrow(env, name), p = borrow(env, picture);
    bool known = n.bytes && p.bytes && fl_picture(((Host *)(intptr_t)raw)->core, (uint8_t *)n.bytes, n.len, (uint8_t *)p.bytes, p.len);
    check("fl_picture");
    give_back(env, n);
    give_back(env, p);
    return known;
}

JAVA(void, edit)(JNIEnv *env, jclass type, jlong raw, jbyteArray utf8, jintArray numbers) {
    (void)type;
    jint at[FL_EDIT];
    (*env)->GetIntArrayRegion(env, numbers, 0, FL_EDIT, at);
    Bytes text = borrow(env, utf8);
    if (text.bytes) fl_edit(((Host *)(intptr_t)raw)->core, (uint8_t *)text.bytes, text.len, at, FL_EDIT);
    check("fl_edit");
    give_back(env, text);
}

// Reads the field with `at`, the copied text without.
static jbyteArray read_text(JNIEnv *env, uint64_t core, int32_t *at) {
    uint8_t small[1024], *text = small;
    uint64_t cap = sizeof small, len;
    while ((len = at ? fl_field(core, text, cap, at, FL_FIELD) : fl_copied(core, text, cap)) > cap) {
        if (text != small) free(text);
        cap = len;
        text = malloc(cap);
        if (!text) { LOG("no memory for a text"); return NULL; }
    }
    check(at ? "fl_field" : "fl_copied");
    jbyteArray out = (*env)->NewByteArray(env, (jsize)len);
    if (out) (*env)->SetByteArrayRegion(env, out, 0, (jsize)len, (jbyte *)text);
    if (text != small) free(text);
    return out;
}

JAVA(jbyteArray, field)(JNIEnv *env, jclass type, jlong raw, jintArray numbers) {
    (void)type;
    int32_t at[FL_FIELD] = {0};
    jbyteArray text = read_text(env, ((Host *)(intptr_t)raw)->core, at);
    if (text) (*env)->SetIntArrayRegion(env, numbers, 0, FL_FIELD, at);
    return text;
}

JAVA(jbyteArray, copied)(JNIEnv *env, jclass type, jlong raw) {
    (void)type;
    return read_text(env, ((Host *)(intptr_t)raw)->core, NULL);
}

JAVA(jlong, busy)(JNIEnv *env, jclass type, jlong raw) {
    (void)env; (void)type;
    Host *h = (Host *)(intptr_t)raw;
    return h->gpu ? flodd_gpu_busy(h->gpu) : 0;
}

#ifdef CALL
JAVA(jlong, work)(JNIEnv *env, jclass type, jlong raw) {
    (void)env; (void)type;
    Host *h = (Host *)(intptr_t)raw;
    return h->gpu ? flodd_gpu_work(h->gpu) : 0;
}
#endif

// Answers the frame's bits; ANIMATING also when this frame has to be tried again. `show_at` is when it
// shall be on the screen, 0 for as soon as possible. `again` shows the last picture if nothing changed.
JAVA(jint, frame)(JNIEnv *env, jclass type, jlong raw, jdouble now, jlong show_at, jboolean again) {
    (void)env; (void)type;
    Host *h = (Host *)(intptr_t)raw;
    if (!h->window) return 0;
    if (h->gpu) {
#ifdef MATTER
        const int64_t start = hint_now();
#endif
        bool loads = flodd_gpu_loads(h->gpu, h->core);
        int32_t part[4] = {0};
        uint32_t bits = fl_frame(h->core, now, NULL, 0, part, 4) | (loads ? FRAME_ANIMATING : 0);
        check("fl_frame");
        if (bits & FRAME_AGAIN) return (jint)bits;
#ifdef SPACE
        const bool coarse = flodd_gpu_moves(h->gpu, bits & FRAME_ANIMATING);
#else
        const bool coarse = false;
#endif
        if (!h->repaint && !(bits & FRAME_CHANGED) && !again && !coarse) return (jint)bits;
        flodd_gpu_ring(h->gpu, h->ring, h->line);
        if (show_at) flodd_gpu_show_at(h->gpu, show_at);
        h->repaint = !flodd_gpu_draw(h->gpu, h->core, ANativeWindow_getWidth(h->window), ANativeWindow_getHeight(h->window), h->repaint || coarse ? NULL : part);
#ifdef MATTER
        crew_drew(start);
#endif
        if (!h->repaint) return (jint)bits;
        LOG("the GPU failed, going on with the CPU");
        drop_gpu(h);
        use_cpu(h);
        return (jint)(bits | FRAME_ANIMATING);
    }
    if (!h->pixels) return 0;
    int32_t at[4] = {0};
    uint32_t bits = fl_frame(h->core, now, h->pixels, (size_t)h->width * h->height, at, 4);
    check("fl_frame");
    if (bits & FRAME_AGAIN) return (jint)bits;
    if (h->repaint) {
        h->repaint = false;
        show(h, (ARect){0, 0, h->width, h->height});
    } else if (bits & FRAME_CHANGED && at[2] > 0 && at[3] > 0) {
        show(h, (ARect){at[0], at[1], at[0] + at[2], at[1] + at[3]});
    }
    return (jint)(h->repaint ? bits | FRAME_ANIMATING : bits);
}
