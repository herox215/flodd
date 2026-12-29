// The camera of the Mac, or of an iPhone nearby, until it sees a code, in a sheet of the window. The system reads the codes itself.
#import "../desktop/desk.h"
#import "window.h"
#import <AVFoundation/AVFoundation.h>

@interface FloddScan : NSObject <AVCaptureMetadataOutputObjectsDelegate>
@property(nonatomic) uint32_t order;
@property(nonatomic, copy) NSString *close, *hint;
@property(nonatomic) NSWindow *sheet;
@property(nonatomic) AVCaptureSession *session;
@end

static FloddScan *current; // while its sheet shows, or the system asks

static dispatch_queue_t worker(void) {
    static dispatch_queue_t queue;
    if (!queue) queue = dispatch_queue_create("scan", DISPATCH_QUEUE_SERIAL);
    return queue;
}

@implementation FloddScan

- (void)end:(uint32_t)code with:(NSString *)text {
    if (current != self) return;
    current = nil;
    AVCaptureSession *session = self.session;
    dispatch_async(worker(), ^{ [session stopRunning]; });
    if (self.sheet) [window_view().window endSheet:self.sheet];
    NSData *body = [text dataUsingEncoding:NSUTF8StringEncoding];
    desk_answer(self.order, code, NULL, 0, body.bytes, body.length);
}

- (void)cancel:(id)sender { (void)sender; [self end:DISMISSED with:nil]; }

- (void)captureOutput:(AVCaptureOutput *)output didOutputMetadataObjects:(NSArray<AVMetadataObject *> *)seen fromConnection:(AVCaptureConnection *)line {
    (void)output; (void)line;
    for (AVMetadataObject *one in seen) {
        NSString *text = [one isKindOfClass:AVMetadataMachineReadableCodeObject.class] ? ((AVMetadataMachineReadableCodeObject *)one).stringValue : nil;
        if (text.length) { [self end:DONE with:text]; return; }
    }
}

- (void)show:(AVCaptureDeviceInput *)input {
    self.session = [AVCaptureSession new];
    AVCaptureMetadataOutput *codes = [AVCaptureMetadataOutput new];
    if (![self.session canAddInput:input] || ![self.session canAddOutput:codes]) { [self end:REFUSED with:nil]; return; }
    [self.session addInput:input];
    [self.session addOutput:codes];
    [codes setMetadataObjectsDelegate:self queue:dispatch_get_main_queue()];
    // The same as everywhere. It counts UPC-A as EAN-13, with a 0 before it.
    NSMutableArray *kinds = [NSMutableArray array];
    for (AVMetadataObjectType kind in @[AVMetadataObjectTypeQRCode, AVMetadataObjectTypeEAN13Code, AVMetadataObjectTypeEAN8Code])
        if ([codes.availableMetadataObjectTypes containsObject:kind]) [kinds addObject:kind];
    if (!kinds.count) { [self end:REFUSED with:nil]; return; }
    codes.metadataObjectTypes = kinds;

    NSWindow *sheet = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 640, 540) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
    sheet.releasedWhenClosed = NO;
    NSView *all = sheet.contentView, *picture = [[NSView alloc] initWithFrame:NSMakeRect(0, 60, 640, 480)];
    AVCaptureVideoPreviewLayer *preview = [AVCaptureVideoPreviewLayer layerWithSession:self.session];
    preview.backgroundColor = NSColor.blackColor.CGColor;
    picture.layer = preview;
    picture.wantsLayer = YES;
    [all addSubview:picture];
    NSButton *cancel = [NSButton buttonWithTitle:self.close target:self action:@selector(cancel:)];
    cancel.keyEquivalent = @"\e";
    [cancel setFrameOrigin:NSMakePoint(640 - NSWidth(cancel.frame) - 20, 18)];
    [all addSubview:cancel];
    NSTextField *words = [NSTextField labelWithString:self.hint];
    words.frame = NSMakeRect(20, 22, NSMinX(cancel.frame) - 40, 18);
    words.lineBreakMode = NSLineBreakByTruncatingTail;
    [all addSubview:words];
    self.sheet = sheet;
    AVCaptureSession *session = self.session;
    dispatch_async(worker(), ^{ [session startRunning]; });
    [window_view().window beginSheet:sheet completionHandler:nil];
}

@end

void face_scan(uint32_t id, const char *close, const char *hint) {
    AVCaptureDevice *device = [AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeVideo];
    if (!device || current) { desk_answer(id, REFUSED, NULL, 0, NULL, 0); return; }
    FloddScan *scan = current = [FloddScan new];
    scan.order = id;
    scan.close = @(close);
    scan.hint = @(hint);
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL allowed) {
        dispatch_async(dispatch_get_main_queue(), ^{
            AVCaptureDeviceInput *input = allowed ? [AVCaptureDeviceInput deviceInputWithDevice:device error:nil] : nil;
            if (input) [scan show:input]; else [scan end:allowed ? REFUSED : DISMISSED with:nil];
        });
    }];
}
