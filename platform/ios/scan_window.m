// The picture of the camera while ../apple/scan.m looks for a code, over the whole screen.
#import "../desktop/desk.h"
#import "../apple/scan.h"
#import "window.h"

@interface FloddScanPage : UIViewController
@property(nonatomic) FloddScan *scan;
@property(nonatomic) AVCaptureVideoPreviewLayer *preview;
@property(nonatomic) AVCaptureDeviceRotationCoordinator *upright;
@end

static __weak FloddScanPage *page; // the screen keeps it

@implementation FloddScanPage

- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = UIColor.blackColor;
    [self.view.layer addSublayer:self.preview];
    __weak FloddScan *scan = self.scan;
    UIButtonConfiguration *look = UIButtonConfiguration.filledButtonConfiguration;
    look.title = self.scan.close;
    UIButton *button = [UIButton buttonWithConfiguration:look primaryAction:[UIAction actionWithHandler:^(UIAction *tap) { (void)tap; [scan end:RESULT_DISMISSED with:nil]; }]];
    UILabel *words = [UILabel new];
    words.text = self.scan.hint;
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

- (BOOL)accessibilityPerformEscape { [self.scan end:RESULT_DISMISSED with:nil]; return YES; }

@end

void scan_show(FloddScan *scan, AVCaptureDevice *device) {
    FloddScanPage *new = [FloddScanPage new];
    page = new;
    new.scan = scan;
    new.preview = [AVCaptureVideoPreviewLayer layerWithSession:scan.session];
    new.preview.videoGravity = AVLayerVideoGravityResizeAspectFill;
    new.upright = [[AVCaptureDeviceRotationCoordinator alloc] initWithDevice:device previewLayer:new.preview];
    new.modalPresentationStyle = UIModalPresentationFullScreen;
    [window_top() presentViewController:new animated:YES completion:nil];
}

void scan_hide(void) { [page dismissViewControllerAnimated:YES completion:nil]; }
