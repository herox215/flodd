// Catches the mouse on a Mac, for packages/flodd/extras/device/caught.blood.
#import "../desktop/desk.h"
#import "window.h"

enum { NOTCH = 100 }; // what a notch of the wheel counts, as on the other systems. macOS itself counts more the faster it turns.

static id ears, other; // hear the mouse and Escape while it is caught, and that another window comes

// What the app gets to hear, and nothing else of the window does.
static bool hears(NSEvent *event) {
    static const uint32_t bits[] = {1, 2, 4, 8, 16};
    switch (event.type) {
    case NSEventTypeKeyDown:
        if (event.keyCode != 53) return false; // Escape
        desk_freed(RESULT_DISMISSED);
        return true;
    case NSEventTypeScrollWheel: {
        double way = event.scrollingDeltaY;
        desk_mouse(0, 0, (float)(event.hasPreciseScrollingDeltas ? -way : way > 0 ? -NOTCH : way < 0 ? NOTCH : 0));
        return true;
    }
    case NSEventTypeLeftMouseDown: case NSEventTypeRightMouseDown: case NSEventTypeOtherMouseDown:
    case NSEventTypeLeftMouseUp: case NSEventTypeRightMouseUp: case NSEventTypeOtherMouseUp: {
        bool down = event.type == NSEventTypeLeftMouseDown || event.type == NSEventTypeRightMouseDown || event.type == NSEventTypeOtherMouseDown;
        if (event.buttonNumber < 5) desk_button(bits[event.buttonNumber], down);
        return true;
    }
    default: desk_mouse((float)event.deltaX, (float)event.deltaY, 0); return true;
    }
}

// A click goes to what is under the mouse, even while nobody sees it, so it has to be over the app.
static void bring(NSView *view) {
    NSWindow *window = view.window;
    NSRect all = view.bounds;
    if (NSPointInRect([view convertPoint:window.mouseLocationOutsideOfEventStream fromView:nil], all)) return;
    NSPoint to = [window convertPointToScreen:[view convertPoint:NSMakePoint(NSMidX(all), NSMidY(all)) toView:nil]];
    CGWarpMouseCursorPosition(CGPointMake(to.x, CGDisplayBounds(CGMainDisplayID()).size.height - to.y));
}

void face_catch(bool on) {
    NSWindow *window = window_view().window;
    if (ears) {
        [NSEvent removeMonitor:ears];
        [NSNotificationCenter.defaultCenter removeObserver:other];
        ears = other = nil;
        CGAssociateMouseAndMouseCursorPosition(true);
        [NSCursor unhide];
    }
    if (!on) return;
    if (!NSApp.active || !window.keyWindow) { desk_freed(RESULT_DISMISSED); return; }
    bring(window_view());
    CGAssociateMouseAndMouseCursorPosition(false);
    [NSCursor hide];
    window.acceptsMouseMovedEvents = YES;
    ears = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskMouseMoved | NSEventMaskLeftMouseDragged | NSEventMaskRightMouseDragged | NSEventMaskOtherMouseDragged | NSEventMaskScrollWheel
        | NSEventMaskLeftMouseDown | NSEventMaskLeftMouseUp | NSEventMaskRightMouseDown | NSEventMaskRightMouseUp | NSEventMaskOtherMouseDown | NSEventMaskOtherMouseUp | NSEventMaskKeyDown
                                                 handler:^NSEvent *(NSEvent *event) { return hears(event) ? nil : event; }];
    other = [NSNotificationCenter.defaultCenter addObserverForName:NSWindowDidResignKeyNotification object:window queue:nil
                                                        usingBlock:^(NSNotification *lost) { (void)lost; desk_freed(RESULT_DISMISSED); }];
    desk_caught();
}
