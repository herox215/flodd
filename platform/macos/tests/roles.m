// Asks `gallery` what VoiceOver asks, from inside of the app: menus, groups, forms, tables, and the actions of a row that is swiped.
// run.sh links it into the app. It ends the app with 0, or with 1 and the line that failed.
#import "../../desktop/desk.h"
#import "../window.h"

static int failed;
#define CHECK(is, ...) do { if (!(is)) { failed = 1; fprintf(stderr, "roles.m:%d: %s", __LINE__, #is); fprintf(stderr, " " __VA_ARGS__); fputc('\n', stderr); } } while (0)

// Lets the app draw, and so tell what it shows now. The system gives no frames to a window that nobody sees, such as on a locked Mac.
static void rest(double seconds) {
    NSDate *end = [NSDate dateWithTimeIntervalSinceNow:seconds];
    while (end.timeIntervalSinceNow > 0) {
        const bool seen = window_view().window.occlusionState & NSWindowOcclusionStateVisible;
        if (!seen && desk_frame(face_now(), NULL, 0, NULL) & (FL_CHANGED | FL_REWORDED)) reader_changed();
        [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.01]];
    }
}

// A text is its value here, and has no other name.
static NSAccessibilityElement *part(NSString *name) {
    for (NSAccessibilityElement *one in reader_parts()) if ([one.accessibilityLabel isEqual:name] || ([one.accessibilityValue isKindOfClass:NSString.class] && [one.accessibilityValue isEqual:name])) return one;
    return nil;
}

// The names of the pages stand in their titles too, and those do nothing.
static void turn_to(NSString *page) {
    bool went = false;
    for (NSAccessibilityElement *one in reader_parts()) if (!went && [one.accessibilityLabel isEqual:page]) went = [one accessibilityPerformPress];
    CHECK(went, "(%s)", page.UTF8String);
    rest(0.6);
}

static bool tells(NSAccessibilityElement *one, SEL what) { return [one isAccessibilitySelectorAllowed:what]; }

static void groups(void) {
    CHECK([part(@"Medium").accessibilityRole isEqual:NSAccessibilityRadioButtonRole] && [part(@"Medium").accessibilityValue isEqual:@1]);
    CHECK([part(@"Large") accessibilityPerformPress]);
    rest(0.4);
    CHECK([part(@"Medium").accessibilityValue isEqual:@0] && [part(@"Large").accessibilityValue isEqual:@1]);
    CHECK(!tells(part(@"Large"), @selector(isAccessibilityExpanded)) && !tells(part(@"Large"), @selector(isAccessibilityRequired)));
}

static void rows(void) {
    turn_to(@"Gestures");
    NSArray<NSAccessibilityCustomAction *> *own = part(@"Invoice").accessibilityCustomActions;
    CHECK(own.count == 1 && [own.firstObject.name isEqual:@"Delete"], "(%lu)", (unsigned long)own.count);
    CHECK(own.firstObject.handler && own.firstObject.handler());
    rest(0.6);
    CHECK(!part(@"Invoice") && part(@"Invitation").accessibilityCustomActions.count == 1);
}

static void tables(void) {
    turn_to(@"Grid");
    // Only what is in sight is told.
    const CGSize size = window_view().bounds.size;
    for (int tries = 0; tries < 20 && !part(@"Bread"); tries++) { desk_wheel(false, 0, (float)size.width / 2, (float)size.height / 2, 100, 0); rest(0.1); }
    // The head of a column that sorts holds a button.
    CHECK([part(@"Bread").accessibilityRole isEqual:NSAccessibilityStaticTextRole] && [part(@"Amount").accessibilityRole isEqual:NSAccessibilityButtonRole]);
}

static void forms(void) {
    turn_to(@"Notices");
    CHECK(part(@"Email") && !part(@"Email").accessibilityHelp && tells(part(@"Email"), @selector(isAccessibilityRequired)) && part(@"Email").accessibilityRequired);
    CHECK([part(@"Check") accessibilityPerformPress]);
    rest(0.4);
    CHECK([part(@"Email").accessibilityHelp isEqual:@"The @ is missing here."], "(%s)", part(@"Email").accessibilityHelp.UTF8String);
}

// Gets what the reader did not say.
static void unheard(const char *text, size_t len, bool urgent) { (void)urgent; CHECK(false, "(%.*s)", (int)len, text); }

static void menus(void) {
    CHECK(tells(part(@"Menu"), @selector(isAccessibilityExpanded)) && !part(@"Menu").accessibilityExpanded);
    CHECK([part(@"Menu") accessibilityPerformPress]);
    rest(0.4);
    CHECK([part(@"By name").accessibilityValue isEqual:@1] && [part(@"By date").accessibilityValue isEqual:@0]);
    // It stands alone until it closes.
    CHECK(!part(@"Lose the connection") && [part(@"Refresh") accessibilityPerformPress]);
    rest(0.4);
    CHECK([part(@"Lose the connection") accessibilityPerformPress]);
    // VoiceOver may ask for the new list before it is told of it, and still hears the news.
    for (int tries = 0; tries < 100 && !part(@"No connection"); tries++) rest(0.01);
    CHECK([part(@"No connection").accessibilityRole isEqual:NSAccessibilityStaticTextRole]);
    rest(0.4);
    desk_heard(unheard);
}

// From a timer, because the work of the main queue waits for the block that it runs now.
__attribute__((constructor)) static void start(void) {
    __block int tries = 0;
    [NSTimer scheduledTimerWithTimeInterval:0.1 repeats:YES block:^(NSTimer *timer) {
        if (!desk_app || !window_view().window || !part(@"Medium")) { if (++tries < 200) return; fputs("the app shows nothing\n", stderr); exit(1); }
        [timer invalidate];
        rest(0.5);
        groups();
        rows();
        tables();
        forms();
        menus();
        fputs(failed ? "failed\n" : "ok\n", stderr);
        exit(failed);
    }];
}
