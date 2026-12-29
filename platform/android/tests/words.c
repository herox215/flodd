// Drives the example `scripts` for the test of Words.java.
#include <jni.h>
#include <stddef.h>
#include <stdint.h>

uint64_t fl_open(float w, float h, float scale, const uint8_t *regular, size_t regular_len, const uint8_t *bold, size_t bold_len);
uint32_t fl_frame(uint64_t app, double now, uint32_t *px, size_t len, int32_t *damage, size_t damage_len);
uint32_t fl_event(uint64_t app, uint32_t kind, uint32_t id, float a, float b, float c, double time);
uint64_t fl_work(uint64_t app, uint8_t *out, size_t len);
uint32_t fl_answer(uint64_t app, uint32_t id, uint32_t code, const uint8_t *head, size_t head_len, const uint8_t *body, size_t body_len);

JNIEXPORT jlong JNICALL Java_dev_flodd_WordsTest_open(JNIEnv *env, jclass type, jfloat w, jfloat h, jfloat scale, jbyteArray regular, jbyteArray bold) {
    (void)type;
    jbyte *r = (*env)->GetByteArrayElements(env, regular, NULL), *b = (*env)->GetByteArrayElements(env, bold, NULL);
    uint64_t app = fl_open(w, h, scale, (uint8_t *)r, (size_t)(*env)->GetArrayLength(env, regular), (uint8_t *)b, (size_t)(*env)->GetArrayLength(env, bold));
    (*env)->ReleaseByteArrayElements(env, regular, r, JNI_ABORT);
    (*env)->ReleaseByteArrayElements(env, bold, b, JNI_ABORT);
    // The event SYSTEM_TEXT.
    fl_event(app, 11, 0, scale, 0, 0, 0);
    return (jlong)app;
}

JNIEXPORT jint JNICALL Java_dev_flodd_WordsTest_draw(JNIEnv *env, jclass type, jlong app, jintArray pixels) {
    (void)type;
    int32_t damage[4];
    jint *px = (*env)->GetIntArrayElements(env, pixels, NULL);
    uint32_t bits = fl_frame((uint64_t)app, 0, (uint32_t *)px, (size_t)(*env)->GetArrayLength(env, pixels), damage, 4);
    (*env)->ReleaseIntArrayElements(env, pixels, px, 0);
    return (jint)bits;
}

JNIEXPORT jbyteArray JNICALL Java_dev_flodd_WordsTest_order(JNIEnv *env, jclass type, jlong app) {
    (void)type;
    static uint8_t bytes[1 << 20];
    size_t need = (size_t)fl_work((uint64_t)app, bytes, sizeof bytes);
    if (!need || need > sizeof bytes) return NULL;
    jbyteArray out = (*env)->NewByteArray(env, (jsize)need);
    if (out) (*env)->SetByteArrayRegion(env, out, 0, (jsize)need, (jbyte *)bytes);
    return out;
}

JNIEXPORT jboolean JNICALL Java_dev_flodd_WordsTest_answer(JNIEnv *env, jclass type, jlong app, jint id, jbyteArray body) {
    (void)type;
    uint8_t none = 0;
    jbyte *b = (*env)->GetByteArrayElements(env, body, NULL);
    uint32_t known = fl_answer((uint64_t)app, (uint32_t)id, 0, &none, 0, (uint8_t *)b, (size_t)(*env)->GetArrayLength(env, body));
    (*env)->ReleaseByteArrayElements(env, body, b, JNI_ABORT);
    return known != 0;
}
