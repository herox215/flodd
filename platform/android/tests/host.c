// Stands in for host.c on a desktop JVM: only what the test of Reader.java needs.
#include <jni.h>
#include <stddef.h>
#include <stdint.h>
#include "../../numbers.h"

uint64_t fl_open(float w, float h, float scale, const uint8_t *fonts, size_t fonts_len);
uint32_t fl_frame(uint64_t app, double now, uint32_t *px, size_t len, int32_t *damage, size_t damage_len);
void fl_text(uint64_t app, const uint8_t *text, size_t len);

uint64_t fl_field(uint64_t app, uint8_t *out, size_t len, int32_t *at, size_t at_len);
uint32_t fl_edit(uint64_t app, const uint8_t *text, size_t len, const int32_t *at, size_t at_len);
uint32_t fl_event(uint64_t app, uint32_t kind, uint32_t id, float a, float b, float c, double time);
uint64_t fl_copied(uint64_t app, uint8_t *out, size_t len);

uint64_t flodd_app(jlong host) { return (uint64_t)host; }

JNIEXPORT jlong JNICALL Java_dev_flodd_Reading_open(JNIEnv *env, jclass type, jfloat w, jfloat h, jfloat scale, jbyteArray fonts) {
    (void)type;
    jbyte *bytes = (*env)->GetByteArrayElements(env, fonts, NULL);
    uint64_t app = fl_open(w, h, scale, (uint8_t *)bytes, (size_t)(*env)->GetArrayLength(env, fonts));
    (*env)->ReleaseByteArrayElements(env, fonts, bytes, JNI_ABORT);
    return (jlong)app;
}

JNIEXPORT jint JNICALL Java_dev_flodd_Reading_draw(JNIEnv *env, jclass type, jlong app, jdouble now) {
    (void)env; (void)type;
    return (jint)fl_frame((uint64_t)app, now, NULL, 0, NULL, 0);
}

JNIEXPORT void JNICALL Java_dev_flodd_Reading_type(JNIEnv *env, jclass type, jlong app, jbyteArray utf8) {
    (void)type;
    jbyte *t = (*env)->GetByteArrayElements(env, utf8, NULL);
    fl_text((uint64_t)app, (uint8_t *)t, (size_t)(*env)->GetArrayLength(env, utf8));
    (*env)->ReleaseByteArrayElements(env, utf8, t, JNI_ABORT);
}

// The ends of the selection and the number of the field.
JNIEXPORT void JNICALL Java_dev_flodd_Reading_field(JNIEnv *env, jclass type, jlong app, jintArray out) {
    (void)type;
    int32_t at[10] = {0};
    fl_field((uint64_t)app, NULL, 0, at, 10);
    (*env)->SetIntArrayRegion(env, out, 0, 10, at);
}

JNIEXPORT void JNICALL Java_dev_flodd_Reading_edit(JNIEnv *env, jclass type, jlong app, jbyteArray utf8, jintArray numbers) {
    (void)type;
    jint at[7];
    (*env)->GetIntArrayRegion(env, numbers, 0, 7, at);
    jbyte *t = (*env)->GetByteArrayElements(env, utf8, NULL);
    fl_edit((uint64_t)app, (uint8_t *)t, (size_t)(*env)->GetArrayLength(env, utf8), at, 7);
    (*env)->ReleaseByteArrayElements(env, utf8, t, JNI_ABORT);
}

// The event KEY.
JNIEXPORT jint JNICALL Java_dev_flodd_Reading_key(JNIEnv *env, jclass type, jlong app, jint key) {
    (void)env; (void)type;
    return (jint)fl_event((uint64_t)app, EVENT_KEY, 0, (float)key, 0, 0, 0);
}

JNIEXPORT jstring JNICALL Java_dev_flodd_Reading_copied(JNIEnv *env, jclass type, jlong app) {
    (void)type;
    char text[256] = {0};
    fl_copied((uint64_t)app, (uint8_t *)text, sizeof text - 1);
    return (*env)->NewStringUTF(env, text);
}
