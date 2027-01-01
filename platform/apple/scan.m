// The camera until it sees a code. The system reads the codes itself.
#import "../desktop/desk.h"
#import "scan.h"

static FloddScan *current; // while it shows, or the system asks

static dispatch_queue_t worker(void) {
    static dispatch_queue_t queue;
    if (!queue) queue = dispatch_queue_create("scan", DISPATCH_QUEUE_SERIAL);
    return queue;
}

@implementation FloddScan

- (void)end:(uint32_t)code with:(NSString *)text {
    if (current != self) return;
    // Nothing else keeps this one.
    const uint32_t order = self.order;
    AVCaptureSession *session = self.session;
    current = nil;
    dispatch_async(worker(), ^{ [session stopRunning]; });
    scan_hide();
    NSData *body = [text dataUsingEncoding:NSUTF8StringEncoding];
    desk_answer(order, code, NULL, 0, body.bytes, body.length);
}

- (void)captureOutput:(AVCaptureOutput *)output didOutputMetadataObjects:(NSArray<AVMetadataObject *> *)seen fromConnection:(AVCaptureConnection *)line {
    (void)output; (void)line;
    for (AVMetadataObject *one in seen) {
        NSString *text = [one isKindOfClass:AVMetadataMachineReadableCodeObject.class] ? ((AVMetadataMachineReadableCodeObject *)one).stringValue : nil;
        if (text.length) { [self end:RESULT_DONE with:text]; return; }
    }
}

- (void)show:(AVCaptureDeviceInput *)input {
    self.session = [AVCaptureSession new];
    AVCaptureMetadataOutput *codes = [AVCaptureMetadataOutput new];
    if (![self.session canAddInput:input] || ![self.session canAddOutput:codes]) { [self end:RESULT_REFUSED with:nil]; return; }
    [self.session addInput:input];
    [self.session addOutput:codes];
    [codes setMetadataObjectsDelegate:self queue:dispatch_get_main_queue()];
    // The same as everywhere. It counts UPC-A as EAN-13, with a 0 before it.
    NSMutableArray *kinds = [NSMutableArray array];
    for (AVMetadataObjectType kind in @[AVMetadataObjectTypeQRCode, AVMetadataObjectTypeEAN13Code, AVMetadataObjectTypeEAN8Code])
        if ([codes.availableMetadataObjectTypes containsObject:kind]) [kinds addObject:kind];
    if (!kinds.count) { [self end:RESULT_REFUSED with:nil]; return; }
    codes.metadataObjectTypes = kinds;
    scan_show(self, input.device);
    AVCaptureSession *session = self.session;
    dispatch_async(worker(), ^{ [session startRunning]; });
}

@end

void face_scan(uint32_t id, const char *close, const char *hint) {
    AVCaptureDevice *device = [AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeVideo];
    if (!device || current) { desk_answer(id, RESULT_REFUSED, NULL, 0, NULL, 0); return; }
    FloddScan *scan = current = [FloddScan new];
    scan.order = id;
    scan.close = @(close);
    scan.hint = @(hint);
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL allowed) {
        dispatch_async(dispatch_get_main_queue(), ^{
            AVCaptureDeviceInput *input = allowed ? [AVCaptureDeviceInput deviceInputWithDevice:device error:nil] : nil;
            if (input) [scan show:input]; else [scan end:allowed ? RESULT_REFUSED : RESULT_DISMISSED with:nil];
        });
    }];
}
