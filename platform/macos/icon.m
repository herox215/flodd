// Runs during the build: makes a folder of icons for iconutil from one square picture, in the shape that macOS gives its icons.
//   icon PICTURE FOLDER.iconset
#import <Cocoa/Cocoa.h>

int main(int count, char **words) {
    @autoreleasepool {
        NSImage *picture = count == 3 ? [[NSImage alloc] initWithContentsOfFile:@(words[1])] : nil;
        if (!picture) { fputs("icon PICTURE FOLDER.iconset\n", stderr); return 1; }
        for (int points = 16; points <= 512; points *= 2) for (int dense = 1; dense <= 2; dense++) {
            if (points == 64) continue; // there is none
            int side = points * dense;
            NSBitmapImageRep *sheet = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:side pixelsHigh:side bitsPerSample:8 samplesPerPixel:4
                                                                                hasAlpha:YES isPlanar:NO colorSpaceName:NSCalibratedRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
            NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithBitmapImageRep:sheet];
            NSGraphicsContext.currentContext.imageInterpolation = NSImageInterpolationHigh;
            // Apple's grid: 824 of 1024 points, with corners of 185.
            NSRect box = NSInsetRect(NSMakeRect(0, 0, side, side), side * 100.0 / 1024, side * 100.0 / 1024);
            [[NSBezierPath bezierPathWithRoundedRect:box xRadius:side * 185.0 / 1024 yRadius:side * 185.0 / 1024] addClip];
            [picture drawInRect:box];
            NSString *name = [NSString stringWithFormat:@"%s/icon_%dx%d%s.png", words[2], points, points, dense == 2 ? "@2x" : ""];
            if (![[sheet representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:name atomically:YES]) return 1;
        }
    }
    return 0;
}
