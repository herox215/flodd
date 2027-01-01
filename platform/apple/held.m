// Gamepads of a Mac, iPhone or iPad, for packages/flodd/core/input/held.blood.
#import <GameController/GameController.h>
#include "desk.h"
#import "window.h"

#if TARGET_OS_OSX
#define LEFT NSApplicationDidResignActiveNotification
#define RETURNED_TO NSApplicationDidBecomeActiveNotification
#else
#define LEFT UIApplicationWillResignActiveNotification
#define RETURNED_TO UIApplicationDidBecomeActiveNotification
#endif

static NSArray *watches;
static NSMutableArray<GCController *> *known; // its place is the number of a gamepad

static void tell(void) {
    char lines[1024] = "", *at = lines, *end = lines + sizeof lines;
    for (NSUInteger i = 0; i < known.count && at < end - 160; i++) {
        GCExtendedGamepad *p = known[i].extendedGamepad;
        if (![GCController.controllers containsObject:known[i]] || !p) continue;
        at += snprintf(at, (size_t)(end - at), "%s%lu", at > lines ? "\n" : "", (unsigned long)i);
        add_stick(&at, end, p.leftThumbstick.xAxis.value, p.leftThumbstick.yAxis.value);
        add_stick(&at, end, p.rightThumbstick.xAxis.value, p.rightThumbstick.yAxis.value);
        at += snprintf(at, (size_t)(end - at), " %ld %ld", lroundf(p.leftTrigger.value * 100), lroundf(p.rightTrigger.value * 100));
        const struct { GCControllerButtonInput *button; const char *name; } buttons[] = {{p.buttonA, "A"}, {p.buttonB, "B"}, {p.buttonX, "X"}, {p.buttonY, "Y"},
            {p.leftShoulder, "L"}, {p.rightShoulder, "R"}, {p.leftTrigger, "L2"}, {p.rightTrigger, "R2"}, {p.buttonOptions, "Select"}, {p.buttonMenu, "Start"},
            {p.leftThumbstickButton, "L3"}, {p.rightThumbstickButton, "R3"}, {p.dpad.up, "Up"}, {p.dpad.down, "Down"}, {p.dpad.left, "Left"}, {p.dpad.right, "Right"}, {p.buttonHome, "Home"}};
        for (size_t b = 0; b < sizeof buttons / sizeof *buttons; b++) if (buttons[b].button.pressed) at += snprintf(at, (size_t)(end - at), " %s", buttons[b].name);
    }
    desk_pads(lines);
}

static void find(void) {
    for (GCController *one in GCController.controllers) {
        if (![known containsObject:one]) {
            NSUInteger gone = [known indexOfObjectPassingTest:^BOOL(GCController *old, NSUInteger i, BOOL *stop) { (void)i; (void)stop; return ![GCController.controllers containsObject:old]; }];
            if (gone == NSNotFound) [known addObject:one]; else known[gone] = one;
        }
        one.extendedGamepad.valueChangedHandler = ^(GCExtendedGamepad *pad, GCControllerElement *what) { (void)pad; (void)what; tell(); };
    }
    tell();
}

void face_controls(bool on) {
    for (id watch in watches) [NSNotificationCenter.defaultCenter removeObserver:watch];
    watches = nil;
    if (!on) {
        for (GCController *one in known) one.extendedGamepad.valueChangedHandler = nil;
        return;
    }
    if (!known) known = [NSMutableArray new];
    NSMutableArray *all = [NSMutableArray new];
    for (NSNotificationName name in @[GCControllerDidConnectNotification, GCControllerDidDisconnectNotification])
        [all addObject:[NSNotificationCenter.defaultCenter addObserverForName:name object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *news) { (void)news; find(); }]];
    // Without the keys of the person no news come, so what was held then would stay.
    [all addObject:[NSNotificationCenter.defaultCenter addObserverForName:LEFT object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *news) { (void)news; desk_pads(""); }]];
    [all addObject:[NSNotificationCenter.defaultCenter addObserverForName:RETURNED_TO object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *news) { (void)news; tell(); }]];
    watches = all;
    dispatch_async(dispatch_get_main_queue(), ^{ if (watches) find(); });
}
