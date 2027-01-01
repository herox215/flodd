// The window of an app on iPhone and iPad, with UIKit: what desk.c wants from a system, but for text.m, reader.m and ../apple/work.m.
#import "../desktop/desk.h"
#import "../gpu/flodd_gpu.h"
#import "window.h"
#import <QuartzCore/QuartzCore.h>

// How long a page rolls on after two fingers left a touchpad, and when a key that is held begins to repeat and how often it does.
enum { ROLL = 500 };
static const double HELD = 0.4, AGAIN = 0.05;

@interface FloddController : UIViewController
@end

static FloddView *view;
static UIWindow *window;
static FloddGpu *gpu;
static CADisplayLink *frames;
static CALayer *ring;
static NSTimer *alarm_clock, *repeats;
static double touched; // when the finger did what is told right now, 0 otherwise
static float keyboard; // how much of the view it covers
static bool dark, full, aside, away;

UIView *window_view(void) { return view; }

UIViewController *window_top(void) {
    UIViewController *top = window.rootViewController;
    while (top.presentedViewController && !top.presentedViewController.isBeingDismissed) top = top.presentedViewController;
    return top;
}

@implementation FloddView {
    NSMutableArray *fingers; // each keeps its place, and an empty place is an NSNull
    bool keyboard_wanted, swiping;
}

+ (Class)layerClass { return CAMetalLayer.class; }

- (instancetype)initWithFrame:(CGRect)frame {
    if (!(self = [super initWithFrame:frame])) return nil;
    CGColorSpaceRef color = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    ((CAMetalLayer *)self.layer).colorspace = color;
    CGColorSpaceRelease(color);
    self.layer.opaque = YES;
    self.multipleTouchEnabled = YES;
    fingers = [NSMutableArray array];
    for (NSNumber *edge in @[@(UIRectEdgeLeft), @(UIRectEdgeRight)]) {
        UIScreenEdgePanGestureRecognizer *back = [[UIScreenEdgePanGestureRecognizer alloc] initWithTarget:self action:@selector(back:)];
        back.edges = edge.unsignedIntegerValue;
        [self addGestureRecognizer:back];
    }
    // A wheel or touchpad on an iPad. Fingers on the glass are the core's.
    UIPanGestureRecognizer *wheel = [[UIPanGestureRecognizer alloc] initWithTarget:self action:@selector(wheel:)];
    wheel.allowedScrollTypesMask = UIScrollTypeMaskAll;
    wheel.allowedTouchTypes = @[];
    [self addGestureRecognizer:wheel];
    UIPinchGestureRecognizer *pinch = [[UIPinchGestureRecognizer alloc] initWithTarget:self action:@selector(pinch:)];
    pinch.allowedTouchTypes = @[];
    [self addGestureRecognizer:pinch];
    [self addGestureRecognizer:[[UIHoverGestureRecognizer alloc] initWithTarget:self action:@selector(hover:)]];
    return self;
}

- (BOOL)canBecomeFirstResponder { return YES; }

// Frames

- (void)drawAt:(double)now again:(bool)again {
    // The system ends an app that draws where nobody sees it.
    if (away || !desk_app) return;
    uint32_t bits = desk_frame(now, NULL, 0, NULL);
    if (bits & FRAME_AGAIN) return;
    if (bits & FRAME_CHANGED || again) {
        CGSize size = ((CAMetalLayer *)self.layer).drawableSize;
        if (!flodd_gpu_draw(gpu, desk_app, (int32_t)size.width, (int32_t)size.height, NULL)) NSLog(@"the GPU could not draw a frame");
        desk_work();
    }
    if (bits & (FRAME_CHANGED | FRAME_REWORDED)) reader_changed();
    bool now_dark = bits & FRAME_DARK_TOP, wanted = bits & FRAME_KEYBOARD;
    if (now_dark != dark) { dark = now_dark; [window.rootViewController setNeedsStatusBarAppearanceUpdate]; }
    if (wanted != keyboard_wanted) { keyboard_wanted = wanted; text_show(wanted); }
}

void window_draw(void) { [view drawAt:face_now() again:false]; }

- (void)tick:(CADisplayLink *)link {
    link.paused = YES;
    [self drawAt:link.timestamp * 1000 again:false];
}

- (void)tellInsets {
    UIEdgeInsets safe = self.safeAreaInsets;
    desk_insets((float)safe.left, (float)safe.top, (float)safe.right, fmaxf((float)safe.bottom, keyboard));
}

- (void)safeAreaInsetsDidChange { [super safeAreaInsetsDidChange]; if (desk_app) [self tellInsets]; }

// The picture of a new size, in the same step in which the window gets it.
- (void)layoutSubviews {
    [super layoutSubviews];
    CAMetalLayer *layer = (CAMetalLayer *)self.layer;
    CGFloat scale = window.windowScene.screen.nativeScale;
    CGSize size = self.bounds.size, pixels = CGSizeMake(round(size.width * scale), round(size.height * scale));
    if (!desk_app || size.width < 1 || size.height < 1 || CGSizeEqualToSize(pixels, layer.drawableSize)) return;
    layer.contentsScale = scale;
    layer.drawableSize = pixels;
    [self tellInsets];
    desk_resize((float)size.width, (float)size.height, (float)scale);
    layer.presentsWithTransaction = YES;
    [self drawAt:face_now() again:true];
    layer.presentsWithTransaction = NO;
}

// Fingers, and the mouse of an iPad

- (void)send:(uint32_t)kind touches:(NSSet<UITouch *> *)touches {
    for (UITouch *touch in touches) {
        NSUInteger id = [fingers indexOfObjectIdenticalTo:touch];
        if (kind == EVENT_DOWN && id == NSNotFound) {
            id = [fingers indexOfObject:NSNull.null];
            if (id == NSNotFound) { id = fingers.count; [fingers addObject:touch]; } else fingers[id] = touch;
        }
        if (id == NSNotFound) continue;
        if (kind == EVENT_UP || kind == EVENT_CANCEL) fingers[id] = NSNull.null;
        CGPoint at = [touch locationInView:self];
        // The core reckons speeds with this, and iOS tells of several touches at once.
        touched = touch.timestamp * 1000;
        desk_pointer(kind, (uint32_t)id, (float)at.x, (float)at.y, touch.type == UITouchTypeIndirectPointer);
        touched = 0;
    }
}

- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event { (void)event; [self send:EVENT_DOWN touches:touches]; }
- (void)touchesMoved:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event { (void)event; [self send:EVENT_MOVE touches:touches]; }
- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event { (void)event; [self send:EVENT_UP touches:touches]; }
- (void)touchesCancelled:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event { (void)event; [self send:EVENT_CANCEL touches:touches]; }

// From the edge where a page began. In an app with `ui.swipe_back` the screen follows the finger, in others it goes back at the end.
- (void)back:(UIScreenEdgePanGestureRecognizer *)pan {
    bool right = pan.edges == UIRectEdgeRight, turned = self.effectiveUserInterfaceLayoutDirection == UIUserInterfaceLayoutDirectionRightToLeft;
    if (right != turned) return;
    double way = right ? -1 : 1, far = way * [pan translationInView:self].x / self.bounds.size.width, speed = way * [pan velocityInView:self].x / self.bounds.size.width;
    switch (pan.state) {
    case UIGestureRecognizerStateBegan: case UIGestureRecognizerStateChanged: swiping = desk_back_swipe(0, (float)far); break;
    case UIGestureRecognizerStateEnded: {
        bool go = far + speed * 0.2 > 0.5;
        if (swiping) desk_back_swipe(go ? 1 : 2, (float)far);
        else if (go) desk_key(KEY_BACK, false);
        break;
    }
    case UIGestureRecognizerStateCancelled: if (swiping) desk_back_swipe(2, (float)far); break;
    default: break;
    }
}

- (void)wheel:(UIPanGestureRecognizer *)pan {
    CGPoint at = [pan locationInView:self], way = [pan translationInView:self], speed = [pan velocityInView:self];
    [pan setTranslation:CGPointZero inView:self];
    float x = (float)at.x, y = (float)at.y;
    if (pan.state == UIGestureRecognizerStateBegan) desk_wheel(false, WHEEL_HELD, x, y, 0, 0);
    if (pan.state == UIGestureRecognizerStateBegan || pan.state == UIGestureRecognizerStateChanged) {
        if (way.x) desk_wheel(true, WHEEL_HELD, x, y, (float)-way.x, 0);
        if (way.y) desk_wheel(false, WHEEL_HELD, x, y, (float)-way.y, 0);
    } else {
        desk_wheel(false, WHEEL_ROLLS, x, y, 0, 0);
        if (pan.state == UIGestureRecognizerStateEnded && fabs(speed.y) > 50) desk_wheel(false, WHEEL_ROLLS, x, y, (float)(-speed.y * ROLL / 1000), ROLL);
    }
}

- (void)pinch:(UIPinchGestureRecognizer *)pinch {
    CGPoint at = [pinch locationInView:self];
    if (pinch.scale > 0) desk_zoom((float)at.x, (float)at.y, (float)(-100 * log(pinch.scale)));
    pinch.scale = 1;
}

- (void)hover:(UIHoverGestureRecognizer *)over {
    CGPoint at = [over locationInView:self];
    if (over.state == UIGestureRecognizerStateEnded || over.state == UIGestureRecognizerStateCancelled) desk_hover(-1, -1);
    else desk_hover((float)at.x, (float)at.y);
}

// A keyboard with keys. Letters go through the system to text.m, and so does all that this answers false to.

#ifdef GEAR
static bool shortcut(UIKey *key) {
    static const struct { UIKeyboardHIDUsage code; const char *name; } named[] = {{UIKeyboardHIDUsageKeyboardReturnOrEnter, "Enter"}, {UIKeyboardHIDUsageKeyboardDeleteForward, "Delete"},
        {UIKeyboardHIDUsageKeyboardSpacebar, "Space"}, {UIKeyboardHIDUsageKeyboardUpArrow, "Up"}, {UIKeyboardHIDUsageKeyboardDownArrow, "Down"},
        {UIKeyboardHIDUsageKeyboardLeftArrow, "Left"}, {UIKeyboardHIDUsageKeyboardRightArrow, "Right"}};
    char name[8] = "";
    NSString *sign = key.charactersIgnoringModifiers.uppercaseString;
    if (key.keyCode >= UIKeyboardHIDUsageKeyboardF1 && key.keyCode <= UIKeyboardHIDUsageKeyboardF12) snprintf(name, sizeof name, "F%d", (int)(key.keyCode - UIKeyboardHIDUsageKeyboardF1 + 1));
    // A keyboard with Cyrillic or Greek letters has the Latin ones on the same keys.
    else if (sign.length == 1 && [sign characterAtIndex:0] > 0x36f && key.keyCode >= UIKeyboardHIDUsageKeyboardA && key.keyCode <= UIKeyboardHIDUsageKeyboardZ) name[0] = (char)('A' + key.keyCode - UIKeyboardHIDUsageKeyboardA);
    else if (sign.length == 1 && [sign characterAtIndex:0] > ' ') strlcpy(name, sign.UTF8String, sizeof name);
    for (size_t i = 0; i < sizeof named / sizeof *named; i++) if (named[i].code == key.keyCode) strlcpy(name, named[i].name, sizeof name);
    UIKeyModifierFlags held = key.modifierFlags;
    return desk_shortcut(held & UIKeyModifierCommand, held & UIKeyModifierAlternate, held & UIKeyModifierShift, name);
}
#endif

#ifdef HOLDS
// The name of a key by its place, as on an American keyboard, or NULL.
static const char *key_at(UIKeyboardHIDUsage code) {
    static const char *const names[256] = {[4] = "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z",
        "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "Enter", "Escape", "Backspace", "Tab", "Space", "-", "=", "[", "]", "\\", [51] = ";", "'", "`", ",", ".", "/",
        [58] = "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", [76] = "Delete", [79] = "Right", "Left", "Down", "Up",
        [88] = "Enter", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", [224] = "Control", "Shift", "Alt", [228] = "Control", "Shift", "Alt"};
    return code >= 0 && code < 256 ? names[code] : NULL;
}

// Beside Command nobody hears when a key goes up.
static bool hold(NSSet<UIPress *> *presses, bool down) {
    bool own = false;
    for (UIPress *one in presses) {
        if (!one.key) continue;
        if (down && one.key.modifierFlags & UIKeyModifierCommand) { desk_drop(); return false; }
        own = desk_hold(key_at(one.key.keyCode), down) || own;
    }
    return own;
}
#endif

static void let_go(NSSet<UIPress *> *presses) {
    (void)presses; // an app that does not ask what is held
#ifdef HOLDS
    hold(presses, false);
#endif
}

static bool press(UIKey *key) {
    bool command = key.modifierFlags & UIKeyModifierCommand, word = key.modifierFlags & UIKeyModifierAlternate, shift = key.modifierFlags & UIKeyModifierShift;
    int to = -1;
    switch (key.keyCode) {
    case UIKeyboardHIDUsageKeyboardLeftArrow: to = command ? KEY_HOME : word ? KEY_WORD_LEFT : KEY_LEFT; break;
    case UIKeyboardHIDUsageKeyboardRightArrow: to = command ? KEY_END : word ? KEY_WORD_RIGHT : KEY_RIGHT; break;
    case UIKeyboardHIDUsageKeyboardUpArrow: to = command ? KEY_TOP : KEY_UP; break;
    case UIKeyboardHIDUsageKeyboardDownArrow: to = command ? KEY_BOTTOM : KEY_DOWN; break;
    case UIKeyboardHIDUsageKeyboardHome: to = KEY_HOME; break;
    case UIKeyboardHIDUsageKeyboardEnd: to = KEY_END; break;
    case UIKeyboardHIDUsageKeyboardPageUp: to = KEY_PAGE_UP; break;
    case UIKeyboardHIDUsageKeyboardPageDown: to = KEY_PAGE_DOWN; break;
    case UIKeyboardHIDUsageKeyboardTab: to = KEY_TAB; break;
    case UIKeyboardHIDUsageKeyboardEscape: to = KEY_ESCAPE; break;
    case UIKeyboardHIDUsageKeyboardDeleteForward: to = KEY_DELETE; break;
    case UIKeyboardHIDUsageKeyboardDeleteOrBackspace:
        if (!command && !word) return false;
        desk_erase(command ? KEY_HOME : KEY_WORD_LEFT);
        return true;
    case UIKeyboardHIDUsageKeyboardReturnOrEnter: to = desk_field()->id ? -1 : KEY_ENTER; break;
    case UIKeyboardHIDUsageKeyboardSpacebar: to = desk_field()->id ? -1 : KEY_SPACE; break;
    case UIKeyboardHIDUsageKeyboardA: to = command ? KEY_SELECT_ALL : -1; break;
    case UIKeyboardHIDUsageKeyboardC: to = command ? KEY_COPY : -1; break;
    case UIKeyboardHIDUsageKeyboardX: to = command ? KEY_CUT : -1; break;
    case UIKeyboardHIDUsageKeyboardV: to = command ? KEY_PASTE : -1; break;
    case UIKeyboardHIDUsageKeyboardZ: to = !command ? -1 : shift ? KEY_REDO : KEY_UNDO; shift = false; break;
    default: break;
    }
    // An input method needs its keys while a word is in preview.
    if (to < 0 || (desk_field()->from != desk_field()->to && !command)) return false;
    desk_key(to, shift);
    return true;
}

- (void)pressesBegan:(NSSet<UIPress *> *)presses withEvent:(UIPressesEvent *)event {
    [repeats invalidate];
#ifdef HOLDS
    if (hold(presses, true)) return;
#endif
    for (UIPress *one in presses) {
        UIKey *key = one.key;
#ifdef GEAR
        if (key && shortcut(key)) return;
#endif
        if (!key || !press(key)) continue;
        // UIKit tells of a key only once, however long it is held.
        repeats = [NSTimer scheduledTimerWithTimeInterval:HELD repeats:NO block:^(NSTimer *first) {
            (void)first;
            repeats = [NSTimer scheduledTimerWithTimeInterval:AGAIN repeats:YES block:^(NSTimer *next) { (void)next; press(key); }];
        }];
        return;
    }
    [super pressesBegan:presses withEvent:event];
}

- (void)pressesEnded:(NSSet<UIPress *> *)presses withEvent:(UIPressesEvent *)event { [repeats invalidate]; let_go(presses); [super pressesEnded:presses withEvent:event]; }
- (void)pressesCancelled:(NSSet<UIPress *> *)presses withEvent:(UIPressesEvent *)event { [repeats invalidate]; let_go(presses); [super pressesCancelled:presses withEvent:event]; }

// The same from the menu of an iPad.
- (BOOL)canPerformAction:(SEL)action withSender:(id)sender {
    if (action == @selector(copy:) || action == @selector(selectAll:)) return YES;
    if (action == @selector(cut:) || action == @selector(paste:)) return desk_field()->id != 0;
    return [super canPerformAction:action withSender:sender];
}
- (void)cut:(id)sender { (void)sender; desk_key(KEY_CUT, false); }
- (void)copy:(id)sender { (void)sender; desk_key(KEY_COPY, false); }
- (void)paste:(id)sender { (void)sender; desk_key(KEY_PASTE, false); }
- (void)selectAll:(id)sender { (void)sender; desk_key(KEY_SELECT_ALL, false); }

// Screen readers. Videos and web pages speak for themselves, on top of what the app draws.

- (BOOL)isAccessibilityElement { return NO; }
- (NSArray *)accessibilityElements {
#ifdef VIEW
    NSArray *views = [self.subviews filteredArrayUsingPredicate:[NSPredicate predicateWithFormat:@"alpha > 0 AND userInteractionEnabled = YES"]];
    return [reader_tree() ?: @[] arrayByAddingObjectsFromArray:views];
#else
    return reader_tree();
#endif
}
// What is under the finger that explores the screen. UIKit would take the first that is there, and that can be a whole page.
- (id)accessibilityHitTest:(CGPoint)point withEvent:(UIEvent *)event {
#ifdef VIEW
    for (UIView *one in self.subviews.reverseObjectEnumerator) if (one.alpha > 0 && one.userInteractionEnabled && CGRectContainsPoint(one.frame, point)) {
        if (@available(iOS 18, *)) return [one accessibilityHitTest:[self convertPoint:point toView:one] withEvent:event];
        return one;
    }
#endif
    (void)event;
    return reader_hit(point);
}
// Two fingers that draw a Z go back.
- (BOOL)accessibilityPerformEscape { return desk_key(KEY_BACK, false); }

@end

double face_now(void) { return touched ? touched : CACurrentMediaTime() * 1000; }
void face_ask(void) { frames.paused = NO; }

void face_wake(double ms) {
    [alarm_clock invalidate];
    alarm_clock = [NSTimer timerWithTimeInterval:ms / 1000 repeats:NO block:^(NSTimer *timer) { (void)timer; desk_wake(); }];
    [NSRunLoop.mainRunLoop addTimer:alarm_clock forMode:NSRunLoopCommonModes];
}

void face_soon(void) { dispatch_async(dispatch_get_main_queue(), ^{ desk_stored(); }); }

void face_ring(float x, float y, float w, float h) {
    if (!ring) {
        ring = [CALayer layer];
        ring.borderWidth = 3;
        ring.cornerRadius = 8;
        [view.layer addSublayer:ring];
    }
    [CATransaction begin];
    CATransaction.disableActions = YES;
    ring.borderColor = view.tintColor.CGColor;
    ring.hidden = w <= 0;
    ring.frame = CGRectInset(CGRectMake(x, y, w, h), -4, -4);
    [CATransaction commit];
}

void face_look(uint32_t bits) { (void)bits; } // an iPad shows its round pointer everywhere
void face_field(bool other) { text_changed(other); }
void face_title(const char *title) { window.windowScene.title = @(title); }

void face_copy(const char *text, size_t len) { UIPasteboard.generalPasteboard.string = [[NSString alloc] initWithBytes:text length:len encoding:NSUTF8StringEncoding]; }

// The system asks the person first when the text comes from another app.
void face_paste(void) {
    const char *text = UIPasteboard.generalPasteboard.string.UTF8String;
    if (text) desk_paste(text, strlen(text));
}

void face_open(const char *url) {
    NSURL *to = [NSURL URLWithString:@(url)];
    if (to) [UIApplication.sharedApplication openURL:to options:@{} completionHandler:nil];
}

// What the person chose for the phone. iOS has no accent colour that apps could ask for.
static void tell_around(void) {
    UITraitCollection *now = window.traitCollection;
    uint32_t is = AROUND_FAR | (UIAccessibilityIsReduceMotionEnabled() ? AROUND_STILL : 0) | (now.userInterfaceStyle == UIUserInterfaceStyleDark ? AROUND_DARK : 0)
        | (now.accessibilityContrast == UIAccessibilityContrastHigh ? AROUND_CONTRAST : 0) | (UIAccessibilityIsBoldTextEnabled() ? AROUND_BOLD_TEXT : 0)
        | (UIAccessibilityIsVoiceOverRunning() || UIAccessibilityIsSwitchControlRunning() ? AROUND_SLOW : 0);
#if TARGET_OS_MACCATALYST
    is |= AROUND_MOUSE;
#endif
    double text = [UIFontMetrics.defaultMetrics scaledValueForValue:100 compatibleWithTraitCollection:now] / 100;
    desk_around(-1, is, (float)text, NSLocale.preferredLanguages.firstObject.UTF8String);
}

// The window

@implementation FloddController
- (UIStatusBarStyle)preferredStatusBarStyle { return dark ? UIStatusBarStyleLightContent : UIStatusBarStyleDarkContent; }
- (BOOL)prefersStatusBarHidden { return full; }
- (BOOL)prefersHomeIndicatorAutoHidden { return full; }
- (UIInterfaceOrientationMask)supportedInterfaceOrientations { return aside ? UIInterfaceOrientationMaskLandscape : UIInterfaceOrientationMaskAll; }
@end

void window_full(bool on, bool sideways) {
    full = on;
    aside = on && sideways;
    [window.rootViewController setNeedsStatusBarAppearanceUpdate];
    [window.rootViewController setNeedsUpdateOfHomeIndicatorAutoHidden];
    [window.rootViewController setNeedsUpdateOfSupportedInterfaceOrientations];
}

@interface FloddScene : UIResponder <UIWindowSceneDelegate>
@end

@implementation FloddScene

static NSString *link_of(NSSet<UIOpenURLContext *> *links, NSSet<NSUserActivity *> *visits) {
    for (UIOpenURLContext *one in links) return one.URL.absoluteString;
    for (NSUserActivity *one in visits) if (one.webpageURL) return one.webpageURL.absoluteString;
    return @"";
}

- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    (void)session;
    // The app lives on when the system takes only its window away.
    if (window) { window.windowScene = (UIWindowScene *)scene; [window makeKeyAndVisible]; face_ask(); return; }
    window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    FloddController *controller = [FloddController new];
    view = [[FloddView alloc] initWithFrame:window.bounds];
    controller.view = view;
    // Until the first picture it looks as the launch screen did, see build.sh.
    view.backgroundColor = [UIColor colorNamed:@"Launch"];
    window.rootViewController = controller;
    text_open(view);
    gpu = flodd_gpu_open((__bridge void *)view.layer);
    frames = [CADisplayLink displayLinkWithTarget:view selector:@selector(tick:)];
    // Up to 120 pictures a second, where the screen has them.
    frames.preferredFrameRateRange = CAFrameRateRangeMake(60, 120, 120);
    [frames addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
    CGSize size = window.bounds.size;
    if (!gpu || !desk_open((float)size.width, (float)size.height, (float)window.windowScene.screen.nativeScale, link_of(options.URLContexts, options.userActivities).UTF8String)) {
        fputs("the app did not open\n", stderr);
        abort();
    }
    tell_around();
    [window makeKeyAndVisible];
    [view becomeFirstResponder];
    [window registerForTraitChanges:@[UITraitUserInterfaceStyle.class, UITraitPreferredContentSizeCategory.class, UITraitAccessibilityContrast.class] withHandler:^(id<UITraitEnvironment> of, UITraitCollection *before) { (void)of; (void)before; tell_around(); }];
    NSNotificationCenter *news = NSNotificationCenter.defaultCenter;
    for (NSNotificationName name in @[UIAccessibilityReduceMotionStatusDidChangeNotification, UIAccessibilityBoldTextStatusDidChangeNotification,
                                         UIAccessibilityVoiceOverStatusDidChangeNotification, UIAccessibilitySwitchControlStatusDidChangeNotification])
        [news addObserverForName:name object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) { (void)note; tell_around(); }];
    [news addObserverForName:UIKeyboardWillChangeFrameNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) {
        CGRect box = [view convertRect:[note.userInfo[UIKeyboardFrameEndUserInfoKey] CGRectValue] fromCoordinateSpace:window.windowScene.screen.coordinateSpace];
        CGRect over = CGRectIntersection(view.bounds, box);
        // One that floats on an iPad covers no edge.
        bool docked = !CGRectIsNull(over) && CGRectGetMaxY(box) >= CGRectGetMaxY(view.bounds) - 1;
        keyboard = docked ? (float)over.size.height : 0;
        [view tellInsets];
    }];
}

- (void)scene:(UIScene *)scene openURLContexts:(NSSet<UIOpenURLContext *> *)links { (void)scene; desk_visit(link_of(links, nil).UTF8String); }
- (void)scene:(UIScene *)scene continueUserActivity:(NSUserActivity *)visit { (void)scene; if (visit.webpageURL) desk_visit(visit.webpageURL.absoluteString.UTF8String); }

- (void)sceneWillResignActive:(UIScene *)scene {
    (void)scene;
    [repeats invalidate];
#ifdef HOLDS
    desk_drop();
#endif
    desk_pause();
}

- (void)sceneDidEnterBackground:(UIScene *)scene {
    (void)scene;
    away = true;
    // What the app just ordered to be saved gets the time for it.
    UIApplication *app = UIApplication.sharedApplication;
    __block UIBackgroundTaskIdentifier task = [app beginBackgroundTaskWithExpirationHandler:^{ [app endBackgroundTask:task]; task = UIBackgroundTaskInvalid; }];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ if (task != UIBackgroundTaskInvalid) [app endBackgroundTask:task]; task = UIBackgroundTaskInvalid; });
}

- (void)sceneWillEnterForeground:(UIScene *)scene {
    (void)scene;
    bool returned = away;
    away = false;
    face_ask();
#ifdef GEAR
    if (returned) desk_back();
#else
    (void)returned;
#endif
}

@end

@interface FloddApp : UIResponder <UIApplicationDelegate>
@end

@implementation FloddApp

- (BOOL)application:(UIApplication *)app didFinishLaunchingWithOptions:(NSDictionary *)options {
    (void)app; (void)options;
#ifdef DEVICE
    device_start();
#endif
    return YES;
}

- (UISceneConfiguration *)application:(UIApplication *)app configurationForConnectingSceneSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    (void)app; (void)options;
    UISceneConfiguration *how = [UISceneConfiguration configurationWithName:nil sessionRole:session.role];
    how.delegateClass = FloddScene.class;
    return how;
}

@end

int main(int count, char **words) {
    flodd_gpu_warm();
    @autoreleasepool { return UIApplicationMain(count, words, nil, NSStringFromClass(FloddApp.class)); }
}
