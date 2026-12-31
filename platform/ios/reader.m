// Tells VoiceOver and test tools such as XCUITest and Maestro what the app shows, from the core's list. Until one of them asks, nothing is made.
#import "../desktop/desk.h"
#import "window.h"

// While the picture moves, they hear of it this often, in milliseconds.
enum { PAUSE = 100 };

@interface FloddPart : UIAccessibilityElement
@property(nonatomic) Sense sense;
@property(nonatomic, copy) NSString *content;
@end

// UIKit gives these to its own fields and has no public name for them: what a person can write in, and what they write in now.
// Without them test tools find no field to type into.
static const UIAccessibilityTraits FIELD = 0x40000, WRITTEN = 0x200000;

static uint64_t id_of(const Sense *s) { return (uint64_t)s->id[1] << 32 | s->id[0]; }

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
    case ROLE_SLIDER: case ROLE_PROGRESS: return [NSNumberFormatter localizedStringFromNumber:@(_sense.value) numberStyle:NSNumberFormatterPercentStyle];
    case ROLE_FIELD: case ROLE_CELL: return self.content;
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
    if (_sense.role == ROLE_FIELD) desk_act(&_sense, ACT_FOCUS, 0);
    else if (_sense.flags & TAPS) desk_act(&_sense, ACT_TAP, 0);
    else return NO;
    return YES;
}
- (void)accessibilityIncrement { desk_act(&_sense, ACT_SET, _sense.value + 0.05f); }
- (void)accessibilityDecrement { desk_act(&_sense, ACT_SET, _sense.value - 0.05f); }

// What VoiceOver reaches comes into sight.
- (void)accessibilityElementDidBecomeFocused { desk_act(&_sense, ACT_SHOW, 0); }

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

static NSMutableDictionary<NSNumber *, FloddPart *> *known;
static NSArray<FloddPart *> *parts, *told; // `told` is the list that they last heard of
static bool waiting;

static NSString *slice(const char *text, uint32_t at, uint32_t len) { return [[NSString alloc] initWithBytes:text + at length:len encoding:NSUTF8StringEncoding] ?: @""; }

// Has nothing to say itself.
static bool silent(const Sense *s) { return s->role == ROLE_HIDDEN || (!s->label_len && s->role >= ROLE_IMAGE && s->role != ROLE_LINK); }

static void say(const char *text, size_t len, bool urgent) {
    NSString *s = slice(text, 0, (uint32_t)len);
    if (@available(iOS 17, *)) {
        UIAccessibilityPriority how = urgent ? UIAccessibilityPriorityHigh : UIAccessibilityPriorityDefault;
        UIAccessibilityPostNotification(UIAccessibilityAnnouncementNotification, [[NSAttributedString alloc] initWithString:s attributes:@{UIAccessibilitySpeechAttributeAnnouncementPriority: how}]);
    } else UIAccessibilityPostNotification(UIAccessibilityAnnouncementNotification, s);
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
            UIAccessibilityCustomAction *one = [[UIAccessibilityCustomAction alloc] initWithName:slice(text, s->label, s->label_len) actionHandler:^BOOL(UIAccessibilityCustomAction *a) { (void)a; desk_act(&button, ACT_TAP, 0); return YES; }];
            last.accessibilityCustomActions = [last.accessibilityCustomActions ?: @[] arrayByAddingObject:one];
        }
        if (s->flags & IS_AWAY || silent(s)) continue;
        // The same object for the same part, so that VoiceOver keeps its place.
        FloddPart *p = known[@(id_of(s))] ?: [[FloddPart alloc] initWithAccessibilityContainer:window_view()];
        p.sense = *s;
        p.accessibilityLabel = slice(text, s->label, s->label_len);
        p.accessibilityCustomActions = nil;
        if (!(s->flags & IS_ASIDE)) last = p;
        // The text right after a wrong field says why.
        p.accessibilityHint = s->flags & IS_WRONG && i + 1 < count && s[1].role == ROLE_STATUS ? slice(text, s[1].label, s[1].label_len) : nil;
        // A cell also says its column, without the arrow of the one that sorts.
        const Sense *head = desk_column(list, count, s);
        p.content = head ? [slice(text, head->label, head->label_len) stringByTrimmingCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@" ↑↓"]] : slice(text, s->text, s->text_len);
        p.accessibilityIdentifier = slice(text, s->test_id, s->test_id_len);
        now[@(id_of(s))] = p;
        [all addObject:p];
    }
    known = now;
    // What is there from the start is no news.
    if (!parts) { told = all; desk_heard(say); }
    return parts = all;
}

void reader_changed(void) {
    if (!parts || waiting) return;
    waiting = true;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, PAUSE * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        waiting = false;
        // They may have asked for the new list already.
        if (reader_parts() == told) return;
        told = parts;
        UIAccessibilityPostNotification(UIAccessibilityLayoutChangedNotification, nil);
        desk_heard(say);
    });
}
