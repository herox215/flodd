// Takes a photo with the camera of the Mac, or with an iPhone nearby, in a sheet of the window.
#import "../desktop/desk.h"
#import "window.h"
#import <AVFoundation/AVFoundation.h>

@interface FloddCamera : NSObject <AVCapturePhotoCaptureDelegate>
@property(nonatomic) uint32_t order;
@property(nonatomic) NSWindow *sheet;
@property(nonatomic) NSButton *shutter;
@property(nonatomic) AVCaptureSession *session;
@property(nonatomic) AVCapturePhotoOutput *photo;
@end

static FloddCamera *current; // while its sheet shows

// Starting and stopping takes a while, and in this order.
static dispatch_queue_t worker(void) {
    static dispatch_queue_t queue;
    if (!queue) queue = dispatch_queue_create("camera", DISPATCH_QUEUE_SERIAL);
    return queue;
}

@implementation FloddCamera

- (void)end:(uint32_t)code with:(NSData *)file {
    if (current != self) return;
    current = nil;
    AVCaptureSession *session = self.session;
    dispatch_async(worker(), ^{ [session stopRunning]; });
    [window_view().window endSheet:self.sheet];
    desk_answer(self.order, code, NULL, 0, file.bytes, file.length);
}

- (void)cancel:(id)sender { (void)sender; [self end:RESULT_DISMISSED with:nil]; }

- (void)take:(id)sender {
    (void)sender;
    // It has no picture to take before the camera runs.
    if (!self.session.running) return;
    self.shutter.enabled = NO;
    // The core knows JPEG, and not the format that the system would choose.
    [self.photo capturePhotoWithSettings:[AVCapturePhotoSettings photoSettingsWithFormat:@{AVVideoCodecKey: AVVideoCodecTypeJPEG}] delegate:self];
}

- (void)captureOutput:(AVCapturePhotoOutput *)output didFinishProcessingPhoto:(AVCapturePhoto *)photo error:(NSError *)error {
    (void)output;
    NSData *file = error ? nil : photo.fileDataRepresentation;
    dispatch_async(dispatch_get_main_queue(), ^{ [self end:file ? RESULT_DONE : RESULT_STORAGE with:file]; });
}

- (void)show:(AVCaptureDeviceInput *)input {
    self.session = [AVCaptureSession new];
    self.photo = [AVCapturePhotoOutput new];
    self.session.sessionPreset = AVCaptureSessionPresetPhoto;
    if (![self.session canAddInput:input] || ![self.session canAddOutput:self.photo]) { current = nil; desk_answer(self.order, RESULT_REFUSED, NULL, 0, NULL, 0); return; }
    [self.session addInput:input];
    [self.session addOutput:self.photo];

    self.sheet = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 640, 540) styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
    self.sheet.releasedWhenClosed = NO;
    NSView *all = self.sheet.contentView, *picture = [[NSView alloc] initWithFrame:NSMakeRect(0, 60, 640, 480)];
    AVCaptureVideoPreviewLayer *preview = [AVCaptureVideoPreviewLayer layerWithSession:self.session];
    preview.backgroundColor = NSColor.blackColor.CGColor;
    picture.layer = preview;
    picture.wantsLayer = YES;
    [all addSubview:picture];
    self.shutter = [NSButton buttonWithTitle:@"Take Photo" target:self action:@selector(take:)];
    self.shutter.keyEquivalent = @"\r";
    NSButton *cancel = [NSButton buttonWithTitle:@"Cancel" target:self action:@selector(cancel:)];
    cancel.keyEquivalent = @"\e";
    NSStackView *row = [NSStackView stackViewWithViews:@[cancel, self.shutter]];
    [row setFrameOrigin:NSMakePoint(640 - row.fittingSize.width - 20, 18)];
    [row setFrameSize:row.fittingSize];
    [all addSubview:row];
    AVCaptureSession *session = self.session;
    dispatch_async(worker(), ^{ [session startRunning]; });
    [window_view().window beginSheet:self.sheet completionHandler:nil];
}

@end

bool camera_open(uint32_t id) {
    AVCaptureDevice *device = [AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeVideo];
    if (!device) return false;
    if (current) { desk_answer(id, RESULT_REFUSED, NULL, 0, NULL, 0); return true; }
    current = [FloddCamera new];
    current.order = id;
    FloddCamera *camera = current;
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL allowed) {
        dispatch_async(dispatch_get_main_queue(), ^{
            AVCaptureDeviceInput *input = allowed ? [AVCaptureDeviceInput deviceInputWithDevice:device error:nil] : nil;
            if (input) { [camera show:input]; return; }
            current = nil;
            desk_answer(id, allowed ? RESULT_REFUSED : RESULT_DISMISSED, NULL, 0, NULL, 0);
        });
    }];
    return true;
}
