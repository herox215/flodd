// The native half of the order COMPUTE in Jobs.java. It runs on a thread for each task, which shares nothing with the app.
#include <jni.h>
#include <stdint.h>

// platform/compute/embed_compute.blood
uint64_t fl_compute(const uint8_t *task, size_t len);
uint64_t fl_computed(uint64_t found, uint8_t *out, size_t len);

JNIEXPORT jbyteArray JNICALL Java_dev_flodd_Jobs_nativeCompute(JNIEnv *env, jclass type, jbyteArray task) {
    (void)type;
    jbyte *from = (*env)->GetByteArrayElements(env, task, NULL);
    if (!from) return NULL;
    uint64_t found = fl_compute((uint8_t *)from, (size_t)(*env)->GetArrayLength(env, task));
    (*env)->ReleaseByteArrayElements(env, task, from, JNI_ABORT);
    if (!found) return NULL;
    jbyteArray out = (*env)->NewByteArray(env, (jsize)fl_computed(found, NULL, 0));
    jbyte *to = out ? (*env)->GetByteArrayElements(env, out, NULL) : NULL;
    if (!to) return NULL;
    fl_computed(found, (uint8_t *)to, (size_t)(*env)->GetArrayLength(env, out));
    (*env)->ReleaseByteArrayElements(env, out, to, 0);
    return out;
}
