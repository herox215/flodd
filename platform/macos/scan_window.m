// The picture of the camera while ../apple/scan.m looks for a code, in a sheet of the window. It may be that of an iPhone nearby.
#import "../desktop/desk.h"
#import "../apple/scan.h"
#import "window.h"

@interface FloddScan (Sheet)
- (void)cancel:(id)sender;
@end

@implementation FloddScan (Sheet)
- (void)cancel:(id)sender { (void)sender; [self end:RESULT_DISMISSED with:nil]; }
@end

static NSWindow *sheet;

void scan_show(FloddScan *scan, AVCaptureDevice *device) {
    (void)device;
    sheet = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 640, 540) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
    sheet.releasedWhenClosed = NO;
    NSView *all = sheet.contentView, *picture = [[NSView alloc] initWithFrame:NSMakeRect(0, 60, 640, 480)];
    AVCaptureVideoPreviewLayer *preview = [AVCaptureVideoPreviewLayer layerWithSession:scan.session];
    preview.backgroundColor = NSColor.blackColor.CGColor;
    picture.layer = preview;
    picture.wantsLayer = YES;
    [all addSubview:picture];
    NSButton *cancel = [NSButton buttonWithTitle:scan.close target:scan action:@selector(cancel:)];
    cancel.keyEquivalent = @"\e";
    [cancel setFrameOrigin:NSMakePoint(640 - NSWidth(cancel.frame) - 20, 18)];
    [all addSubview:cancel];
    NSTextField *words = [NSTextField labelWithString:scan.hint];
    words.frame = NSMakeRect(20, 22, NSMinX(cancel.frame) - 40, 18);
    words.lineBreakMode = NSLineBreakByTruncatingTail;
    [all addSubview:words];
    [window_view().window beginSheet:sheet completionHandler:nil];
}

void scan_hide(void) {
    if (sheet) [window_view().window endSheet:sheet];
    sheet = nil;
}
