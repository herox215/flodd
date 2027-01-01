// Asks `gallery` what VoiceOver asks, from inside of the app: menus, groups, forms, tables, and the actions of a row that is swiped.
// run.sh links it into the app. It ends the app with 0, or with 1 and the line that failed.
#import "../../desktop/desk.h"
#import "../window.h"
#include <dlfcn.h>

static int failed;
#define CHECK(is, ...) do { if (!(is)) { failed = 1; fprintf(stderr, "roles.m:%d: %s", __LINE__, #is); fprintf(stderr, " " __VA_ARGS__); fputc('\n', stderr); } } while (0)

// These stand in the place of AppKit's, so the test hears what VoiceOver is told: the notice and the name of the part, a line for each.
static NSMutableString *told;
static void hear(NSString *notice, id part, NSDictionary *info) {
    id named = [info[NSAccessibilityUIElementsKey] firstObject] ?: part;
    NSString *text = info[NSAccessibilityAnnouncementKey] ?: [named isKindOfClass:NSAccessibilityElement.class] ? [named accessibilityLabel] ?: [named accessibilityValue] : @"";
    [told appendFormat:@"%@ %@\n", notice, text];
}
void NSAccessibilityPostNotificationWithUserInfo(id part, NSAccessibilityNotificationName notice, NSDictionary *info) {
    hear(notice, part, info);
    ((void (*)(id, NSString *, NSDictionary *))dlsym(RTLD_NEXT, "NSAccessibilityPostNotificationWithUserInfo"))(part, notice, info);
}
void NSAccessibilityPostNotification(id part, NSAccessibilityNotificationName notice) {
    hear(notice, part, nil);
    ((void (*)(id, NSString *))dlsym(RTLD_NEXT, "NSAccessibilityPostNotification"))(part, notice);
}
static NSUInteger times(NSString *line) { return [told componentsSeparatedByString:[line stringByAppendingString:@"\n"]].count - 1; }
static bool heard(NSString *line) { return [told containsString:[line stringByAppendingString:@"\n"]]; }
#define HEARD(line) CHECK(heard(line), "(%s)", told.UTF8String)

// Lets the app draw, and so tell what it shows now. The system gives no frames to a window that nobody sees, such as on a locked Mac.
static void rest(double seconds) {
    NSDate *end = [NSDate dateWithTimeIntervalSinceNow:seconds];
    while (end.timeIntervalSinceNow > 0) {
        const bool seen = window_view().window.occlusionState & NSWindowOcclusionStateVisible;
        if (!seen && desk_frame(face_now(), NULL, 0, NULL) & (FRAME_CHANGED | FRAME_REWORDED)) reader_changed();
        [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.01]];
    }
}

// From reader.m, to make one that the app does not show.
@interface FloddPart : NSAccessibilityElement
@property(nonatomic) Sense sense;
@end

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

// Where nothing is, which also ends the use of the keys.
static void click(void) {
    desk_pointer(EVENT_DOWN, 1, 1, 1, true);
    desk_pointer(EVENT_UP, 1, 1, 1, true);
    rest(0.1);
    CHECK(!desk_ring());
}

static NSString *tab(void) {
    desk_key(KEY_TAB, false);
    rest(0.1);
    CHECK(desk_ring());
    return [reader_focus() accessibilityLabel];
}

// Before the first key, Tab goes on from what VoiceOver pressed or went to.
static void places(void) {
    CHECK([part(@"Filled") accessibilityPerformPress]);
    CHECK(!desk_ring() && [tab() isEqual:@"Tonal"], "(%s)", [reader_focus() accessibilityLabel].UTF8String);
    click();
    part(@"Buttons").accessibilityFocused = YES;
    CHECK(!desk_ring() && [tab() isEqual:@"Filled"], "(%s)", [reader_focus() accessibilityLabel].UTF8String);
    // Someone who clicks begins at the top.
    click();
    CHECK([part(@"Filled") accessibilityPerformPress]);
    click();
    tab();
    CHECK(reader_focus() == reader_parts().firstObject, "(%s)", [reader_focus() accessibilityLabel].UTF8String);
    click();
}

static void groups(void) {
    CHECK([part(@"Medium").accessibilityRole isEqual:NSAccessibilityRadioButtonRole] && [part(@"Medium").accessibilityValue isEqual:@1]);
    told = [NSMutableString string];
    CHECK([part(@"Large") accessibilityPerformPress]);
    rest(0.4);
    HEARD(@"AXValueChanged Large");
    CHECK([part(@"Medium").accessibilityValue isEqual:@0] && [part(@"Large").accessibilityValue isEqual:@1]);
    told = [NSMutableString string];
    CHECK([part(@"Dark mode") accessibilityPerformPress]);
    rest(0.4);
    HEARD(@"AXValueChanged Dark mode");
    CHECK(!heard(@"AXFocusedUIElementChanged Dark mode"));
    CHECK(!tells(part(@"Large"), @selector(isAccessibilityExpanded)) && !tells(part(@"Large"), @selector(isAccessibilityRequired)));
}

static void needs(void) {
    FloddPart *box = [FloddPart new];
    box.sense = (Sense){.role = ROLE_CHECKBOX, .flags = FLAG_TAPS};
    CHECK(!tells(box, @selector(isAccessibilityRequired)));
    box.sense = (Sense){.role = ROLE_CHECKBOX, .flags = FLAG_TAPS | FLAG_NEEDED};
    CHECK(tells(box, @selector(isAccessibilityRequired)) && box.accessibilityRequired);
}

static void tab_to(NSString *name) {
    for (int tries = 0; tries < 60 && !(desk_ring() && [[reader_focus() accessibilityLabel] isEqual:name]); tries++) { desk_key(KEY_TAB, false); rest(0.05); }
    CHECK(desk_ring() && [[reader_focus() accessibilityLabel] isEqual:name], "(%s)", name.UTF8String);
}

static void rows(void) {
    turn_to(@"Gestures");
    NSArray<NSAccessibilityCustomAction *> *own = part(@"Invoice").accessibilityCustomActions;
    CHECK(own.count == 1 && [own.firstObject.name isEqual:@"Delete"], "(%lu)", (unsigned long)own.count);
    told = [NSMutableString string];
    CHECK(own.firstObject.handler && own.firstObject.handler());
    rest(0.6);
    // The next row takes its place.
    HEARD(@"AXFocusedUIElementChanged Holiday photos");
    CHECK(!part(@"Invoice") && part(@"Invitation").accessibilityCustomActions.count == 1);
    // The keys go along, and on from there.
    tab_to(@"Invitation");
    rest(0.6); // the page glides back to it
    CHECK(part(@"Invitation").accessibilityCustomActions.firstObject.handler());
    rest(0.6);
    CHECK(reader_focus() == part(@"Holiday photos"));
    desk_key(KEY_TAB, false);
    rest(0.1);
    CHECK(desk_ring() && reader_focus() != part(@"Holiday photos"), "(%s)", [reader_focus() accessibilityLabel].UTF8String);
}

static void handles(void) {
    const CGSize size = window_view().bounds.size;
    for (int tries = 0; tries < 20 && !part(@"Move Apples"); tries++) { desk_wheel(false, 0, (float)size.width / 2, (float)size.height / 2, 100, 0); rest(0.1); }
    NSAccessibilityElement *handle = part(@"Move Milk");
    CHECK([handle.accessibilityValue isEqual:@2] && [handle.accessibilityMinValue isEqual:@1] && [handle.accessibilityMaxValue isEqual:@5], "(%s)", [handle.accessibilityValue description].UTF8String);
    told = [NSMutableString string];
    CHECK([handle accessibilityPerformDecrement]);
    rest(0.6);
    HEARD(@"AXValueChanged Move Milk");
    CHECK(part(@"Move Milk") == handle && [handle.accessibilityValue isEqual:@3], "(%s)", [handle.accessibilityValue description].UTF8String);
    // While the row glides to its place, VoiceOver hears of its new number and not again and again of its handle.
    tab_to(@"Move Milk");
    rest(0.6);
    told = [NSMutableString string];
    desk_key(KEY_DOWN, false);
    rest(0.6);
    CHECK([handle.accessibilityValue isEqual:@4] && times(@"AXValueChanged Move Milk") == 1 && !times(@"AXFocusedUIElementChanged Move Milk"), "(%s)", told.UTF8String);
    // The actions of a row that is out of sight are not those of something else.
    for (int tries = 0; tries < 40 && part(@"Holiday photos"); tries++) { desk_wheel(false, 0, (float)size.width / 2, (float)size.height / 2, 100, 0); rest(0.1); }
    CHECK(!part(@"Holiday photos"));
    for (NSAccessibilityElement *one in reader_parts()) CHECK(!one.accessibilityCustomActions.count, "(%s)", one.accessibilityLabel.UTF8String);
}

static void tables(void) {
    told = [NSMutableString string];
    turn_to(@"Grid");
    // The way there stays on the screen, and so does VoiceOver.
    HEARD(@"AXAnnouncementRequested Grid");
    CHECK([[reader_focus() accessibilityLabel] isEqual:@"Grid"]);
    // Only what is in sight is told.
    const CGSize size = window_view().bounds.size;
    for (int tries = 0; tries < 20 && !part(@"Bread"); tries++) { desk_wheel(false, 0, (float)size.width / 2, (float)size.height / 2, 100, 0); rest(0.1); }
    // The head of a column that sorts holds a button.
    CHECK([part(@"Bread").accessibilityRole isEqual:NSAccessibilityStaticTextRole] && [part(@"Amount").accessibilityRole isEqual:NSAccessibilityButtonRole]);
    CHECK([part(@"Bread").accessibilityLabel isEqual:@"Item"], "(%s)", part(@"Bread").accessibilityLabel.UTF8String);
    CHECK(part(@"Item").accessibilitySortDirection == NSAccessibilitySortDirectionAscending && [part(@"Item").accessibilitySubrole isEqual:NSAccessibilitySortButtonSubrole]);
    CHECK(tells(part(@"Item"), @selector(accessibilitySortDirection)) && !tells(part(@"Amount"), @selector(accessibilitySortDirection)));
    told = [NSMutableString string];
    CHECK([part(@"Item") accessibilityPerformPress]);
    rest(0.4);
    HEARD(@"AXAnnouncementRequested ↓");
    CHECK(part(@"Item").accessibilitySortDirection == NSAccessibilitySortDirectionDescending);
}

static void sliders(void) {
    tab_to(@"Lowest price");
    const double was = [[reader_focus() accessibilityValue] doubleValue];
    NSAccessibilityElement *low = part(@"Lowest price");
    desk_key(KEY_UP, false);
    rest(0.3);
    const double more = [low.accessibilityValue doubleValue];
    CHECK(more > was, "(%f)", more);
    desk_key(KEY_RIGHT, false);
    rest(0.3);
    CHECK([low.accessibilityValue doubleValue] > more);
    // The app says what the value stands for.
    CHECK([low.accessibilityValueDescription isEqual:@"2 €"] && tells(low, @selector(accessibilityValueDescription)), "(%s)", low.accessibilityValueDescription.UTF8String);
    CHECK(!tells(part(@"Item"), @selector(accessibilityValueDescription)));
    desk_key(KEY_DOWN, false);
    rest(0.3);
    CHECK(fabs([low.accessibilityValue doubleValue] - more) < 0.001);
    desk_key(KEY_LEFT, false);
    rest(0.3);
    CHECK(fabs([low.accessibilityValue doubleValue] - was) < 0.001 && reader_focus() == low);
}

static void forms(void) {
    turn_to(@"Notices");
    // Tab goes into a field, and VoiceOver hears its name then, once.
    tab_to(@"Choose a day");
    desk_key(KEY_TAB, false);
    rest(0.4);
    told = [NSMutableString string];
    desk_key(KEY_TAB, false);
    rest(0.4);
    CHECK(desk_field()->id && times(@"AXFocusedUIElementChanged Search a country") == 1 && [told componentsSeparatedByString:@"AXFocusedUIElementChanged"].count == 2, "(%s)", told.UTF8String);
    desk_key(KEY_ESCAPE, false);
    rest(0.2);
    CHECK([part(@"Password").accessibilitySubrole isEqual:NSAccessibilitySecureTextFieldSubrole] && !part(@"Email").accessibilitySubrole);
    CHECK(part(@"Email") && !part(@"Email").accessibilityHelp && tells(part(@"Email"), @selector(isAccessibilityRequired)) && part(@"Email").accessibilityRequired);
    CHECK([part(@"Check") accessibilityPerformPress]);
    rest(0.4);
    CHECK([part(@"Email").accessibilityHelp isEqual:@"The @ is missing here."], "(%s)", part(@"Email").accessibilityHelp.UTF8String);
    // The text that came before the button gave it another number, and Tab still goes on from it.
    CHECK(!desk_ring());
    tab();
    CHECK(reader_focus() != part(@"Check"));
    desk_key(KEY_TAB, true);
    rest(0.1);
    CHECK(reader_focus() == part(@"Check"), "(%s)", [reader_focus() accessibilityLabel].UTF8String);
    const CGSize size = window_view().bounds.size;
    desk_wheel(false, 0, (float)size.width / 2, (float)size.height / 2, -5000, 0);
    rest(0.2);
}

// Gets what the reader did not say.
static void unheard(const char *text, size_t len, bool urgent) { (void)urgent; CHECK(false, "(%.*s)", (int)len, text); }

static void menus(void) {
    CHECK(tells(part(@"Menu"), @selector(isAccessibilityExpanded)) && !part(@"Menu").accessibilityExpanded);
    told = [NSMutableString string];
    CHECK([part(@"Menu") accessibilityPerformPress]);
    rest(0.4);
    // The choice that is on is where to begin.
    HEARD(@"AXLayoutChanged By name");
    HEARD(@"AXFocusedUIElementChanged By name");
    CHECK([part(@"By name").accessibilityValue isEqual:@1] && [part(@"By date").accessibilityValue isEqual:@0]);
    // It stands alone until it closes.
    CHECK(!part(@"Lose the connection") && [part(@"Refresh") accessibilityPerformPress]);
    told = [NSMutableString string];
    rest(0.4);
    // Back to what opened it.
    HEARD(@"AXFocusedUIElementChanged Menu");
    CHECK(reader_focus() == part(@"Menu"));
    // The same with the keys, whose ring is gone while the menu is open.
    for (int tries = 0; tries < 20 && !(desk_ring() && [[reader_focus() accessibilityLabel] isEqual:@"Menu"]); tries++) { desk_key(KEY_TAB, false); rest(0.05); }
    CHECK(desk_ring());
    told = [NSMutableString string];
    desk_key(KEY_ENTER, false);
    rest(0.4);
    HEARD(@"AXFocusedUIElementChanged By name");
    told = [NSMutableString string];
    desk_key(KEY_ESCAPE, false);
    rest(0.4);
    HEARD(@"AXFocusedUIElementChanged Menu");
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
        places();
        groups();
        needs();
        rows();
        handles();
        tables();
        sliders();
        forms();
        menus();
        fputs(failed ? "failed\n" : "ok\n", stderr);
        exit(failed);
    }];
}
