// The orders of packages/flodd/extras/device/gear.blood that need the window. The others are in ../apple/gear.m.
#import "../desktop/desk.h"
#import "../apple/gear.h"
#import "window.h"

void gear_pick(uint32_t id, NSArray<UTType *> *types) {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.allowedContentTypes = types;
    [panel beginSheetModalForWindow:window_view().window completionHandler:^(NSModalResponse pressed) { gear_picked(id, pressed == NSModalResponseOK ? panel.URL : nil); }];
}

void gear_buzz(void) { [NSHapticFeedbackManager.defaultPerformer performFeedbackPattern:NSHapticFeedbackPatternLevelChange performanceTime:NSHapticFeedbackPerformanceTimeNow]; }

void gear_awake(bool on) {
    static id held;
    if (held) [NSProcessInfo.processInfo endActivity:held];
    held = on ? [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityIdleDisplaySleepDisabled | NSActivityUserInitiated reason:@"Something is read or watched"] : nil;
}

// The system forgets a change that comes while the window still moves, so that one waits until it has come to rest.
void gear_full(bool on, bool sideways) {
    (void)sideways;
    static bool watched, moves, late, wish;
    NSWindow *window = window_view().window;
    if (!watched) {
        watched = true;
        NSNotificationCenter *news = NSNotificationCenter.defaultCenter;
        for (NSNotificationName name in @[NSWindowWillEnterFullScreenNotification, NSWindowWillExitFullScreenNotification])
            [news addObserverForName:name object:window queue:nil usingBlock:^(NSNotification *n) { (void)n; moves = true; }];
        for (NSNotificationName name in @[NSWindowDidEnterFullScreenNotification, NSWindowDidExitFullScreenNotification])
            [news addObserverForName:name object:window queue:nil usingBlock:^(NSNotification *n) {
                (void)n;
                // Inside this message the system still ignores a change, so it comes one turn later.
                dispatch_async(dispatch_get_main_queue(), ^{
                    moves = false;
                    if (late) { late = false; gear_full(wish, false); }
                });
            }];
    }
    if (moves) { late = true; wish = on; return; }
    if (on != ((window.styleMask & NSWindowStyleMaskFullScreen) != 0)) [window toggleFullScreen:nil];
}
