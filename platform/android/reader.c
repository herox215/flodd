// The native half of Reader.java. Everything runs on the main thread.
#include <jni.h>
#include <stdint.h>
#include <stddef.h>

// Exports of the app, see examples/tasks/embed.blood.
uint32_t fl_semantics(uint64_t app, uint32_t *words, size_t count, uint8_t *text, size_t bytes, uint32_t *info, size_t info_len);
uint32_t fl_action(uint64_t app, uint64_t id, uint32_t kind, float value);

// The app behind the number that FloddView holds, defined in host.c.
uint64_t flodd_app(jlong host);

// `words` and `text` are direct buffers.
JNIEXPORT jint JNICALL Java_dev_flodd_Reader_nativeRead(JNIEnv *env, jclass type, jlong host, jobject words, jobject text, jintArray info) {
    (void)type;
    uint32_t got[2] = {0, 0};
    uint32_t answer = fl_semantics(flodd_app(host), (*env)->GetDirectBufferAddress(env, words), (size_t)(*env)->GetDirectBufferCapacity(env, words) / 4,
                                   (*env)->GetDirectBufferAddress(env, text), (size_t)(*env)->GetDirectBufferCapacity(env, text), got, 2);
    (*env)->SetIntArrayRegion(env, info, 0, 2, (const jint *)got);
    return (jint)answer;
}

JNIEXPORT jint JNICALL Java_dev_flodd_Reader_nativeAct(JNIEnv *env, jclass type, jlong host, jlong id, jint kind, jfloat value) {
    (void)env; (void)type;
    return (jint)fl_action(flodd_app(host), (uint64_t)id, (uint32_t)kind, value);
}
