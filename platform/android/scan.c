// The native half of Scan.java. It runs on the thread of the camera; the reader shares nothing with the app.
#include <jni.h>
#include <stdint.h>

// platform/scan/embed_scan.blood
uint32_t fl_scan(const uint8_t *gray, size_t gray_len, uint32_t w, uint32_t h, uint8_t *out, size_t len);

JNIEXPORT jint JNICALL Java_dev_flodd_Scan_nativeScan(JNIEnv *env, jclass type, jobject gray, jint w, jint h, jobject out) {
    (void)type;
    return (jint)fl_scan((*env)->GetDirectBufferAddress(env, gray), (size_t)(*env)->GetDirectBufferCapacity(env, gray), (uint32_t)w, (uint32_t)h,
                         (*env)->GetDirectBufferAddress(env, out), (size_t)(*env)->GetDirectBufferCapacity(env, out));
}
