// What the system has for photos that the core cannot read.
#import "window.h"
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

// The core knows only these. Others, such as those of an iPhone, become a JPEG.
NSData *known_format(NSData *file) {
    CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)file, NULL);
    if (!source) return nil;
    NSArray *known = @[UTTypeJPEG.identifier, UTTypePNG.identifier, UTTypeWebP.identifier, UTTypeGIF.identifier, UTTypeBMP.identifier];
    NSMutableData *made = nil;
    if (![known containsObject:(__bridge NSString *)CGImageSourceGetType(source) ?: @""]) {
        made = [NSMutableData data];
        CGImageDestinationRef to = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)made, (__bridge CFStringRef)UTTypeJPEG.identifier, 1, NULL);
        CGImageDestinationAddImageFromSource(to, source, 0, (__bridge CFDictionaryRef)@{(id)kCGImageDestinationLossyCompressionQuality: @0.9});
        if (!CGImageDestinationFinalize(to)) made = nil;
        CFRelease(to);
        file = made;
    }
    CFRelease(source);
    return file;
}
