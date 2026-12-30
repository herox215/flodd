// The camera until it sees a code, over the whole screen. The system reads the codes itself.
#import "../desktop/desk.h"
#import "window.h"
#import <AVFoundation/AVFoundation.h>

@interface FloddScan : UIViewController <AVCaptureMetadataOutputObjectsDelegate>
@property(nonatomic) uint32_t order;
@property(nonatomic, copy) NSString *close, *hint;
@property(nonatomic) AVCaptureSession *session;
@property(nonatomic) AVCaptureVideoPreviewLayer *preview;
@property(nonatomic) AVCaptureDeviceRotationCoordinator *upright;
@end

static FloddScan *current; // while it shows, or the system asks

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
    if (self.presentingViewController) [self dismissViewControllerAnimated:YES completion:nil];
    NSData *body = [text dataUsingEncoding:NSUTF8StringEncoding];
    desk_answer(self.order, code, NULL, 0, body.bytes, body.length);
}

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
    self.preview = [AVCaptureVideoPreviewLayer layerWithSession:self.session];
    self.preview.videoGravity = AVLayerVideoGravityResizeAspectFill;
    self.upright = [[AVCaptureDeviceRotationCoordinator alloc] initWithDevice:input.device previewLayer:self.preview];
    self.modalPresentationStyle = UIModalPresentationFullScreen;
    AVCaptureSession *session = self.session;
    dispatch_async(worker(), ^{ [session startRunning]; });
    [window_top() presentViewController:self animated:YES completion:nil];
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = UIColor.blackColor;
    [self.view.layer addSublayer:self.preview];
    __weak FloddScan *me = self;
    UIButtonConfiguration *look = UIButtonConfiguration.filledButtonConfiguration;
    look.title = self.close;
    UIButton *button = [UIButton buttonWithConfiguration:look primaryAction:[UIAction actionWithHandler:^(UIAction *tap) { (void)tap; [me end:DISMISSED with:nil]; }]];
    UILabel *words = [UILabel new];
    words.text = self.hint;
    words.textColor = UIColor.whiteColor;
    words.textAlignment = NSTextAlignmentCenter;
    words.numberOfLines = 0;
    words.font = [UIFont preferredFontForTextStyle:UIFontTextStyleBody];
    words.adjustsFontForContentSizeCategory = YES;
    UIStackView *column = [[UIStackView alloc] initWithArrangedSubviews:@[words, button]];
    column.axis = UILayoutConstraintAxisVertical;
    column.alignment = UIStackViewAlignmentCenter;
    column.spacing = 16;
    column.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:column];
    UILayoutGuide *safe = self.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[[column.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor constant:24], [column.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor constant:-24],
                                              [column.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor constant:-24]]];
}

- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    self.preview.frame = self.view.bounds;
    CGFloat angle = self.upright.videoRotationAngleForHorizonLevelPreview;
    if ([self.preview.connection isVideoRotationAngleSupported:angle]) self.preview.connection.videoRotationAngle = angle;
}

- (BOOL)accessibilityPerformEscape { [self end:DISMISSED with:nil]; return YES; }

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
