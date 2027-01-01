// Tells VoiceOver and test tools what the app shows, from the core's list. Until one of them asks, nothing is made.
#import "../desktop/place.h"
#import "window.h"

// While the picture moves, they hear of it this often, in milliseconds.
enum { PAUSE = 100 };

@interface FloddPart : NSAccessibilityElement
@property(nonatomic) Sense sense;
@property(nonatomic) uint32_t box;
@property(nonatomic) uint64_t within; // the id of what it lies in
@property(nonatomic) NSAccessibilitySortDirection sorts;
@property(nonatomic, copy) NSString *label, *content, *why, *column;
@property(nonatomic) Sense heard; // as VoiceOver last heard of it
@property(nonatomic) NSAccessibilitySortDirection heard_sorts;
@end

static FloddPart *here; // what VoiceOver is on, as far as it tells
static FloddPart *focused; // the last one it was told that the keys are on
static void go(FloddPart *to);

@implementation FloddPart

static NSAccessibilityRole role_of(const Sense *s) {
    switch (s->role) {
    case ROLE_BUTTON: return NSAccessibilityButtonRole;
    case ROLE_CHECKBOX: case ROLE_SWITCH: return NSAccessibilityCheckBoxRole;
    case ROLE_CHOICE: return NSAccessibilityRadioButtonRole;
    case ROLE_SLIDER: return NSAccessibilitySliderRole;
    case ROLE_PROGRESS: return NSAccessibilityProgressIndicatorRole;
    case ROLE_FIELD: return s->flags & FLAG_LINES ? NSAccessibilityTextAreaRole : NSAccessibilityTextFieldRole;
    case ROLE_IMAGE: return NSAccessibilityImageRole;
    case ROLE_LINK: return NSAccessibilityLinkRole;
    case ROLE_HEADING: return @"AXHeading";
    case ROLE_TEXT: case ROLE_STATUS: case ROLE_ALERT: case ROLE_CELL: case ROLE_HEAD: return NSAccessibilityStaticTextRole;
    case ROLE_LIST: return NSAccessibilityListRole;
    default: return NSAccessibilityGroupRole;
    }
}

// A handle that sorts rows by hand tells the place of its row, and not a share.
static bool is_handle(const Sense *s) { return s->role == ROLE_SLIDER && s->row > 1; }

static bool only_text(const Sense *s) { return s->role == ROLE_TEXT || s->role == ROLE_STATUS || s->role == ROLE_ALERT || s->role == ROLE_CELL || s->role == ROLE_HEAD; }

- (NSAccessibilityRole)accessibilityRole { return role_of(&_sense); }
- (NSAccessibilitySubrole)accessibilitySubrole {
    if (_sense.role == ROLE_CHOICE && _box == ROLE_TABS) return NSAccessibilityTabButtonSubrole;
    if (_sense.role == ROLE_SWITCH) return NSAccessibilitySwitchSubrole;
    if (is_secret(&_sense)) return NSAccessibilitySecureTextFieldSubrole;
    return self.sorts ? NSAccessibilitySortButtonSubrole : nil;
}
// A cell is called like its column.
- (NSString *)accessibilityLabel { return only_text(&_sense) ? self.column : self.label; }
- (NSAccessibilitySortDirection)accessibilitySortDirection { return self.sorts; }
- (id)accessibilityParent { return window_view(); }
- (id)accessibilityWindow { return window_view().window; }
- (id)accessibilityTopLevelUIElement { return window_view().window; }

- (id)accessibilityValue {
    if (only_text(&_sense)) return self.label;
    switch (_sense.role) {
    case ROLE_CHECKBOX: case ROLE_SWITCH: case ROLE_CHOICE: return @((_sense.flags & FLAG_ON) != 0);
    case ROLE_SLIDER: case ROLE_PROGRESS: return is_handle(&_sense) ? @(place_of(&_sense)) : @(_sense.value);
    case ROLE_FIELD: return self.content;
    default: return nil;
    }
}
- (NSString *)accessibilityValueDescription { return (_sense.role == ROLE_SLIDER || _sense.role == ROLE_PROGRESS) && self.content.length ? self.content : nil; }
- (id)accessibilityMinValue { return _sense.role == ROLE_SLIDER || _sense.role == ROLE_PROGRESS ? (is_handle(&_sense) ? @1 : @0) : nil; }
- (id)accessibilityMaxValue { return _sense.role == ROLE_SLIDER || _sense.role == ROLE_PROGRESS ? (is_handle(&_sense) ? @(_sense.row) : @1) : nil; }

// Only of what has these at all.
- (BOOL)isAccessibilitySelectorAllowed:(SEL)what {
    if (what == @selector(isAccessibilityExpanded)) return (_sense.flags & (FLAG_SHUT | FLAG_OPEN)) != 0;
    if (what == @selector(isAccessibilityRequired)) return _sense.role == ROLE_FIELD || _sense.flags & FLAG_NEEDED;
    if (what == @selector(accessibilityValueDescription)) return self.accessibilityValueDescription != nil;
    if (what == @selector(accessibilitySortDirection)) return self.sorts != NSAccessibilitySortDirectionUnknown;
    return [super isAccessibilitySelectorAllowed:what];
}
- (BOOL)isAccessibilityExpanded { return (_sense.flags & FLAG_OPEN) != 0; }
- (BOOL)isAccessibilityRequired { return (_sense.flags & FLAG_NEEDED) != 0; }
- (NSString *)accessibilityHelp { return self.why; }

- (NSRect)accessibilityFrame {
    NSView *view = window_view();
    NSRect box = NSIntersectionRect(NSMakeRect(_sense.x, _sense.y, _sense.w, _sense.h), view.bounds);
    return [view.window convertRectToScreen:[view convertRect:box toView:nil]];
}

- (BOOL)isAccessibilityFocused { return reader_focus() == self; }
- (void)setAccessibilityFocused:(BOOL)on {
    if (!on) return;
    go(self);
    if (_sense.role == ROLE_FIELD) desk_act(&_sense, ACT_FOCUS, 0);
}
- (BOOL)isAccessibilityEnabled { return _sense.role != ROLE_BUTTON || _sense.flags & FLAG_TAPS; }

- (BOOL)accessibilityPerformPress {
    go(self);
    if (_sense.role == ROLE_FIELD) desk_act(&_sense, ACT_FOCUS, 0);
    else if (_sense.flags & FLAG_TAPS) desk_act(&_sense, ACT_TAP, 0);
    else return NO;
    return YES;
}
- (BOOL)step:(float)by {
    if (_sense.role != ROLE_SLIDER) return NO;
    go(self);
    desk_act(&_sense, ACT_SET, _sense.value + by);
    return YES;
}
- (BOOL)accessibilityPerformIncrement { return [self step:0.05f]; }
- (BOOL)accessibilityPerformDecrement { return [self step:-0.05f]; }

@end

// VoiceOver goes there, and the keys with it: with their ring if they are in use, or else with the next Tab.
static void go(FloddPart *to) {
    here = to;
    const Sense s = to.sense;
    desk_go(id_of(&s));
    desk_note(id_of(&s));
}

static NSMutableDictionary<NSNumber *, FloddPart *> *known;
static NSArray<FloddPart *> *parts, *told; // `told` is the list that they last heard of
static bool waiting;

static NSString *slice(const char *text, uint32_t at, uint32_t len) { return [[NSString alloc] initWithBytes:text + at length:len encoding:NSUTF8StringEncoding] ?: @""; }

static void say(const char *text, size_t len, bool urgent) {
    NSAccessibilityPostNotificationWithUserInfo(window_view().window, NSAccessibilityAnnouncementRequestedNotification,
        @{NSAccessibilityAnnouncementKey: slice(text, 0, (uint32_t)len), NSAccessibilityPriorityKey: @(urgent ? NSAccessibilityPriorityHigh : NSAccessibilityPriorityMedium)});
}

// What a person did to a control shows only in its state.
static void tell_state(FloddPart *p, bool news) {
    const Sense was = p.heard, is = p.sense;
    const NSAccessibilitySortDirection sorted = p.heard_sorts;
    p.heard = is;
    p.heard_sorts = p.sorts;
    if (!news || was.role != is.role) return;
    const uint32_t turned = was.flags ^ is.flags;
    if ((is.role == ROLE_CHECKBOX || is.role == ROLE_SWITCH || is.role == ROLE_CHOICE) ? turned & FLAG_ON : (is.role == ROLE_SLIDER || is.role == ROLE_PROGRESS) && was.value != is.value)
        NSAccessibilityPostNotification(p, NSAccessibilityValueChangedNotification);
    if (turned & (FLAG_OPEN | FLAG_SHUT)) NSAccessibilityPostNotification(p, @"AXExpandedChanged"); // as WebKit calls it, AppKit has no name for it
    // No notice is for this. Every voice has a word for the arrow.
    if (p == here && p.sorts && p.sorts != sorted) p.sorts == NSAccessibilitySortDirectionDescending ? say("↓", 3, false) : say("↑", 3, false);
}

// The part that went away while this one came with another id is the same to a person, so VoiceOver does not hear it twice.
static FloddPart *twin(const Sense *s, uint64_t within, NSString *label, NSString *test, const Sense *list, uint32_t count) {
    for (FloddPart *p in parts) {
        const Sense was = p.sense;
        if (was.role == s->role && p.within == within && [p.label isEqual:label] && [p.accessibilityIdentifier isEqual:test] && !seen_as((Seen){list, count, NULL}, id_of(&was))) return p;
    }
    return nil;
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
        if (s->flags & FLAG_ASIDE && s->flags & FLAG_TAPS) {
            const Sense button = *s;
            FloddPart *row = last;
            NSAccessibilityCustomAction *one = [[NSAccessibilityCustomAction alloc] initWithName:slice(text, s->label, s->label_len) handler:^BOOL{ go(row); desk_act(&button, ACT_TAP, 0); return YES; }];
            last.accessibilityCustomActions = [last.accessibilityCustomActions ?: @[] arrayByAddingObject:one];
        }
        // What follows a row out of sight is not for the one before it.
        if (s->flags & FLAG_AWAY && !(s->flags & FLAG_ASIDE) && !silent(s)) last = nil;
        if (s->flags & FLAG_AWAY || silent(s)) continue;
        // The same object for the same part, so that VoiceOver keeps its place.
        const Sense *up = s->parent < count ? &list[s->parent] : NULL, *head = desk_column(list, count, s);
        NSString *label = slice(text, s->label, s->label_len), *test = slice(text, s->test_id, s->test_id_len);
        const uint64_t within = up ? id_of(up) : 0;
        FloddPart *p = known[@(id_of(s))] ?: twin(s, within, label, test, list, count) ?: [FloddPart new];
        p.sense = *s;
        p.within = within;
        p.column = head ? slice(text, head->label, head->label_len) : nil;
        p.sorts = !up || up->role != ROLE_HEAD || !(up->flags & FLAG_ON) ? NSAccessibilitySortDirectionUnknown : up->value ? NSAccessibilitySortDirectionDescending : NSAccessibilitySortDirectionAscending;
        p.box = desk_box(list, s);
        p.accessibilityCustomActions = nil;
        if (!(s->flags & FLAG_ASIDE)) last = p;
        // The text right after a wrong field says why.
        p.why = s->flags & FLAG_WRONG && i + 1 < count && s[1].role == ROLE_STATUS ? slice(text, s[1].label, s[1].label_len) : nil;
        p.label = label;
        p.content = slice(text, s->text, s->text_len);
        p.accessibilityIdentifier = test;
        now[@(id_of(s))] = p;
        [all addObject:p];
    }
    known = now;
    // What is there from the start is no news.
    if (!parts) {
        told = all;
        for (FloddPart *p in all) tell_state(p, false);
        next_place(0, list, count, text);
        desk_heard(say);
    }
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
        if (on ? id_of(&s) == on : s.role == ROLE_FIELD && s.flags & FLAG_FOCUSED) return p;
    }
    return here && [parts containsObject:here] ? here : nil;
}

void reader_focused(void) {
    static bool used;
    if (!parts) return;
    const bool ring = desk_ring(), keys = ring || desk_field()->id;
    FloddPart *on = reader_focus();
    // The list shows a field that just got the keys with the next frame, and `tell` comes back then.
    if (keys && !ring && !(on.sense.flags & FLAG_FOCUSED)) return;
    if (on) here = on;
    // The ring also comes here with each picture in which its place moves, and that is no other part.
    const bool again = on == focused && (used || !keys);
    focused = on;
    used = keys;
    if (again) return;
    NSAccessibilityPostNotification(on ?: window_view(), NSAccessibilityFocusedUIElementChangedNotification);
}

static void tell(void) {
    const Sense *list;
    const char *text;
    uint32_t count;
    desk_senses(&list, &count, &text);
    const Sense on = here ? here.sense : (Sense){0};
    const Place next = next_place(id_of(&on), list, count, text);
    FloddPart *to = next.to ? known[@(next.to)] : nil;
    const uint64_t ring = desk_ring();
    if (to) here = to;
    NSAccessibilityPostNotificationWithUserInfo(window_view(), NSAccessibilityLayoutChangedNotification, to ? @{NSAccessibilityUIElementsKey: @[to]} : nil);
    // Where the keys are counts more, so they come along. A ring that moves tells it itself.
    desk_go(next.to);
    desk_note(next.to);
    // It may have left the part since, without a word.
    if (to && desk_ring() == ring && reader_focus() == to) focused = nil;
    if (to || desk_ring() || desk_field()->id) reader_focused();
    for (FloddPart *p in parts) tell_state(p, !next.screen);
    if (next.title) say(text + next.title->label, next.title->label_len, false);
    desk_heard(say);
}

void reader_changed(void) {
    if (!parts || waiting) return;
    waiting = true;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, PAUSE * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        waiting = false;
        // They may have asked for the new list already.
        if (reader_parts() == told) return;
        told = parts;
        tell();
    });
}
