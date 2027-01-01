// The camera that looks for a code, and what scan.m wants from the window of a system, in its scan_window.m.
#pragma once
#import <AVFoundation/AVFoundation.h>

@interface FloddScan : NSObject <AVCaptureMetadataOutputObjectsDelegate>
@property(nonatomic) uint32_t order;
@property(nonatomic, copy) NSString *close, *hint; // the words on the button and for the person
@property(nonatomic) AVCaptureSession *session;
- (void)end:(uint32_t)code with:(NSString *)text;  // answers the order and takes the picture away
@end

void scan_show(FloddScan *scan, AVCaptureDevice *device); // the picture of `scan.session`, with its words
void scan_hide(void);
