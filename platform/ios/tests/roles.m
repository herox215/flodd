// Asks `gallery` what VoiceOver asks, from inside of the app: actions, menus, forms, tables and what is said at once. See window.m.
#import "../../desktop/desk.h"
#import "../window.h"
#import <Accessibility/Accessibility.h>
#include <dlfcn.h>

static int failed;
#define CHECK(is, ...) do { if (!(is)) { failed = 1; fprintf(stderr, "roles.m:%d: %s", __LINE__, #is); fprintf(stderr, " " __VA_ARGS__); fputc('\n', stderr); } } while (0)

// This stands in the place of UIKit's, so the test hears what VoiceOver is told: what came, and the name of the part or the text, a line for each.
static NSMutableString *told;
void UIAccessibilityPostNotification(UIAccessibilityNotifications notice, id what) {
    NSString *text = [what isKindOfClass:UIAccessibilityElement.class] ? [what accessibilityLabel] : [what isKindOfClass:NSAttributedString.class] ? [what string] : what;
    [told appendFormat:@"%s %@\n", notice == UIAccessibilityScreenChangedNotification ? "screen" : notice == UIAccessibilityLayoutChangedNotification ? "layout" : "say", text ?: @""];
    ((void (*)(UIAccessibilityNotifications, id))dlsym(RTLD_NEXT, "UIAccessibilityPostNotification"))(notice, what);
}
static bool heard(NSString *line) { return [told containsString:[line stringByAppendingString:@"\n"]]; }
#define HEARD(line) CHECK(heard(line), "(%s)", told.UTF8String)

// Lets the app draw, and so tell what it shows now.
static void rest(double seconds) { [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:seconds]]; }

static UIAccessibilityElement *part(NSString *name) {
    for (UIAccessibilityElement *one in reader_parts()) if ([one.accessibilityLabel isEqual:name]) return one;
    return nil;
}

// The names of the pages stand in their titles too, and those do nothing.
static void turn_to(NSString *page) {
    bool went = false;
    for (UIAccessibilityElement *one in reader_parts()) if (!went && [one.accessibilityLabel isEqual:page]) went = [one accessibilityActivate];
    CHECK(went, "(%s)", page.UTF8String);
    rest(0.6);
}

// From reader.m.
@interface FloddPart : UIAccessibilityElement <AXCustomContentProvider>
@property(nonatomic) Sense sense;
@end

static bool ring_on(NSString *name) {
    const Sense s = ((FloddPart *)part(name)).sense;
    return desk_ring() && desk_ring() == ((uint64_t)s.id[1] << 32 | s.id[0]);
}

// Before the first key of a keyboard, Tab goes on from what VoiceOver pressed or went to.
static void places(void) {
    CHECK([part(@"Filled") accessibilityActivate]);
    CHECK(!desk_ring());
    desk_key(KEY_TAB, false);
    rest(0.1);
    CHECK(ring_on(@"Tonal"));
    desk_pointer(EVENT_DOWN, 1, 1, 1, false);
    desk_pointer(EVENT_UP, 1, 1, 1, false);
    rest(0.1);
    [part(@"Tonal") accessibilityElementDidBecomeFocused];
    CHECK(!desk_ring());
    desk_key(KEY_TAB, false);
    rest(0.1);
    CHECK(ring_on(@"Outlined"));
    desk_pointer(EVENT_DOWN, 1, 1, 1, false);
    desk_pointer(EVENT_UP, 1, 1, 1, false);
    rest(0.1);
}

// VoiceOver counts tabs, and says the name of a group, of what goes around them.
static void groups(void) {
    id size = part(@"Small").accessibilityContainer;
    CHECK(![size isAccessibilityElement] && [[size accessibilityLabel] isEqual:@"Size"] && [size accessibilityContainerType] == UIAccessibilityContainerTypeSemanticGroup);
    CHECK([[size accessibilityElements] indexOfObject:part(@"Large")] == 2);
    id bar = part(@"Lists").accessibilityContainer;
    CHECK([bar accessibilityTraits] & UIAccessibilityTraitTabBar && [bar accessibilityContainerType] == UIAccessibilityContainerTypeLandmark);
    turn_to(@"Lists");
    CHECK([part(@"Files").accessibilityContainer accessibilityTraits] & UIAccessibilityTraitTabBar);
    // From the view down there is a way to each part.
    NSMutableArray *ways = [NSMutableArray arrayWithArray:window_view().accessibilityElements];
    NSUInteger found = 0;
    for (NSUInteger i = 0; i < ways.count; i++) { [ways addObjectsFromArray:[ways[i] accessibilityElements] ?: @[]]; found += [ways[i] isAccessibilityElement]; }
    CHECK(found == reader_parts().count, "(%lu)", (unsigned long)found);
    turn_to(@"Grid");
    // What is below the edge is there, with its place, and a finger finds what it is on.
    const CGRect bounds = window_view().bounds;
    bool below = false;
    for (UIAccessibilityElement *one in reader_parts()) {
        const CGRect box = one.accessibilityFrameInContainerSpace;
        if (box.origin.y >= bounds.size.height) below = true;
        else if (CGRectContainsRect(bounds, box) && one.accessibilityTraits & UIAccessibilityTraitSelected) CHECK(reader_hit(CGPointMake(CGRectGetMidX(box), CGRectGetMidY(box))) == one, "(%s)", one.accessibilityLabel.UTF8String);
    }
    CHECK(below);
    // What VoiceOver goes to does not end up at the edge, where it would take it for the last one.
    UIAccessibilityElement *away = part(@"Table");
    [away accessibilityElementDidBecomeFocused];
    rest(0.3);
    CHECK(CGRectGetMaxY(away.accessibilityFrameInContainerSpace) < bounds.size.height * 0.8, "(%g of %g)", CGRectGetMaxY(away.accessibilityFrameInContainerSpace), bounds.size.height);
    // Two fingers that draw a Z go back, but not from the start.
    CHECK([window_view() accessibilityPerformEscape]);
    rest(0.6);
    CHECK(part(@"Filled") && ![window_view() accessibilityPerformEscape]);
}

static void rows(void) {
    turn_to(@"Gestures");
    UIAccessibilityElement *row = part(@"Invoice");
    CHECK(row.accessibilityCustomActions.count == 1 && [row.accessibilityCustomActions.firstObject.name isEqual:@"Delete"], "(%lu)", (unsigned long)row.accessibilityCustomActions.count);
    UIAccessibilityCustomAction *one = row.accessibilityCustomActions.firstObject;
    told = [NSMutableString string];
    CHECK(one.actionHandler && one.actionHandler(one));
    rest(0.6);
    // The next row takes its place.
    HEARD(@"layout Holiday photos");
    CHECK(!part(@"Invoice") && part(@"Invitation").accessibilityCustomActions.count == 1);
    // The keys of a keyboard go along when they are in use.
    desk_key(KEY_TAB, false);
    const uint64_t ring = desk_ring();
    one = part(@"Invitation").accessibilityCustomActions.firstObject;
    CHECK(ring && one.actionHandler(one));
    rest(0.6);
    CHECK(desk_ring() && desk_ring() != ring);
}

static void handles(void) {
    const CGSize size = window_view().bounds.size;
    UIAccessibilityElement *handle = part(@"Move Milk");
    CHECK([handle.accessibilityValue isEqual:@"2"], "(%s)", handle.accessibilityValue.UTF8String);
    [handle accessibilityDecrement];
    rest(0.6);
    CHECK(part(@"Move Milk") == handle && [handle.accessibilityValue isEqual:@"3"], "(%s)", handle.accessibilityValue.UTF8String);
    // The actions of a row that is out of sight are not those of something else.
    for (int tries = 0; tries < 10; tries++) { desk_wheel(false, 0, (float)size.width / 2, (float)size.height / 2, 100, 0); rest(0.1); }
    for (UIAccessibilityElement *one in reader_parts()) CHECK(one == part(@"Holiday photos") || !one.accessibilityCustomActions.count, "(%s)", one.accessibilityLabel.UTF8String);
}

static void tables(void) {
    told = [NSMutableString string];
    turn_to(@"Grid");
    // The way there stays on the screen, and so does VoiceOver.
    HEARD(@"say Grid");
    CHECK(![told containsString:@"screen"]);
    // All of the page is there, also what nobody has scrolled to. The app says what the value of a slider stands for.
    CHECK([part(@"Lowest price").accessibilityValue hasSuffix:@" €"], "(%s)", part(@"Lowest price").accessibilityValue.UTF8String);
    UIAccessibilityElement *name = part(@"Bread");
    CHECK([name.accessibilityValue isEqual:@"Item"], "(%s)", name.accessibilityValue.UTF8String);
    CHECK(name.accessibilityTraits & UIAccessibilityTraitStaticText && !part(@"Amount").accessibilityValue);
    CHECK([part(@"Item").accessibilityValue isEqual:@"↑"] && [part(@"Item") accessibilityActivate], "(%s)", part(@"Item").accessibilityValue.UTF8String);
    rest(0.4);
    CHECK([part(@"Item").accessibilityValue isEqual:@"↓"], "(%s)", part(@"Item").accessibilityValue.UTF8String);
}

static void forms(void) {
    turn_to(@"Notices");
    CHECK(part(@"Email") && !part(@"Email").accessibilityHint);
    // It must be filled in, which is no part of its name.
    CHECK(((FloddPart *)part(@"Email")).accessibilityCustomContent.count == 1 && !((FloddPart *)part(@"Check")).accessibilityCustomContent.count);
    // The texts are English, which a system in English need not hear.
    CHECK([NSLocale.preferredLanguages.firstObject hasPrefix:@"en"] ? !part(@"Email").accessibilityLanguage : [part(@"Email").accessibilityLanguage isEqual:@"en"], "(%s)", part(@"Email").accessibilityLanguage.UTF8String);
    CHECK([part(@"Check") accessibilityActivate]);
    rest(0.4);
    CHECK([part(@"Email").accessibilityHint isEqual:@"The @ is missing here."], "(%s)", part(@"Email").accessibilityHint.UTF8String);
}

// Gets what the reader did not say.
static void unheard(const char *text, size_t len, bool urgent) { (void)urgent; CHECK(false, "(%.*s)", (int)len, text); }

static void menus(void) {
#if __IPHONE_OS_VERSION_MAX_ALLOWED >= 180000
    if (@available(iOS 18, *)) CHECK(part(@"Menu").accessibilityExpandedStatus == UIAccessibilityExpandedStatusCollapsed && part(@"Check").accessibilityExpandedStatus == UIAccessibilityExpandedStatusUnsupported);
#endif
    told = [NSMutableString string];
    CHECK([part(@"Menu") accessibilityActivate]);
    rest(0.4);
    // The choice that is on is where to begin.
    HEARD(@"screen By name");
    CHECK(part(@"By name").accessibilityTraits & UIAccessibilityTraitSelected && !(part(@"By date").accessibilityTraits & UIAccessibilityTraitSelected));
    CHECK(!part(@"Check"));
    told = [NSMutableString string];
    CHECK([part(@"Archive") accessibilityActivate]);
    // VoiceOver may ask for the new list before it is told of it, and still hears the news.
    for (int tries = 0; tries < 100 && !part(@"Note archived"); tries++) rest(0.01);
    CHECK(part(@"Note archived").accessibilityTraits & UIAccessibilityTraitStaticText);
    rest(0.4);
    // Back to what opened it, and then what came of it.
    CHECK([told containsString:@"screen Menu\nsay Note archived, Undo\n"], "(%s)", told.UTF8String);
    desk_heard(unheard);
}

// From a timer, because the work of the main queue waits for the block that it runs now.
__attribute__((constructor)) static void start(void) {
    __block int tries = 0;
    [NSTimer scheduledTimerWithTimeInterval:0.1 repeats:YES block:^(NSTimer *timer) {
        if (!desk_app || !part(@"Gallery")) { if (++tries < 200) return; fputs("the app shows nothing\n", stderr); exit(1); }
        [timer invalidate];
        rest(0.5);
        places();
        groups();
        rows();
        handles();
        tables();
        forms();
        menus();
        fputs(failed ? "failed\n" : "ok\n", stderr);
        exit(failed);
    }];
}
