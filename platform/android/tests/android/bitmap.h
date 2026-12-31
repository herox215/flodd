// For window.c: a desktop has no pixels of a Bitmap.
#pragma once
#include <jni.h>
#include <stdint.h>
enum { ANDROID_BITMAP_RESULT_SUCCESS, ANDROID_BITMAP_FORMAT_RGBA_8888 };
typedef struct { uint32_t width, height, stride; int32_t format; } AndroidBitmapInfo;
static inline int AndroidBitmap_getInfo(JNIEnv *env, jobject bitmap, AndroidBitmapInfo *info) { (void)env; (void)bitmap; (void)info; return -1; }
static inline int AndroidBitmap_lockPixels(JNIEnv *env, jobject bitmap, void **pixels) { (void)env; (void)bitmap; (void)pixels; return -1; }
static inline int AndroidBitmap_unlockPixels(JNIEnv *env, jobject bitmap) { (void)env; (void)bitmap; return -1; }
