// Tells VoiceOver and test tools such as XCUITest and Maestro what the app shows, from the core's list. Until one of them asks, nothing is made.
#import "../desktop/place.h"
#import "window.h"

// While the picture moves, they hear of it this often, in milliseconds.
enum { PAUSE = 100 };

@interface FloddPart : UIAccessibilityElement
@property(nonatomic) Sense sense;
@property(nonatomic) uint64_t within; // the id of what it lies in
@property(nonatomic, copy) NSString *content;
@end

static FloddPart *here; // what VoiceOver is on
static void go(FloddPart *to);

// UIKit gives these to its own fields and has no public name for them: what a person can write in, and what they write in now.
// Without them test tools find no field to type into.
static const UIAccessibilityTraits FIELD = 0x40000, WRITTEN = 0x200000;

@implementation FloddPart

- (UIAccessibilityTraits)accessibilityTraits {
    UIAccessibilityTraits t = UIAccessibilityTraitNone;
    const bool on = _sense.flags & IS_ON;
    switch (_sense.role) {
    case ROLE_BUTTON: t = UIAccessibilityTraitButton | (_sense.flags & TAPS ? 0 : UIAccessibilityTraitNotEnabled); break;
    case ROLE_CHECKBOX: case ROLE_SWITCH: t = UIAccessibilityTraitButton | UIAccessibilityTraitToggleButton; break;
    case ROLE_CHOICE: t = UIAccessibilityTraitButton | (on ? UIAccessibilityTraitSelected : 0); break;
    case ROLE_SLIDER: t = UIAccessibilityTraitAdjustable; break;
    case ROLE_PROGRESS: t = UIAccessibilityTraitUpdatesFrequently; break;
    case ROLE_FIELD: t = FIELD | (_sense.flags & IS_FOCUSED ? WRITTEN : 0); break;
    case ROLE_IMAGE: t = UIAccessibilityTraitImage; break;
    case ROLE_LINK: t = UIAccessibilityTraitLink; break;
    case ROLE_HEADING: t = UIAccessibilityTraitHeader; break;
    case ROLE_TEXT: case ROLE_STATUS: case ROLE_ALERT: case ROLE_CELL: case ROLE_HEAD: t = UIAccessibilityTraitStaticText; break;
    default: if (_sense.flags & TAPS) t = UIAccessibilityTraitButton; break;
    }
    return t;
}

- (NSString *)accessibilityValue {
    switch (_sense.role) {
    case ROLE_CHECKBOX: case ROLE_SWITCH: return _sense.flags & IS_ON ? @"1" : @"0"; // which VoiceOver reads as on and off
    case ROLE_SLIDER: case ROLE_PROGRESS:
        if (self.content.length) return self.content;
        // A handle that sorts rows by hand tells the place of its row.
        if (_sense.role == ROLE_SLIDER && _sense.row > 1) return [NSNumberFormatter localizedStringFromNumber:@(place_of(&_sense)) numberStyle:NSNumberFormatterDecimalStyle];
        return [NSNumberFormatter localizedStringFromNumber:@(_sense.value) numberStyle:NSNumberFormatterPercentStyle];
    case ROLE_FIELD: case ROLE_CELL: case ROLE_BUTTON: return self.content;
    default: return nil;
    }
}

#if __IPHONE_OS_VERSION_MAX_ALLOWED >= 180000
- (UIAccessibilityExpandedStatus)accessibilityExpandedStatus {
    return _sense.flags & IS_OPEN ? UIAccessibilityExpandedStatusExpanded : _sense.flags & IS_SHUT ? UIAccessibilityExpandedStatusCollapsed : UIAccessibilityExpandedStatusUnsupported;
}
#endif

- (CGRect)accessibilityFrameInContainerSpace { return CGRectIntersection(CGRectMake(_sense.x, _sense.y, _sense.w, _sense.h), window_view().bounds); }
- (CGRect)accessibilityFrame { return UIAccessibilityConvertFrameToScreenCoordinates(self.accessibilityFrameInContainerSpace, window_view()); }

- (BOOL)accessibilityActivate {
    go(self);
    if (_sense.role == ROLE_FIELD) desk_act(&_sense, ACT_FOCUS, 0);
    else if (_sense.flags & TAPS) desk_act(&_sense, ACT_TAP, 0);
    else return NO;
    return YES;
}
- (void)accessibilityIncrement { desk_act(&_sense, ACT_SET, _sense.value + 0.05f); }
- (void)accessibilityDecrement { desk_act(&_sense, ACT_SET, _sense.value - 0.05f); }

// What VoiceOver reaches comes into sight.
- (void)accessibilityElementDidBecomeFocused {
    go(self);
    desk_act(&_sense, ACT_SHOW, 0);
}

// Three fingers move the page that this lies in by most of its height.
- (BOOL)accessibilityScroll:(UIAccessibilityScrollDirection)way {
    if (way == UIAccessibilityScrollDirectionLeft || way == UIAccessibilityScrollDirectionRight) return NO;
    const Sense *list;
    const char *text;
    uint32_t count;
    reader_parts(); // or these would miss what is new in the list, and `parent` counts in an older one
    desk_senses(&list, &count, &text);
    uint32_t at = _sense.parent;
    while (at < count && list[at].role != ROLE_SCROLL && list[at].role != ROLE_LIST) at = list[at].parent;
    if (at >= count) return NO;
    const Sense page = list[at];
    const float to = page.value + (way == UIAccessibilityScrollDirectionUp || way == UIAccessibilityScrollDirectionPrevious ? -0.9f : 0.9f) * page.h, next = MAX(0, MIN(to, page.reach));
    if (next == page.value) return NO;
    desk_act(&page, ACT_SCROLL, next);
    UIAccessibilityPostNotification(UIAccessibilityPageScrolledNotification, nil);
    return YES;
}

@end

// VoiceOver goes there, and the keys of a keyboard with it: with their ring if they are in use, or else with the next Tab.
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
    NSString *s = slice(text, 0, (uint32_t)len);
    if (@available(iOS 17, *)) {
        UIAccessibilityPriority how = urgent ? UIAccessibilityPriorityHigh : UIAccessibilityPriorityDefault;
        UIAccessibilityPostNotification(UIAccessibilityAnnouncementNotification, [[NSAttributedString alloc] initWithString:s attributes:@{UIAccessibilitySpeechAttributeAnnouncementPriority: how}]);
    } else UIAccessibilityPostNotification(UIAccessibilityAnnouncementNotification, s);
}

// The part that went away while this one came with another id is the same to a person, so VoiceOver does not hear it twice.
static FloddPart *twin(const Sense *s, uint64_t within, NSString *label, NSString *test, const Sense *list, uint32_t count) {
    for (FloddPart *p in parts) {
        const Sense was = p.sense;
        if (was.role == s->role && p.within == within && [p.accessibilityLabel isEqual:label] && [p.accessibilityIdentifier isEqual:test] && !seen_as((Seen){list, count, NULL}, id_of(&was))) return p;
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
        // Also an action of what is before it, for the list of actions that VoiceOver has.
        if (s->flags & IS_ASIDE && s->flags & TAPS) {
            const Sense button = *s;
            FloddPart *row = last;
            UIAccessibilityCustomAction *one = [[UIAccessibilityCustomAction alloc] initWithName:slice(text, s->label, s->label_len) actionHandler:^BOOL(UIAccessibilityCustomAction *a) { (void)a; go(row); desk_act(&button, ACT_TAP, 0); return YES; }];
            last.accessibilityCustomActions = [last.accessibilityCustomActions ?: @[] arrayByAddingObject:one];
        }
        // What follows a row out of sight is not for the one before it.
        if (s->flags & IS_AWAY && !(s->flags & IS_ASIDE) && !silent(s)) last = nil;
        if (s->flags & IS_AWAY || silent(s)) continue;
        // The same object for the same part, so that VoiceOver keeps its place.
        const Sense *up = s->parent < count ? &list[s->parent] : NULL, *head = desk_column(list, count, s);
        NSString *label = slice(text, s->label, s->label_len), *test = slice(text, s->test_id, s->test_id_len);
        const uint64_t within = up ? id_of(up) : 0;
        FloddPart *p = known[@(id_of(s))] ?: twin(s, within, label, test, list, count) ?: [[FloddPart alloc] initWithAccessibilityContainer:window_view()];
        p.sense = *s;
        p.within = within;
        p.accessibilityLabel = label;
        p.accessibilityCustomActions = nil;
        if (!(s->flags & IS_ASIDE)) last = p;
        // The text right after a wrong field says why.
        p.accessibilityHint = s->flags & IS_WRONG && i + 1 < count && s[1].role == ROLE_STATUS ? slice(text, s[1].label, s[1].label_len) : nil;
        // A cell also says its column, and the head that a table is sorted by which way. Every voice has a word for the arrow.
        if (head) p.content = slice(text, head->label, head->label_len);
        else if (s->role == ROLE_BUTTON) p.content = up && up->role == ROLE_HEAD && up->flags & IS_ON ? (up->value ? @"↓" : @"↑") : nil;
        else p.content = slice(text, s->text, s->text_len);
        p.accessibilityIdentifier = test;
        now[@(id_of(s))] = p;
        [all addObject:p];
    }
    known = now;
    // What is there from the start is no news.
    if (!parts) { told = all; next_place(0, list, count, text); desk_heard(say); }
    return parts = all;
}

// VoiceOver itself reads the new state of what it is on.
static void tell(void) {
    const Sense *list;
    const char *text;
    uint32_t count;
    desk_senses(&list, &count, &text);
    const Sense on = here ? here.sense : (Sense){0};
    const Place next = next_place(id_of(&on), list, count, text);
    FloddPart *to = next.to ? known[@(next.to)] : nil;
    if (to) here = to;
    desk_go(next.to); // the keys of a keyboard come along
    desk_note(next.to);
    // Without a part this one would send it to the start of the screen.
    UIAccessibilityPostNotification(to && next.screen ? UIAccessibilityScreenChangedNotification : UIAccessibilityLayoutChangedNotification, to);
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
