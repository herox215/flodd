// The native half of Jobs.java. It runs on the main thread.
#include <android/bitmap.h>
#include <jni.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>

// Exports of the app, see examples/tasks/embed.blood.
uint64_t fl_work(uint64_t app, uint8_t *out, size_t len);
uint32_t fl_answer(uint64_t app, uint32_t id, uint32_t code, const uint8_t *head, size_t head_len, const uint8_t *body, size_t body_len);
uint64_t fl_file(uint64_t app, uint32_t id, uint8_t *out, size_t len);
uint32_t fl_pixels(uint64_t app, uint32_t id, const uint32_t *px, size_t count);
uint32_t fl_svg(const uint8_t *file, size_t len, uint32_t w, uint32_t *px, size_t count);

// The app behind the number that FloddView holds, defined in host.c.
uint64_t flodd_app(jlong host);
bool flodd_load(jlong host, uint32_t order, const uint32_t *pixels, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner);

JNIEXPORT jbyteArray JNICALL Java_dev_flodd_Jobs_nativeOrder(JNIEnv *env, jclass type, jlong host) {
    (void)type;
    uint64_t app = flodd_app(host);
    uint8_t few[1024], *bytes = few;
    size_t need = (size_t)fl_work(app, few, sizeof few);
    if (!need) return NULL;
    if (need > sizeof few) {
        // The order did not fit and still waits.
        bytes = malloc(need);
        if (!bytes || fl_work(app, bytes, need) != need) { free(bytes); return NULL; }
    }
    jbyteArray out = (*env)->NewByteArray(env, (jsize)need);
    if (out) (*env)->SetByteArrayRegion(env, out, 0, (jsize)need, (const jbyte *)bytes);
    if (bytes != few) free(bytes);
    return out;
}

JNIEXPORT jboolean JNICALL Java_dev_flodd_Jobs_nativeAnswer(JNIEnv *env, jclass type, jlong host, jint id, jint code, jbyteArray head, jbyteArray body) {
    (void)type;
    jbyte *h = (*env)->GetByteArrayElements(env, head, NULL), *b = (*env)->GetByteArrayElements(env, body, NULL);
    uint32_t known = 0;
    if (h && b)
        known = fl_answer(flodd_app(host), (uint32_t)id, (uint32_t)code, (uint8_t *)h, (size_t)(*env)->GetArrayLength(env, head),
                          (uint8_t *)b, (size_t)(*env)->GetArrayLength(env, body));
    if (h) (*env)->ReleaseByteArrayElements(env, head, h, JNI_ABORT);
    if (b) (*env)->ReleaseByteArrayElements(env, body, b, JNI_ABORT);
    return known != 0;
}

JNIEXPORT jint JNICALL Java_dev_flodd_Jobs_nativeFile(JNIEnv *env, jclass type, jlong host, jint id, jobject out) {
    (void)type;
    uint8_t none, *to = out ? (*env)->GetDirectBufferAddress(env, out) : &none;
    size_t room = out ? (size_t)(*env)->GetDirectBufferCapacity(env, out) : 0;
    return (jint)fl_file(flodd_app(host), (uint32_t)id, to, room);
}

static JavaVM *java;

// Frees the pixels at once. Java alone would do it some time after it noticed that nobody needs them.
static void release(void *bitmap) {
    JNIEnv *env;
    if ((*java)->GetEnv(java, (void **)&env, JNI_VERSION_1_6) != JNI_OK) return;
    AndroidBitmap_unlockPixels(env, bitmap);
    jmethodID recycle = (*env)->GetMethodID(env, (*env)->GetObjectClass(env, bitmap), "recycle", "()V");
    (*env)->CallVoidMethod(env, bitmap, recycle);
    (*env)->DeleteGlobalRef(env, bitmap);
}

// The pixels of `bitmap` without gaps between the rows, which stay until AndroidBitmap_unlockPixels. NULL: it is not as ordered.
static uint32_t *pixels_of(JNIEnv *env, jobject bitmap, jint w, jint h) {
    AndroidBitmapInfo is;
    void *px = NULL;
    if (AndroidBitmap_getInfo(env, bitmap, &is) != ANDROID_BITMAP_RESULT_SUCCESS || is.format != ANDROID_BITMAP_FORMAT_RGBA_8888) return NULL;
    if (is.width != (uint32_t)w || is.height != (uint32_t)h || is.stride != is.width * 4) return NULL;
    return AndroidBitmap_lockPixels(env, bitmap, &px) == ANDROID_BITMAP_RESULT_SUCCESS ? px : NULL;
}

// Not on the main thread. The core draws the file into the bitmap, see packages/flodd/extras/svg/svg.blood.
JNIEXPORT jboolean JNICALL Java_dev_flodd_Jobs_nativeDrawing(JNIEnv *env, jclass type, jobject file, jobject bitmap, jint w, jint h) {
    (void)type;
    uint32_t *px = pixels_of(env, bitmap, w, h);
    if (!px) return false;
    bool drawn = fl_svg((*env)->GetDirectBufferAddress(env, file), (size_t)(*env)->GetDirectBufferCapacity(env, file), (uint32_t)w, px, (size_t)w * (size_t)h);
    AndroidBitmap_unlockPixels(env, bitmap);
    return drawn;
}

// Without `bitmap` the file could not be decoded.
JNIEXPORT jboolean JNICALL Java_dev_flodd_Jobs_nativePixels(JNIEnv *env, jclass type, jlong host, jint id, jobject bitmap, jint w, jint h, jboolean own) {
    (void)type;
    jobject owner = bitmap ? (*env)->NewGlobalRef(env, bitmap) : NULL;
    uint32_t *px = owner ? pixels_of(env, owner, w, h) : NULL;
    if (!px) {
        if (owner) (*env)->DeleteGlobalRef(env, owner);
        return fl_pixels(flodd_app(host), (uint32_t)id, &(uint32_t){0}, 0) != 0;
    }
    if (!java) (*env)->GetJavaVM(env, &java);
    if (!own && flodd_load(host, (uint32_t)id, px, (uint32_t)w, (uint32_t)h, release, owner)) return true;
    bool news = fl_pixels(flodd_app(host), (uint32_t)id, px, (size_t)w * (size_t)h) != 0;
    release(owner);
    return news;
}
