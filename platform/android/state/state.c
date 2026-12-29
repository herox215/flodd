// The native half of StateApp.java. It runs on the main thread.
#include <jni.h>
#include <stdint.h>
#include <stdlib.h>

// Exports of platform/state/embed_state.blood.
uint64_t fl_snapshot(uint64_t app, const uint8_t *given, size_t given_len, uint8_t *out, size_t len);
uint32_t fl_restore(uint64_t app, const uint8_t *bytes, size_t len);

// The app behind the number that FloddView holds, defined in host.c.
uint64_t flodd_app(jlong host);

JNIEXPORT jbyteArray JNICALL Java_dev_flodd_StateApp_nativeSnapshot(JNIEnv *env, jclass type, jlong host, jbyteArray pictures) {
    (void)type;
    size_t names_len = (size_t)(*env)->GetArrayLength(env, pictures);
    jbyte *names = (*env)->GetByteArrayElements(env, pictures, NULL);
    if (!names) return NULL;
    uint8_t none;
    uint64_t app = flodd_app(host);
    size_t need = (size_t)fl_snapshot(app, (uint8_t *)names, names_len, &none, 0);
    uint8_t *bytes = need ? malloc(need) : NULL;
    jbyteArray out = NULL;
    if (bytes && fl_snapshot(app, (uint8_t *)names, names_len, bytes, need) == need) out = (*env)->NewByteArray(env, (jsize)need);
    if (out) (*env)->SetByteArrayRegion(env, out, 0, (jsize)need, (jbyte *)bytes);
    free(bytes);
    (*env)->ReleaseByteArrayElements(env, pictures, names, JNI_ABORT);
    return out;
}

JNIEXPORT jboolean JNICALL Java_dev_flodd_StateApp_nativeRestore(JNIEnv *env, jclass type, jlong host, jbyteArray state) {
    (void)type;
    jbyte *bytes = (*env)->GetByteArrayElements(env, state, NULL);
    if (!bytes) return 0;
    uint32_t known = fl_restore(flodd_app(host), (uint8_t *)bytes, (size_t)(*env)->GetArrayLength(env, state));
    (*env)->ReleaseByteArrayElements(env, state, bytes, JNI_ABORT);
    return known != 0;
}
