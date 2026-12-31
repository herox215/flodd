// Asks `gallery` what VoiceOver asks, from inside of the app: actions, menus, forms, tables and what is said at once. See window.m.
#import "../../desktop/desk.h"
#import "../window.h"

static int failed;
#define CHECK(is, ...) do { if (!(is)) { failed = 1; fprintf(stderr, "roles.m:%d: %s", __LINE__, #is); fprintf(stderr, " " __VA_ARGS__); fputc('\n', stderr); } } while (0)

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

static void rows(void) {
    turn_to(@"Gestures");
    UIAccessibilityElement *row = part(@"Invoice");
    CHECK(row.accessibilityCustomActions.count == 1 && [row.accessibilityCustomActions.firstObject.name isEqual:@"Delete"], "(%lu)", (unsigned long)row.accessibilityCustomActions.count);
    UIAccessibilityCustomAction *one = row.accessibilityCustomActions.firstObject;
    CHECK(one.actionHandler && one.actionHandler(one));
    rest(0.6);
    CHECK(!part(@"Invoice") && part(@"Invitation").accessibilityCustomActions.count == 1);
}

static void tables(void) {
    turn_to(@"Grid");
    // Only what is in sight is told.
    const CGSize size = window_view().bounds.size;
    for (int tries = 0; tries < 20 && !part(@"Bread"); tries++) { desk_wheel(false, 0, (float)size.width / 2, (float)size.height / 2, 100, 0); rest(0.1); }
    UIAccessibilityElement *name = part(@"Bread");
    CHECK([name.accessibilityValue isEqual:@"Item"], "(%s)", name.accessibilityValue.UTF8String);
    CHECK(name.accessibilityTraits & UIAccessibilityTraitStaticText && !part(@"Amount").accessibilityValue);
}

static void forms(void) {
    turn_to(@"Notices");
    CHECK(part(@"Email") && !part(@"Email").accessibilityHint);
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
    CHECK([part(@"Menu") accessibilityActivate]);
    rest(0.4);
    CHECK(part(@"By name").accessibilityTraits & UIAccessibilityTraitSelected && !(part(@"By date").accessibilityTraits & UIAccessibilityTraitSelected));
    CHECK(!part(@"Check"));
    CHECK([part(@"Archive") accessibilityActivate]);
    // VoiceOver may ask for the new list before it is told of it, and still hears the news.
    for (int tries = 0; tries < 100 && !part(@"Note archived"); tries++) rest(0.01);
    CHECK(part(@"Note archived").accessibilityTraits & UIAccessibilityTraitStaticText);
    rest(0.4);
    desk_heard(unheard);
}

// From a timer, because the work of the main queue waits for the block that it runs now.
__attribute__((constructor)) static void start(void) {
    __block int tries = 0;
    [NSTimer scheduledTimerWithTimeInterval:0.1 repeats:YES block:^(NSTimer *timer) {
        if (!desk_app || !part(@"Gallery")) { if (++tries < 200) return; fputs("the app shows nothing\n", stderr); exit(1); }
        [timer invalidate];
        rest(0.5);
        rows();
        tables();
        forms();
        menus();
        fputs(failed ? "failed\n" : "ok\n", stderr);
        exit(failed);
    }];
}
