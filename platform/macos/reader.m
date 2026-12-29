// Tells VoiceOver and test tools what the app shows, from the core's list. Until one of them asks, nothing is made.
#import "../desktop/desk.h"
#import "window.h"

// While the picture moves, they hear of it this often, in milliseconds.
enum { PAUSE = 100 };

@interface FloddPart : NSAccessibilityElement
@property(nonatomic) Sense sense;
@property(nonatomic, copy) NSString *label, *content;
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
    case ROLE_TEXT: case ROLE_STATUS: return NSAccessibilityStaticTextRole;
    case ROLE_LIST: return NSAccessibilityListRole;
    default: return NSAccessibilityGroupRole;
    }
}

static bool only_text(const Sense *s) { return s->role == ROLE_TEXT || s->role == ROLE_STATUS; }

- (NSAccessibilityRole)accessibilityRole { return role_of(&_sense); }
- (NSAccessibilitySubrole)accessibilitySubrole { return _sense.role == ROLE_SWITCH ? NSAccessibilitySwitchSubrole : nil; }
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
static NSArray<FloddPart *> *parts;
static bool waiting;

static uint64_t id_of(const Sense *s) { return (uint64_t)s->id[1] << 32 | s->id[0]; }
static NSString *slice(const char *text, uint32_t at, uint32_t len) { return [[NSString alloc] initWithBytes:text + at length:len encoding:NSUTF8StringEncoding] ?: @""; }

// Has nothing to say itself.
static bool silent(const Sense *s) { return !s->label_len && s->role >= ROLE_IMAGE && s->role != ROLE_LINK; }

NSArray *reader_parts(void) {
    const Sense *list;
    const char *text;
    uint32_t count;
    if (!desk_senses(&list, &count, &text) && parts) return parts;
    NSMutableDictionary *now = [NSMutableDictionary dictionary];
    NSMutableArray *all = [NSMutableArray array];
    for (uint32_t i = 0; i < count; i++) {
        const Sense *s = &list[i];
        if (s->flags & IS_AWAY || silent(s)) continue;
        // The same object for the same part, so that VoiceOver keeps its place.
        FloddPart *p = known[@(id_of(s))] ?: [FloddPart new];
        p.sense = *s;
        p.label = slice(text, s->label, s->label_len);
        p.content = slice(text, s->text, s->text_len);
        p.accessibilityIdentifier = slice(text, s->test_id, s->test_id_len);
        now[@(id_of(s))] = p;
        [all addObject:p];
    }
    known = now;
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
        NSMutableDictionary<NSNumber *, NSString *> *said = [NSMutableDictionary dictionary];
        for (NSNumber *key in known) if (known[key].sense.role == ROLE_STATUS) said[key] = known[key].label;
        NSArray *before = parts;
        if (reader_parts() == before) return;
        NSAccessibilityPostNotification(window_view(), NSAccessibilityLayoutChangedNotification);
        for (NSNumber *key in said) {
            NSString *now = known[key].label;
            if (now && ![now isEqual:said[key]])
                NSAccessibilityPostNotificationWithUserInfo(window_view().window, NSAccessibilityAnnouncementRequestedNotification, @{NSAccessibilityAnnouncementKey: now});
        }
    });
}
