// Compares a space of the Metal renderer with that of the software renderer, as space.c does for OpenGL. For an effect say `effects`,
// -DEFFECT, -DSAMPLES=92 and -DPAUSE=40 in place of `space` and -DSPACE, and -framework ImageIO -framework CoreGraphics. For a space that an effect
// shows, these with -DSPACE, -DSAMPLES=-50 and -DROW=45. On a Mac:
//   out=out/gpu; mkdir -p $out; blood build space --release --emit staticlib -o $out/libspace.a; sh platform/gpu/shaders.sh $out
//   clang -fobjc-arc -O2 -Wall -Wextra -Werror -DSPACE -DRELOAD -I$out -Iplatform/gpu platform/gpu/tests/metal.m platform/gpu/metal.m \
//     platform/gpu/batch.c $out/libspace.a -framework Foundation -framework Metal -framework QuartzCore -o $out/metal
//   $out/metal assets/WorkSans.fonts [frame.ppm]
// And shadows, pictures and figures: the same with `fox` in place of `space`, and -DSPACE -DSURFACES -DSHADE -DFIGURES -DCROWDS -DPAUSE=0 -framework ImageIO
// -framework CoreGraphics. And a sky, a mirror, lamps and what glows: the same with `lake` in place of `space`, and -DSPACE -DSHADE -DSKY -DMIRRORS -DLAMPS -DBLOOM -DSPRAYS
// -DPAUSE=66. And looks, glass and mixed layers: the same with `design` in place of `space`, -DLOOKS -DBEHIND in place of -DSPACE (but still -DRELOAD), and the fonts that
// `tools/flodd letters design` names.
#import "flodd_gpu.h"
#import <Foundation/Foundation.h>
#import <QuartzCore/CAMetalLayer.h>
#include <stdlib.h>
#if defined(SURFACES) || defined(SAMPLES)
#import <ImageIO/ImageIO.h>
#endif

uint64_t fl_open(float w, float h, float scale, const uint8_t *fonts, size_t);
uint32_t fl_event(uint64_t, uint32_t kind, uint32_t id, float a, float b, float c, double t);
uint64_t fl_size(uint64_t);
uint32_t fl_frame(uint64_t, double now, uint32_t *px, size_t, int32_t *damage, size_t);

#ifndef PAUSE
#define PAUSE -50
#endif
#ifndef ROW
#define ROW 102
#endif

enum { DOWN = 1, UP = 3, WHEEL = 5, W = 390, H = 720 };
#if defined(SPACE) && defined(SAMPLES)
enum { FEW = 500 }; // see space.c
#else
enum { FEW = 1000 };
#endif
#ifdef LOOKS
enum { NEAR = 3 }; // see look.c
#elif defined SURFACES || defined MIRRORS || defined SPACE && defined SAMPLES
enum { NEAR = 4 }; // see run.sh
#else
enum { NEAR = 1 };
#endif

#if defined(SURFACES) || defined(SAMPLES)
uint32_t fl_picture(uint64_t, const uint8_t *name, size_t, const uint8_t *, size_t);
uint64_t fl_work(uint64_t, uint8_t *, size_t);
uint64_t fl_file(uint64_t, uint32_t id, uint8_t *, size_t);
uint32_t fl_pixels(uint64_t, uint32_t id, const uint32_t *, size_t);

static bool add(uint64_t app, NSString *name) {
    NSData *file = [NSData dataWithContentsOfFile:[@"assets/" stringByAppendingString:name]];
    return file && fl_picture(app, (const uint8_t *)name.UTF8String, name.length, file.bytes, file.length);
}

// Reads the pictures that `app` waits for, as platform/apple/work.m does.
static bool pictures(uint64_t app) {
    static uint8_t order[1 << 16];
    while (fl_work(app, order, sizeof order)) {
        uint32_t w[9];
        memcpy(w, order, sizeof w);
        if (w[0] != 7) continue;
        NSMutableData *file = [NSMutableData dataWithLength:fl_file(app, w[1], order, 0)], *pixels = [NSMutableData dataWithLength:(size_t)w[6] * w[7] * 4];
        fl_file(app, w[1], file.mutableBytes, file.length);
        CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)file, NULL);
        CGImageRef image = CGImageSourceCreateImageAtIndex(source, 0, NULL);
        CGColorSpaceRef color = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        CGContextRef pen = CGBitmapContextCreate(pixels.mutableBytes, w[6], w[7], 8, w[6] * 4, color, (CGBitmapInfo)kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
        CGContextDrawImage(pen, CGRectMake(0, 0, w[6], w[7]), image);
        const bool ok = image && pen && fl_pixels(app, w[1], pixels.bytes, (size_t)w[6] * w[7]);
        CGContextRelease(pen);
        CGColorSpaceRelease(color);
        CGImageRelease(image);
        CFRelease(source);
        if (!ok) return false;
    }
    return true;
}
#endif

static bool still(NSData *fonts, float scale, const char *picture) {
    const uint64_t app = fl_open(W, H, scale, fonts.bytes, fonts.length), twin = fl_open(W, H, scale, fonts.bytes, fonts.length), size = fl_size(app);
    const int32_t w = (int32_t)(size >> 32), h = (int32_t)size;
    const size_t count = (size_t)w * (size_t)h;
    CAMetalLayer *layer = [CAMetalLayer layer];
    layer.opaque = YES;
    FloddGpu *gpu = flodd_gpu_open((__bridge void *)layer);
    uint32_t *soft = calloc(count, 4);
    uint8_t *hard = NULL;
    if (!app || !twin || !gpu || !soft) { puts("it does not open"); return false; }
#ifdef SAMPLES
    for (int i = 0; i < 2; i++) if (!add(i ? app : twin, @"valley.jpg")) { puts("no pictures"); return false; }
#endif
#ifdef SURFACES
    for (int i = 0; i < 2; i++) if (!add(i ? app : twin, @"meadow.jpg") || !add(i ? app : twin, @"fox.png")) { puts("no pictures"); return false; }
#endif
    int32_t damage[4];
    double now = 0;
    int frames = 0;
    for (int i = 0; i < 200; i++, now += 16) {
        if (i == 30) for (int k = 0; k < 2; k++) { // Pause
            fl_event(k ? twin : app, DOWN, 0, W / 2 + PAUSE, H - 45, 0, now);
            fl_event(k ? twin : app, UP, 0, W / 2 + PAUSE, H - 45, 0, now);
        }
#ifdef SAMPLES // the button that shows an effect over a photo or a space
        if (i == 60) for (int k = 0; k < 2; k++) {
            fl_event(k ? twin : app, DOWN, 0, W / 2 + SAMPLES, H - ROW, 0, now);
            fl_event(k ? twin : app, UP, 0, W / 2 + SAMPLES, H - ROW, 0, now);
        }
#endif
#ifdef LOOKS
        // The glass and the mixed layers are at the end of the page.
        if (i == 100) for (int k = 0; k < 2; k++) fl_event(k ? twin : app, WHEEL, 0, 200, 400, 600, now);
#endif
#if defined(SURFACES) || defined(SAMPLES)
        if (!pictures(app) || !pictures(twin)) { puts("a picture is broken"); return false; }
#endif
        const uint32_t bits = fl_frame(app, now, soft, count, damage, 4);
        if (fl_frame(twin, now, NULL, 0, damage, 4) != bits) { puts("the two differ"); return false; }
        if (!(bits & 1)) continue;
        frames++;
        free(hard);
        hard = flodd_gpu_pixels(gpu, twin, w, h);
        if (!hard) { puts("Metal could not draw a frame"); return false; }
    }
    size_t off = 0;
    int worst = 0;
    for (size_t i = 0; i < count; i++) {
        const uint8_t *a = (const uint8_t *)(soft + i), b[3] = {hard[i * 4 + 2], hard[i * 4 + 1], hard[i * 4]};
        int most = 0;
        for (int c = 0; c < 3; c++) most = MAX(most, abs(a[c] - b[c]));
        off += most > NEAR;
        worst = MAX(worst, most);
    }
    printf("at scale %.2f: %d x %d, %d frames, in the last %zu pixels off by more than %d, at most %d\n", scale, w, h, frames, off, NEAR, worst);
    FILE *f = picture ? fopen(picture, "wb") : NULL;
    if (f) {
        fprintf(f, "P6 %d %d 255\n", w, h);
        for (size_t i = 0; i < count; i++) fwrite((const uint8_t[]){hard[i * 4 + 2], hard[i * 4 + 1], hard[i * 4]}, 1, 3, f);
        fclose(f);
    }
    flodd_gpu_close(gpu);
    free(soft);
    free(hard);
    return off < count / FEW;
}

int main(int argc, char **argv) {
    @autoreleasepool {
        NSData *fonts = argc > 1 ? [NSData dataWithContentsOfFile:@(argv[1])] : nil;
        if (!fonts) return 2;
        bool ok = still(fonts, 1, NULL);
#ifdef SAMPLES
        const float fine = 1.2f; // where the software renderer still has a pixel for each one of the screen
#else
        const float fine = 2;
#endif
        ok &= still(fonts, fine, argc > 2 ? argv[2] : NULL);
        puts(ok ? "ok" : "FAILED");
        return !ok;
    }
}
