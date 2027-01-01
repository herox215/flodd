// Tells VoiceOver and test tools such as XCUITest and Maestro what the app shows, from the core's list. Until one of them asks, nothing is made.
#import "../desktop/place.h"
#import "window.h"
#import <Accessibility/Accessibility.h>
#import <NaturalLanguage/NaturalLanguage.h>
#import <QuartzCore/QuartzCore.h>

// While the picture moves, the list is read again this often, in milliseconds.
enum { PAUSE = 100 };

@interface FloddPart : UIAccessibilityElement <AXCustomContentProvider>
@property(nonatomic) Sense sense;
@property(nonatomic) uint64_t within; // the id of what it lies in
@property(nonatomic, copy) NSString *content;
@property(nonatomic) bool heads; // a button or link that is all of a heading
@property(nonatomic) NSMutableArray<FloddPart *> *inside; // what a group, list or table holds, which is no stop itself
@end

static FloddPart *here; // what VoiceOver is on
static NSString *tongue; // the language of the texts, if it is not that of the system
static __weak FloddPart *touched; // what a finger was on last, and when
static double touched_at;
static void go(FloddPart *to);
static NSString *first_on(Sense page);

// VoiceOver says "required" on a page in Safari, but has no such state for an app. This is the word in the language of the texts.
static NSString *needed(void) {
    NSDictionary *words = @{@"de": @"erforderlich", @"fr": @"obligatoire", @"es": @"obligatorio", @"it": @"obbligatorio", @"pt": @"obrigatório", @"nl": @"verplicht", @"pl": @"wymagane", @"sv": @"obligatoriskt",
        @"da": @"påkrævet", @"cs": @"povinné", @"tr": @"zorunlu", @"ru": @"обязательно", @"uk": @"обов’язково", @"ja": @"必須", @"zh": @"必填", @"ko": @"필수"};
    NSString *is = tongue ?: NSLocale.preferredLanguages.firstObject;
    return words[[is substringToIndex:MIN(2, is.length)]] ?: @"required";
}

// UIKit gives these to its own fields and has no public name for them: what a person can write in, and what they write in now.
// Without them test tools find no field to type into.
static const UIAccessibilityTraits FIELD = 0x40000, WRITTEN = 0x200000;

// VoiceOver calls a field for a password a secure one. UIKit's own knows how, as soon as something asks for it.
static UIAccessibilityTraits secure(void) {
    UITextField *own = [[UITextField alloc] init];
    own.secureTextEntry = YES;
    return own.accessibilityTraits;
}

// What scrolls around this one, or NULL.
static const Sense *page_around(const Sense *list, uint32_t count, const Sense *s) {
    uint32_t at = s->parent;
    while (at < count && list[at].role != ROLE_SCROLL && list[at].role != ROLE_LIST) at = list[at].parent;
    return at < count ? &list[at] : NULL;
}

static bool scroll_to(Sense page, float to) {
    to = MAX(0, MIN(to, page.reach));
    if (to == page.value) return false;
    desk_act(&page, ACT_SCROLL, to);
    return true;
}

@implementation FloddPart

// VoiceOver says the name of a group where it comes in, counts the tabs, and jumps from one of these to the next.
- (BOOL)isAccessibilityElement { return !_inside; }
- (NSArray *)accessibilityElements { return _inside; }
- (UIAccessibilityContainerType)accessibilityContainerType {
    if (!_inside) return UIAccessibilityContainerTypeNone;
    switch (_sense.role) {
    case ROLE_LIST: return UIAccessibilityContainerTypeList;
    case ROLE_NAVIGATION: case ROLE_MAIN: return UIAccessibilityContainerTypeLandmark;
    // Its heading, or what it holds, says the name already.
    case ROLE_DIALOG: case ROLE_MENU: return !self.accessibilityLabel.length || [self.accessibilityLabel isEqual:_inside.firstObject.accessibilityLabel] ? UIAccessibilityContainerTypeNone : UIAccessibilityContainerTypeSemanticGroup;
    default: return UIAccessibilityContainerTypeSemanticGroup;
    }
}

- (NSString *)accessibilityLanguage { return tongue; }

// Said right after the name and the value, while the name stays the one that test tools look for.
- (NSArray<AXCustomContent *> *)accessibilityCustomContent {
    if (!(_sense.flags & FLAG_NEEDED)) return @[];
    AXCustomContent *one = [AXCustomContent customContentWithLabel:needed() value:@""];
    one.importance = AXCustomContentImportanceHigh;
    return @[one];
}
- (void)setAccessibilityCustomContent:(NSArray<AXCustomContent *> *)all { (void)all; }

- (UIAccessibilityTraits)accessibilityTraits {
    UIAccessibilityTraits t = UIAccessibilityTraitNone;
    const bool on = _sense.flags & FLAG_ON;
    switch (_sense.role) {
    case ROLE_BUTTON: t = UIAccessibilityTraitButton | (_sense.flags & FLAG_TAPS ? 0 : UIAccessibilityTraitNotEnabled); break;
    case ROLE_CHECKBOX: case ROLE_SWITCH: t = UIAccessibilityTraitButton | UIAccessibilityTraitToggleButton; break;
    case ROLE_CHOICE: t = UIAccessibilityTraitButton | (on ? UIAccessibilityTraitSelected : 0); break;
    case ROLE_SLIDER: t = UIAccessibilityTraitAdjustable; break;
    case ROLE_PROGRESS: t = UIAccessibilityTraitUpdatesFrequently; break;
    case ROLE_FIELD: t = FIELD | (is_secret(&_sense) ? secure() : 0) | (_sense.flags & FLAG_FOCUSED ? WRITTEN : 0); break;
    case ROLE_IMAGE: t = UIAccessibilityTraitImage; break;
    case ROLE_LINK: t = UIAccessibilityTraitLink; break;
    case ROLE_HEADING: t = UIAccessibilityTraitHeader; break;
    case ROLE_TABS: t = UIAccessibilityTraitTabBar; break;
    case ROLE_NAVIGATION: t = _inside.firstObject.sense.role == ROLE_CHOICE ? UIAccessibilityTraitTabBar : 0; break;
    case ROLE_TEXT: case ROLE_ROW: case ROLE_STATUS: case ROLE_ALERT: case ROLE_CELL: case ROLE_HEAD: t = UIAccessibilityTraitStaticText; break;
    default: if (_sense.flags & FLAG_TAPS) t = UIAccessibilityTraitButton; break;
    }
    return _heads ? t | UIAccessibilityTraitHeader : t;
}

- (NSString *)accessibilityValue {
    switch (_sense.role) {
    case ROLE_CHECKBOX: case ROLE_SWITCH: return _sense.flags & FLAG_ON ? @"1" : @"0"; // which VoiceOver reads as on and off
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
    return _sense.flags & FLAG_OPEN ? UIAccessibilityExpandedStatusExpanded : _sense.flags & FLAG_SHUT ? UIAccessibilityExpandedStatusCollapsed : UIAccessibilityExpandedStatusUnsupported;
}
#endif

// What is out of sight has its place there, and VoiceOver goes on to it as it does in any scroll view.
- (CGRect)accessibilityFrameInContainerSpace {
    const CGRect box = CGRectMake(_sense.x, _sense.y, _sense.w, _sense.h), seen = CGRectIntersection(box, window_view().bounds);
    return _sense.flags & FLAG_AWAY || CGRectIsEmpty(seen) ? box : seen;
}
- (CGRect)accessibilityFrame { return UIAccessibilityConvertFrameToScreenCoordinates(self.accessibilityFrameInContainerSpace, window_view()); }

- (BOOL)accessibilityActivate {
    go(self);
    if (_sense.role == ROLE_FIELD) desk_act(&_sense, ACT_FOCUS, 0);
    else if (_sense.flags & FLAG_TAPS) desk_act(&_sense, ACT_TAP, 0);
    else return NO;
    return YES;
}
- (void)accessibilityIncrement { desk_act(&_sense, ACT_SET, _sense.value + 0.05f); }
- (void)accessibilityDecrement { desk_act(&_sense, ACT_SET, _sense.value - 0.05f); }

// What VoiceOver reaches comes into sight, and away from the edge: a part that ends there is often taken for the last one.
- (void)accessibilityElementDidBecomeFocused {
    go(self);
    bool moved = _sense.flags & FLAG_AWAY;
    desk_act(&_sense, ACT_SHOW, 0);
    // Under a finger that explores, the page stays where it is. VoiceOver asks what lies there right before, and before a step on by itself much earlier.
    if (touched == self && CACurrentMediaTime() - touched_at < 0.1) return;
    const Sense *list, *page, *me;
    const char *text;
    uint32_t count;
    reader_parts();
    desk_senses(&list, &count, &text);
    if (!(me = seen_as((Seen){list, count, text}, id_of(&_sense))) || !(page = page_around(list, count, me))) return;
    const float above = me->y - page->y, below = page->h - above - me->h, middle = (above - below) / 2, near = page->h / 5;
    // A tall one keeps its start in sight.
    moved |= scroll_to(*page, page->value + (below < near ? MAX(0, MIN(middle, above)) : above < near ? MIN(0, middle) : 0));
    if (!moved) return;
    // In the next moment VoiceOver looks where the part is and what follows it, and keeps that. So the page must be there already.
    window_draw();
    reader_parts();
    UIAccessibilityPostNotification(UIAccessibilityLayoutChangedNotification, nil);
}

// Three fingers move the page that this lies in by most of its height.
- (BOOL)accessibilityScroll:(UIAccessibilityScrollDirection)way {
    if (way == UIAccessibilityScrollDirectionLeft || way == UIAccessibilityScrollDirectionRight) return NO;
    const Sense *list;
    const char *text;
    uint32_t count;
    reader_parts(); // or these would miss what is new in the list, and `parent` counts in an older one
    desk_senses(&list, &count, &text);
    const Sense *around = page_around(list, count, &_sense);
    if (!around) return NO;
    const Sense page = *around;
    if (!scroll_to(page, page.value + (way == UIAccessibilityScrollDirectionUp || way == UIAccessibilityScrollDirectionPrevious ? -0.9f : 0.9f) * page.h)) return NO;
    window_draw(); // VoiceOver looks at once for what lies there now
    UIAccessibilityPostNotification(UIAccessibilityPageScrolledNotification, first_on(page));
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
static NSArray<FloddPart *> *parts, *told, *tree; // `told` is the list that they last heard of
static bool waiting;

// What VoiceOver says when it turned a page: the first part that is whole on it.
static NSString *first_on(Sense page) {
    const Sense *list;
    const char *text;
    uint32_t count;
    reader_parts();
    desk_senses(&list, &count, &text);
    for (uint32_t i = 0; i < count; i++) {
        FloddPart *p = known[@(id_of(&list[i]))];
        const Sense *in = p && !p.inside && list[i].y >= page.y ? page_around(list, count, &list[i]) : NULL;
        if (in && id_of(in) == id_of(&page)) return p.accessibilityLabel;
    }
    return nil;
}

static NSString *slice(const char *text, uint32_t at, uint32_t len) { return [[NSString alloc] initWithBytes:text + at length:len encoding:NSUTF8StringEncoding] ?: @""; }

static void say(const char *text, size_t len, bool urgent) {
    NSMutableDictionary *how = [NSMutableDictionary dictionaryWithObject:urgent ? UIAccessibilityPriorityHigh : UIAccessibilityPriorityDefault forKey:UIAccessibilitySpeechAttributeAnnouncementPriority];
    how[UIAccessibilitySpeechAttributeLanguage] = tongue;
    UIAccessibilityPostNotification(UIAccessibilityAnnouncementNotification, [[NSAttributedString alloc] initWithString:slice(text, 0, (uint32_t)len) attributes:how]);
}

// The voice of the system reads another language as if it were its own, and an app may know only one or let the person choose.
// So the texts themselves say what they are in.
static void find_tongue(const Sense *list, uint32_t count, const char *text) {
    static NSString *known_by;
    NSMutableString *all = [NSMutableString string];
    for (uint32_t i = 0; i < count && all.length < 500; i++) if (list[i].role != ROLE_FIELD) [all appendFormat:@"%@\n", slice(text, list[i].label, list[i].label_len)];
    if (all.length < 40 || [all isEqual:known_by]) return;
    known_by = all;
    NLLanguageRecognizer *ear = [NLLanguageRecognizer new];
    [ear processString:all];
    NSDictionary<NLLanguage, NSNumber *> *best = [ear languageHypothesesWithMaximum:1];
    NLLanguage is = best.allKeys.firstObject;
    if (best[is].doubleValue > 0.8) tongue = [NSLocale.preferredLanguages.firstObject hasPrefix:is] ? nil : is;
}

// The part that went away while this one came with another id is the same to a person, so VoiceOver does not hear it twice.
static FloddPart *twin(const Sense *s, uint64_t within, NSString *label, NSString *test, const Sense *list, uint32_t count) {
    for (FloddPart *p in parts) {
        const Sense was = p.sense;
        if (was.role == s->role && p.within == within && [p.accessibilityLabel isEqual:label] && [p.accessibilityIdentifier isEqual:test] && !seen_as((Seen){list, count, NULL}, id_of(&was))) return p;
    }
    return nil;
}

// The button or link that is all of this heading, such as one that opens what is below.
static const Sense *heads(const Sense *list, uint32_t count, uint32_t i, const char *text) {
    const Sense *s = &list[i], *to = s + 1;
    return s->role == ROLE_HEADING && !s->test_id_len && i + 1 < count && to->flags & FLAG_TAPS && to->parent == s->parent && to->label_len == s->label_len
        && !memcmp(text + to->label, text + s->label, s->label_len) ? to : NULL;
}

// The control beside a text whose name has the same words, so nobody needs to hear them twice: the texts right before it, the one behind
// something to tick, or the heading that it is in. NULL for any other entry.
static const Sense *echo_of(const Sense *list, uint32_t count, uint32_t i, const char *text) {
    const Sense *s = &list[i];
    // The month of a calendar stands in the button above it and is only said when it changes.
    if (s->role == ROLE_STATUS) for (uint32_t k = i; k-- && i - k < 4;) if (list[k].flags & FLAG_TAPS && list[k].label_len == s->label_len && !memcmp(text + list[k].label, text + s->label, s->label_len)) return &list[k];
    if (s->role == ROLE_HEADING) return heads(list, count, i, text);
    if (s->role != ROLE_TEXT || s->test_id_len) return NULL;
    if (i && (s[-1].role == ROLE_CHECKBOX || s[-1].role == ROLE_SWITCH || s[-1].role == ROLE_CHOICE) && s[-1].label_len == s->label_len
        && !memcmp(text + s[-1].label, text + s->label, s->label_len)) return s - 1;
    uint32_t to = i;
    while (to < count && to < i + 8 && list[to].role == ROLE_TEXT) to++;
    if (to == count || !(list[to].flags & FLAG_TAPS || list[to].role == ROLE_SLIDER || list[to].role == ROLE_PROGRESS || list[to].role == ROLE_FIELD)) return NULL;
    // Its name ends with all from here on, and there are commas between them.
    const uint32_t name = list[to].label;
    uint32_t at = name + list[to].label_len;
    for (uint32_t k = to; k-- > i;) {
        const uint32_t len = list[k].label_len;
        if (at < name + len || memcmp(text + at - len, text + list[k].label, len)) return NULL;
        at -= len;
        if (at == name) return k == i ? &list[to] : NULL;
        if (at < name + 2 || memcmp(text + at - 2, ", ", 2)) return NULL;
        at -= 2;
    }
    return &list[to];
}

// A row of a list that only holds texts is one stop, as one that can be tapped.
static bool is_plain(const Sense *list, uint32_t count, uint32_t i) {
    if (i >= count || list[i].role != ROLE_ROW || list[i].flags & FLAG_TAPS || list[i].label_len) return false;
    uint32_t k = i + 1;
    while (k < count && list[k].parent == i && list[k].role == ROLE_TEXT) k++;
    return k > i + 2 && (k == count || list[k].parent < i || list[k].parent >= count);
}

static NSString *name_of(const Sense *list, uint32_t count, uint32_t i, const char *text) {
    NSString *name = slice(text, list[i].label, list[i].label_len);
    if (is_plain(list, count, i)) for (uint32_t k = i + 1; k < count && list[k].parent == i; k++) name = [name stringByAppendingFormat:name.length ? @", %@" : @"%@", slice(text, list[k].label, list[k].label_len)];
    return name;
}

// What swiping a row shows lies hidden under it until then, and is an action of the row.
static bool is_hidden(const Sense *list, uint32_t count, uint32_t i, const char *text) {
    if (is_plain(list, count, i)) return false;
    return is_plain(list, count, list[i].parent) || silent(&list[i]) || (list[i].flags & FLAG_AWAY && list[i].flags & FLAG_ASIDE) || echo_of(list, count, i, text);
}

// Later ones lie above or inside earlier ones, and what scrolls cuts off what it holds.
id reader_hit(CGPoint point) {
    const Sense *list;
    const char *text;
    uint32_t count;
    reader_parts(); // or these would miss what is new in the list
    desk_senses(&list, &count, &text);
    for (uint32_t i = count; i--;) {
        // The words beside a control are as good as the control.
        FloddPart *p = known[@(id_of(echo_of(list, count, i, text) ?: &list[i]))];
        bool on = p && !p.inside && !(list[i].flags & FLAG_AWAY);
        for (uint32_t at = i; on && at < count; at = list[at].parent)
            if (at == i || list[at].role == ROLE_SCROLL || list[at].role == ROLE_LIST) on = CGRectContainsPoint(CGRectMake(list[at].x, list[at].y, list[at].w, list[at].h), point);
        if (on) { touched_at = CACurrentMediaTime(); return touched = p; }
    }
    return nil;
}

// Goes around others.
static bool is_box(const Sense *list, uint32_t count, uint32_t at, const char *text) {
    const Sense *s = &list[at];
    switch (s->role) {
    case ROLE_GROUP: case ROLE_SCROLL: if (!s->label_len) return false; break;
    case ROLE_LIST: case ROLE_DIALOG: case ROLE_MENU: case ROLE_TABS: case ROLE_CHOICES: case ROLE_TABLE: case ROLE_NAVIGATION: case ROLE_MAIN: break;
    default: return false;
    }
    if (s->flags & FLAG_TAPS) return false;
    for (uint32_t i = at + 1; i < count && list[i].parent < count && list[i].parent >= at; i++) if (!is_hidden(list, count, i, text)) return true;
    return false;
}

NSArray *reader_tree(void) { reader_parts(); return tree; }

NSArray *reader_parts(void) {
    const Sense *list;
    const char *text;
    uint32_t count;
    if (!desk_senses(&list, &count, &text) && parts) return parts;
    find_tongue(list, count, text);
    NSMutableDictionary *now = [NSMutableDictionary dictionary];
    NSMutableArray *all = [NSMutableArray array], *top = [NSMutableArray array], *around = [NSMutableArray array]; // `around` has what the inside of each entry is in
    FloddPart *last;
    for (uint32_t i = 0; i < count; i++) {
        const Sense *s = &list[i];
        // Also an action of what is before it, for the list of actions that VoiceOver has.
        if (s->flags & FLAG_ASIDE && s->flags & FLAG_TAPS) {
            const Sense button = *s;
            FloddPart *row = last;
            UIAccessibilityCustomAction *one = [[UIAccessibilityCustomAction alloc] initWithName:slice(text, s->label, s->label_len) actionHandler:^BOOL(UIAccessibilityCustomAction *a) { (void)a; go(row); desk_act(&button, ACT_TAP, 0); return YES; }];
            last.accessibilityCustomActions = [last.accessibilityCustomActions ?: @[] arrayByAddingObject:one];
        }
        const Sense *up = s->parent < count ? &list[s->parent] : NULL;
        id in = up ? around[s->parent] : window_view();
        const bool box = is_box(list, count, i, text);
        [around addObject:in];
        if (!box && is_hidden(list, count, i, text)) continue;
        // The same object for the same part, so that VoiceOver keeps its place.
        const Sense *head = desk_column(list, count, s);
        NSString *label = name_of(list, count, i, text), *test = slice(text, s->test_id, s->test_id_len);
        const uint64_t within = up ? id_of(up) : 0;
        FloddPart *p = known[@(id_of(s))] ?: twin(s, within, label, test, list, count) ?: [[FloddPart alloc] initWithAccessibilityContainer:window_view()];
        p.sense = *s;
        p.within = within;
        p.heads = i && heads(list, count, i - 1, text);
        p.accessibilityLabel = label;
        p.accessibilityCustomActions = nil;
        p.accessibilityContainer = in;
        p.inside = box ? [NSMutableArray array] : nil;
        [in == window_view() ? top : [in inside] addObject:p];
        if (box) around[i] = p;
        else if (!(s->flags & FLAG_ASIDE)) last = p;
        // The text right after a wrong field says why.
        p.accessibilityHint = s->flags & FLAG_WRONG && i + 1 < count && s[1].role == ROLE_STATUS ? slice(text, s[1].label, s[1].label_len) : nil;
        // A cell also says its column, and the head that a table is sorted by which way. Every voice has a word for the arrow.
        if (head) p.content = slice(text, head->label, head->label_len);
        else if (s->role == ROLE_BUTTON) p.content = up && up->role == ROLE_HEAD && up->flags & FLAG_ON ? (up->value ? @"↓" : @"↑") : nil;
        else p.content = slice(text, s->text, s->text_len);
        p.accessibilityIdentifier = test;
        now[@(id_of(s))] = p;
        if (!box) [all addObject:p];
    }
    known = now;
    tree = top;
    // What is there from the start is no news.
    if (!parts) { told = all; next_place(0, list, count, text); desk_heard(say); }
    return parts = all;
}

static uint64_t sum_of(uint64_t sum, const void *from, size_t len) {
    for (const uint8_t *c = from; len--; c++) sum = (sum ^ *c) * 0x100000001b3u;
    return sum;
}

// Whether the list has other parts or names than the last time, or what the reader is on changed. An animation only moves the others, with each picture.
static bool is_news(uint64_t here, Seen now) {
    static uint64_t was, last, last_own;
    uint64_t sum = 0xcbf29ce484222325u, own = sum;
    for (uint32_t i = 0; i < now.n; i++) {
        const Sense *s = &now.list[i];
        const uint32_t what[4] = {s->id[0], s->id[1], s->role, s->flags & ~(uint32_t)FLAG_AWAY};
        sum = sum_of(sum_of(sum, what, sizeof what), now.text + s->label, s->label_len);
        if (id_of(s) == here) own = sum_of(sum_of(own, &s->x, 5 * sizeof(float)), now.text + s->text, s->text_len);
    }
    const bool news = sum != last || (here == was && own != last_own);
    was = here;
    last = sum;
    last_own = own;
    return news;
}

// VoiceOver itself reads the new state of what it is on.
static void tell(void) {
    const Sense *list;
    const char *text;
    uint32_t count;
    desk_senses(&list, &count, &text);
    const Sense on = here ? here.sense : (Sense){0};
    const Place next = next_place(id_of(&on), list, count, text);
    const bool news = is_news(id_of(&on), (Seen){list, count, text});
    FloddPart *to = next.to ? known[@(next.to)] : nil;
    // What nobody hears twice is no part. Its button is.
    for (uint32_t i = 0; next.to && !to && i < count; i++) if (id_of(&list[i]) == next.to) {
        const Sense *echo = echo_of(list, count, i, text);
        to = echo ? known[@(id_of(echo))] : nil;
        break;
    }
    while (to.inside) to = to.inside.firstObject;
    if (to) here = to;
    desk_go(next.to); // the keys of a keyboard come along
    desk_note(next.to);
    // Without a part this one would send it to the start of the screen.
    if (news || to) UIAccessibilityPostNotification(to && next.screen ? UIAccessibilityScreenChangedNotification : UIAccessibilityLayoutChangedNotification, to);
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
