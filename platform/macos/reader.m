// Tells VoiceOver and test tools what the app shows, from the core's list. Until one of them asks, nothing is made.
#import "../desktop/desk.h"
#import "window.h"

// While the picture moves, they hear of it this often, in milliseconds.
enum { PAUSE = 100 };

@interface FloddPart : NSAccessibilityElement
@property(nonatomic) Sense sense;
@property(nonatomic) uint32_t box;
@property(nonatomic, copy) NSString *label, *content, *why;
@end

@implementation FloddPart

static NSAccessibilityRole role_of(const Sense *s) {
    switch (s->role) {
    case ROLE_BUTTON: return NSAccessibilityButtonRole;
    case ROLE_CHECKBOX: case ROLE_SWITCH: return NSAccessibilityCheckBoxRole;
    case ROLE_CHOICE: return NSAccessibilityRadioButtonRole;
    case ROLE_SLIDER: return NSAccessibilitySliderRole;
    case ROLE_PROGRESS: return NSAccessibilityProgressIndicatorRole;
    case ROLE_FIELD: return s->flags & HAS_LINES ? NSAccessibilityTextAreaRole : NSAccessibilityTextFieldRole;
    case ROLE_IMAGE: return NSAccessibilityImageRole;
    case ROLE_LINK: return NSAccessibilityLinkRole;
    case ROLE_HEADING: return @"AXHeading";
    case ROLE_TEXT: case ROLE_STATUS: case ROLE_ALERT: case ROLE_CELL: case ROLE_HEAD: return NSAccessibilityStaticTextRole;
    case ROLE_LIST: return NSAccessibilityListRole;
    default: return NSAccessibilityGroupRole;
    }
}

static bool only_text(const Sense *s) { return s->role == ROLE_TEXT || s->role == ROLE_STATUS || s->role == ROLE_ALERT || s->role == ROLE_CELL || s->role == ROLE_HEAD; }

- (NSAccessibilityRole)accessibilityRole { return role_of(&_sense); }
- (NSAccessibilitySubrole)accessibilitySubrole {
    if (_sense.role == ROLE_CHOICE && _box == ROLE_TABS) return NSAccessibilityTabButtonSubrole;
    return _sense.role == ROLE_SWITCH ? NSAccessibilitySwitchSubrole : nil;
}
- (NSString *)accessibilityLabel { return only_text(&_sense) ? nil : self.label; }
- (id)accessibilityParent { return window_view(); }
- (id)accessibilityWindow { return window_view().window; }
- (id)accessibilityTopLevelUIElement { return window_view().window; }

- (id)accessibilityValue {
    if (only_text(&_sense)) return self.label;
    switch (_sense.role) {
    case ROLE_CHECKBOX: case ROLE_SWITCH: case ROLE_CHOICE: return @((_sense.flags & IS_ON) != 0);
    case ROLE_SLIDER: case ROLE_PROGRESS: return @(_sense.value);
    case ROLE_FIELD: return self.content;
    default: return nil;
    }
}
- (id)accessibilityMinValue { return _sense.role == ROLE_SLIDER || _sense.role == ROLE_PROGRESS ? @0 : nil; }
- (id)accessibilityMaxValue { return _sense.role == ROLE_SLIDER || _sense.role == ROLE_PROGRESS ? @1 : nil; }

// Only of what has these at all.
- (BOOL)isAccessibilitySelectorAllowed:(SEL)what {
    if (what == @selector(isAccessibilityExpanded)) return (_sense.flags & (IS_SHUT | IS_OPEN)) != 0;
    if (what == @selector(isAccessibilityRequired)) return _sense.role == ROLE_FIELD;
    return [super isAccessibilitySelectorAllowed:what];
}
- (BOOL)isAccessibilityExpanded { return (_sense.flags & IS_OPEN) != 0; }
- (BOOL)isAccessibilityRequired { return (_sense.flags & IS_NEEDED) != 0; }
- (NSString *)accessibilityHelp { return self.why; }

- (NSRect)accessibilityFrame {
    NSView *view = window_view();
    NSRect box = NSIntersectionRect(NSMakeRect(_sense.x, _sense.y, _sense.w, _sense.h), view.bounds);
    return [view.window convertRectToScreen:[view convertRect:box toView:nil]];
}

- (BOOL)isAccessibilityFocused { return reader_focus() == self; }
- (void)setAccessibilityFocused:(BOOL)on { if (on && _sense.role == ROLE_FIELD) desk_act(&_sense, ACT_FOCUS, 0); }
- (BOOL)isAccessibilityEnabled { return _sense.role != ROLE_BUTTON || _sense.flags & TAPS; }

- (BOOL)accessibilityPerformPress {
    if (_sense.role == ROLE_FIELD) desk_act(&_sense, ACT_FOCUS, 0);
    else if (_sense.flags & TAPS) desk_act(&_sense, ACT_TAP, 0);
    else return NO;
    return YES;
}
- (BOOL)step:(float)by {
    if (_sense.role != ROLE_SLIDER) return NO;
    desk_act(&_sense, ACT_SET, _sense.value + by);
    return YES;
}
- (BOOL)accessibilityPerformIncrement { return [self step:0.05f]; }
- (BOOL)accessibilityPerformDecrement { return [self step:-0.05f]; }

@end

static NSMutableDictionary<NSNumber *, FloddPart *> *known;
static NSArray<FloddPart *> *parts, *told; // `told` is the list that they last heard of
static bool waiting;

static uint64_t id_of(const Sense *s) { return (uint64_t)s->id[1] << 32 | s->id[0]; }
static NSString *slice(const char *text, uint32_t at, uint32_t len) { return [[NSString alloc] initWithBytes:text + at length:len encoding:NSUTF8StringEncoding] ?: @""; }

// Has nothing to say itself.
static bool silent(const Sense *s) { return !s->label_len && s->role >= ROLE_IMAGE && s->role != ROLE_LINK; }

static void say(const char *text, size_t len, bool urgent) {
    NSAccessibilityPostNotificationWithUserInfo(window_view().window, NSAccessibilityAnnouncementRequestedNotification,
        @{NSAccessibilityAnnouncementKey: slice(text, 0, (uint32_t)len), NSAccessibilityPriorityKey: @(urgent ? NSAccessibilityPriorityHigh : NSAccessibilityPriorityMedium)});
}

NSArray *reader_parts(void) {
    const Sense *list;
    const char *text;
    uint32_t count;
    if (!desk_senses(&list, &count, &text) && parts) return parts;
    NSMutableDictionary *now = [NSMutableDictionary dictionary];
    NSMutableArray *all = [NSMutableArray array];
    FloddPart *last;
    for (uint32_t i = 0; i < count; i++) {
        const Sense *s = &list[i];
        // Also an action of what is before it, for a list that VoiceOver has.
        if (s->flags & IS_ASIDE && s->flags & TAPS) {
            const Sense button = *s;
            NSAccessibilityCustomAction *one = [[NSAccessibilityCustomAction alloc] initWithName:slice(text, s->label, s->label_len) handler:^BOOL{ desk_act(&button, ACT_TAP, 0); return YES; }];
            last.accessibilityCustomActions = [last.accessibilityCustomActions ?: @[] arrayByAddingObject:one];
        }
        if (s->flags & IS_AWAY || silent(s)) continue;
        // The same object for the same part, so that VoiceOver keeps its place.
        FloddPart *p = known[@(id_of(s))] ?: [FloddPart new];
        p.sense = *s;
        p.box = desk_box(list, s);
        p.accessibilityCustomActions = nil;
        if (!(s->flags & IS_ASIDE)) last = p;
        // The text right after a wrong field says why.
        p.why = s->flags & IS_WRONG && i + 1 < count && s[1].role == ROLE_STATUS ? slice(text, s[1].label, s[1].label_len) : nil;
        p.label = slice(text, s->label, s->label_len);
        p.content = slice(text, s->text, s->text_len);
        p.accessibilityIdentifier = slice(text, s->test_id, s->test_id_len);
        now[@(id_of(s))] = p;
        [all addObject:p];
    }
    known = now;
    // What is there from the start is no news.
    if (!parts) { told = all; desk_heard(say); }
    return parts = all;
}

id reader_hit(NSPoint point) {
    // Later ones lie above or inside earlier ones.
    for (FloddPart *p in reader_parts().reverseObjectEnumerator) if (NSPointInRect(point, p.accessibilityFrame)) return p;
    return nil;
}

id reader_focus(void) {
    uint64_t on = desk_ring();
    for (FloddPart *p in reader_parts()) {
        Sense s = p.sense;
        if (on ? id_of(&s) == on : s.role == ROLE_FIELD && s.flags & IS_FOCUSED) return p;
    }
    return nil;
}

void reader_focused(void) {
    if (parts) NSAccessibilityPostNotification(reader_focus() ?: window_view(), NSAccessibilityFocusedUIElementChangedNotification);
}

void reader_changed(void) {
    if (!parts || waiting) return;
    waiting = true;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, PAUSE * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        waiting = false;
        // They may have asked for the new list already.
        if (reader_parts() == told) return;
        told = parts;
        NSAccessibilityPostNotification(window_view(), NSAccessibilityLayoutChangedNotification);
        desk_heard(say);
    });
}
