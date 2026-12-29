// Stands in for host.c on a desktop JVM: only what the test of Reader.java needs.
#include <jni.h>
#include <stddef.h>
#include <stdint.h>

uint64_t fl_open(float w, float h, float scale, const uint8_t *regular, size_t regular_len, const uint8_t *bold, size_t bold_len);
uint32_t fl_frame(uint64_t app, double now, uint32_t *px, size_t len, int32_t *damage, size_t damage_len);
void fl_text(uint64_t app, const uint8_t *text, size_t len);

uint64_t flodd_app(jlong host) { return (uint64_t)host; }

JNIEXPORT jlong JNICALL Java_dev_flodd_ReaderTest_open(JNIEnv *env, jclass type, jfloat w, jfloat h, jfloat scale, jbyteArray regular, jbyteArray bold) {
    (void)type;
    jbyte *r = (*env)->GetByteArrayElements(env, regular, NULL), *b = (*env)->GetByteArrayElements(env, bold, NULL);
    uint64_t app = fl_open(w, h, scale, (uint8_t *)r, (size_t)(*env)->GetArrayLength(env, regular), (uint8_t *)b, (size_t)(*env)->GetArrayLength(env, bold));
    (*env)->ReleaseByteArrayElements(env, regular, r, JNI_ABORT);
    (*env)->ReleaseByteArrayElements(env, bold, b, JNI_ABORT);
    return (jlong)app;
}

JNIEXPORT jint JNICALL Java_dev_flodd_ReaderTest_draw(JNIEnv *env, jclass type, jlong app, jdouble now) {
    (void)env; (void)type;
    return (jint)fl_frame((uint64_t)app, now, NULL, 0, NULL, 0);
}

JNIEXPORT void JNICALL Java_dev_flodd_ReaderTest_type(JNIEnv *env, jclass type, jlong app, jbyteArray utf8) {
    (void)type;
    jbyte *t = (*env)->GetByteArrayElements(env, utf8, NULL);
    fl_text((uint64_t)app, (uint8_t *)t, (size_t)(*env)->GetArrayLength(env, utf8));
    (*env)->ReleaseByteArrayElements(env, utf8, t, JNI_ABORT);
}
