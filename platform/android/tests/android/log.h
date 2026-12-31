// For window.c: Android's log on a desktop.
#pragma once
#include <stdio.h>
enum { ANDROID_LOG_INFO, ANDROID_LOG_ERROR };
#define __android_log_print(kind, tag, ...) (fprintf(stderr, __VA_ARGS__), fputc('\n', stderr))
