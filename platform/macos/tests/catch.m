// Plays `yard` with a mouse that the game has caught, from inside of the app. run.sh links it into the app. It ends the app with 0, or with 1
// and the line that failed.
#import "../../desktop/desk.h"
#import "../window.h"
#include <objc/runtime.h>

static int failed;
#define CHECK(is) do { if (!(is)) { failed = 1; fprintf(stderr, "catch.m:%d: %s\n", __LINE__, #is); } } while (0)

// These stand in the place of the system's, so the person keeps the mouse, whatever window is in front.
static bool loose;
static int hidden;
CGError CGAssociateMouseAndMouseCursorPosition(boolean_t on) { loose = !on; return kCGErrorSuccess; }
CGError CGWarpMouseCursorPosition(CGPoint to) { (void)to; return kCGErrorSuccess; }
static void stand_in(Class type, SEL what, id block) { method_setImplementation(class_getInstanceMethod(type, what), imp_implementationWithBlock(block)); }

// The run loop alone hands out no events. The system gives no frames to a window that nobody sees, such as on a locked Mac.
static void rest(double seconds) {
    NSDate *end = [NSDate dateWithTimeIntervalSinceNow:seconds];
    while (end.timeIntervalSinceNow > 0) {
        NSEvent *event;
        while ((event = [NSApp nextEventMatchingMask:NSEventMaskAny untilDate:[NSDate dateWithTimeIntervalSinceNow:0.005] inMode:NSDefaultRunLoopMode dequeue:YES])) [NSApp sendEvent:event];
        const bool seen = window_view().window.occlusionState & NSWindowOcclusionStateVisible;
        if (!seen && desk_frame(face_now(), NULL, 0, NULL) & (FRAME_CHANGED | FRAME_REWORDED)) reader_changed();
    }
}

static bool shows(NSString *text) {
    for (NSAccessibilityElement *one in reader_parts())
        for (id said in @[one.accessibilityLabel ?: @"", one.accessibilityValue ?: @""]) if ([said isKindOfClass:NSString.class] && [said hasSuffix:text]) return true;
    return false;
}
static bool sees(NSString *text) {
    for (int tries = 0; tries < 100 && !shows(text); tries++) rest(0.03);
    return shows(text);
}
#define FREE @"Click to look around with the mouse"
#define CAUGHT @"Click to shoot, Escape to free the mouse"

static void post(CGEventRef event) {
    [NSApp postEvent:[NSEvent eventWithCGEvent:event] atStart:NO];
    CFRelease(event);
}
static void mouse(CGEventType type, CGMouseButton button, int dx, int dy) {
    CGEventRef event = CGEventCreateMouseEvent(NULL, type, CGPointMake(300, 300), button);
    CGEventSetIntegerValueField(event, kCGMouseEventDeltaX, dx);
    CGEventSetIntegerValueField(event, kCGMouseEventDeltaY, dy);
    post(event);
}
static void key(CGKeyCode code) { post(CGEventCreateKeyboardEvent(NULL, code, true)); }

// While nothing is caught, a click that comes from the system as any other.
static void click(void) {
    NSSize size = window_view().bounds.size;
    desk_pointer(EVENT_DOWN, 0, (float)size.width / 2, (float)size.height / 2, true);
    desk_pointer(EVENT_UP, 0, (float)size.width / 2, (float)size.height / 2, true);
}

static void play(void) {
    CHECK(sees(FREE) && !loose && !hidden);
    // The click that catches it is no shot.
    click();
    CHECK(sees(CAUGHT) && loose && hidden == 1 && shows(@" 0 shots"));
    // Up and a little to the left is a lamp.
    for (int i = 0; i < 10; i++) mouse(kCGEventMouseMoved, kCGMouseButtonLeft, -3, -11);
    mouse(kCGEventLeftMouseDown, kCGMouseButtonLeft, 0, 0);
    mouse(kCGEventLeftMouseUp, kCGMouseButtonLeft, 0, 0);
    CHECK(sees(@"5 lamps left") && shows(@" 1 shot"));
    // The other buttons and the wheel reach nothing else.
    mouse(kCGEventRightMouseDown, kCGMouseButtonRight, 0, 0);
    mouse(kCGEventRightMouseUp, kCGMouseButtonRight, 0, 0);
    post(CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitLine, 1, -3));
    rest(0.2);
    CHECK(shows(CAUGHT) && shows(@" 1 shot"));
    key(53); // Escape
    CHECK(sees(FREE) && !loose && !hidden);
    // Another window takes the keys.
    click();
    CHECK(sees(CAUGHT) && loose && hidden == 1);
    [NSNotificationCenter.defaultCenter postNotificationName:NSWindowDidResignKeyNotification object:window_view().window];
    CHECK(sees(FREE) && !loose && !hidden);
}

// From a timer, because the work of the main queue waits for the block that it runs now.
__attribute__((constructor)) static void start(void) {
    __block int tries = 0;
    [NSTimer scheduledTimerWithTimeInterval:0.1 repeats:YES block:^(NSTimer *timer) {
        if (!desk_app || !window_view().window || !shows(FREE)) { if (++tries < 200) return; fputs("the app shows nothing\n", stderr); exit(1); }
        [timer invalidate];
        stand_in(NSApplication.class, @selector(isActive), ^BOOL(id app) { (void)app; return YES; });
        stand_in(NSWindow.class, @selector(isKeyWindow), ^BOOL(id window) { (void)window; return YES; });
        stand_in(object_getClass(NSCursor.class), @selector(hide), ^(id cursor) { (void)cursor; hidden++; });
        stand_in(object_getClass(NSCursor.class), @selector(unhide), ^(id cursor) { (void)cursor; hidden--; });
        rest(0.5);
        play();
        fputs(failed ? "failed\n" : "ok\n", stderr);
        exit(failed);
    }];
}
