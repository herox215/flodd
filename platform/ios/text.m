// The keyboard of the phone. UIKit talks to a view that nobody sees, which shows it the focused field of the core and hands on what a
// person writes, also words in preview, corrections and dictation. The core draws the text, the cursor and the menu itself.
#import "../desktop/desk.h"
#import "window.h"

// Positions are UTF-16 units, as those of the core.
@interface FloddSpot : UITextPosition
@property(nonatomic) NSInteger at;
@end

@implementation FloddSpot
@end

@interface FloddSpan : UITextRange
@property(nonatomic) NSInteger from, to;
@end

static FloddSpot *spot(NSInteger at) { FloddSpot *s = [FloddSpot new]; s.at = at; return s; }
static FloddSpan *span(NSInteger from, NSInteger to) { FloddSpan *s = [FloddSpan new]; s.from = MIN(from, to); s.to = MAX(from, to); return s; }
static NSInteger at(UITextPosition *p) { return ((FloddSpot *)p).at; }

@implementation FloddSpan
- (UITextPosition *)start { return spot(self.from); }
- (UITextPosition *)end { return spot(self.to); }
- (BOOL)isEmpty { return self.from == self.to; }
@end

@interface FloddWriter : UIView <UITextInput>
@end

static FloddWriter *writer;
static bool wanted; // the core wants the keyboard

@implementation FloddWriter {
    UITextInputStringTokenizer *words;
    CGPoint began;
    NSInteger across, down; // how many steps the finger on the space bar has led the cursor
}
@synthesize inputDelegate, markedTextStyle;

static NSString *content(void) { return [[NSString alloc] initWithBytes:desk_field()->text ?: "" length:desk_field()->len encoding:NSUTF8StringEncoding] ?: @""; }
static NSInteger length(void) { return desk_field()->len ? units_of(desk_field()->text, desk_field()->len) : 0; }
static NSInteger inside(NSInteger i) { return MAX(0, MIN(i, length())); }

- (BOOL)canBecomeFirstResponder { return desk_field()->id != 0; }

// The person puts the keyboard away, so the field gives up the focus. A tap on it opens both again.
- (BOOL)resignFirstResponder {
    BOOL left = [super resignFirstResponder];
    if (left && wanted) { wanted = false; if (desk_field()->id) desk_key(KEY_ESCAPE, false); }
    return left;
}

- (BOOL)hasText { return desk_field()->len > 0; }

- (void)insertText:(NSString *)text {
    if ([text isEqual:@"\n"]) { desk_key(KEY_ENTER, false); return; }
    if ([text isEqual:@"\t"]) { desk_key(KEY_TAB, false); return; }
    const char *s = text.UTF8String;
    desk_type(s, strlen(s), -1, -1);
}

- (void)deleteBackward { desk_key(KEY_BACKSPACE, false); }

- (NSString *)textInRange:(UITextRange *)range {
    FloddSpan *r = (FloddSpan *)range;
    NSInteger from = inside(r.from), to = inside(r.to);
    return [content() substringWithRange:NSMakeRange((NSUInteger)from, (NSUInteger)(to - from))];
}

- (void)replaceRange:(UITextRange *)range withText:(NSString *)text {
    FloddSpan *r = (FloddSpan *)range;
    const char *s = text.UTF8String;
    desk_type(s, strlen(s), (int32_t)inside(r.from), (int32_t)inside(r.to));
}

- (UITextRange *)selectedTextRange { return desk_field()->id ? span(desk_field()->anchor, desk_field()->caret) : nil; }
- (void)setSelectedTextRange:(UITextRange *)range {
    FloddSpan *r = (FloddSpan *)range;
    // Nothing takes the place of nothing, and the selection behind it is the new one.
    if (r) desk_preview("", 0, (int32_t)inside(r.from), (int32_t)inside(r.to), 0, 0);
}

- (UITextRange *)markedTextRange { return desk_field()->from != desk_field()->to ? span(desk_field()->from, desk_field()->to) : nil; }
- (void)setMarkedText:(NSString *)text selectedRange:(NSRange)chosen {
    const char *s = text.UTF8String ?: "";
    desk_preview(s, strlen(s), (int32_t)chosen.location, (int32_t)NSMaxRange(chosen), -1, -1);
}
- (void)unmarkText {
    const Field *f = desk_field();
    if (f->from == f->to) return;
    const char *s = [self textInRange:self.markedTextRange].UTF8String;
    desk_type(s, strlen(s), f->from, f->to);
}

- (UITextPosition *)beginningOfDocument { return spot(0); }
- (UITextPosition *)endOfDocument { return spot(length()); }
- (UITextRange *)textRangeFromPosition:(UITextPosition *)from toPosition:(UITextPosition *)to { return span(at(from), at(to)); }
- (UITextPosition *)positionFromPosition:(UITextPosition *)from offset:(NSInteger)way {
    NSInteger to = at(from) + way;
    return to < 0 || to > length() ? nil : spot(to);
}
- (UITextPosition *)positionFromPosition:(UITextPosition *)from inDirection:(UITextLayoutDirection)side offset:(NSInteger)way {
    return [self positionFromPosition:from offset:side == UITextLayoutDirectionLeft || side == UITextLayoutDirectionUp ? -way : way];
}
- (NSComparisonResult)comparePosition:(UITextPosition *)a toPosition:(UITextPosition *)b { return at(a) < at(b) ? NSOrderedAscending : at(a) > at(b) ? NSOrderedDescending : NSOrderedSame; }
- (NSInteger)offsetFromPosition:(UITextPosition *)from toPosition:(UITextPosition *)to { return at(to) - at(from); }
- (UITextPosition *)positionWithinRange:(UITextRange *)range farthestInDirection:(UITextLayoutDirection)side {
    return side == UITextLayoutDirectionLeft || side == UITextLayoutDirectionUp ? range.start : range.end;
}
- (UITextRange *)characterRangeByExtendingPosition:(UITextPosition *)from inDirection:(UITextLayoutDirection)side {
    return side == UITextLayoutDirectionLeft || side == UITextLayoutDirectionUp ? span(0, at(from)) : span(at(from), length());
}
- (id<UITextInputTokenizer>)tokenizer { return words ?: (words = [[UITextInputStringTokenizer alloc] initWithTextInput:self]); }
- (NSWritingDirection)baseWritingDirectionForPosition:(UITextPosition *)position inDirection:(UITextStorageDirection)side { (void)position; (void)side; return NSWritingDirectionNatural; }
- (void)setBaseWritingDirection:(NSWritingDirection)way forRange:(UITextRange *)range { (void)way; (void)range; }

// The core tells only where the cursor is, and what the system shows beside a text goes there.
static CGRect cursor(void) {
    const Field *f = desk_field();
    return CGRectMake(f->x / desk_scale, f->y / desk_scale, 2, f->h / desk_scale);
}
- (CGRect)caretRectForPosition:(UITextPosition *)position { (void)position; return cursor(); }
- (CGRect)firstRectForRange:(UITextRange *)range { (void)range; return cursor(); }
- (NSArray<UITextSelectionRect *> *)selectionRectsForRange:(UITextRange *)range { (void)range; return @[]; }
- (UITextPosition *)closestPositionToPoint:(CGPoint)point { (void)point; return spot(desk_field()->caret); }
- (UITextPosition *)closestPositionToPoint:(CGPoint)point withinRange:(UITextRange *)range { (void)point; return spot(MAX(((FloddSpan *)range).from, MIN(desk_field()->caret, ((FloddSpan *)range).to))); }
- (UITextRange *)characterRangeAtPoint:(CGPoint)point { (void)point; return nil; }

// A finger that rests on the space bar and then moves leads the cursor, a letter for about the width of one.
- (void)beginFloatingCursorAtPoint:(CGPoint)point { began = point; across = down = 0; }
- (void)updateFloatingCursorAtPoint:(CGPoint)point {
    double high = MAX(desk_field()->h / desk_scale, 8);
    NSInteger x = (NSInteger)((point.x - began.x) / (high * 0.4)), y = desk_field()->lines ? (NSInteger)((point.y - began.y) / high) : 0;
    for (; across < x; across++) desk_key(KEY_RIGHT, false);
    for (; across > x; across--) desk_key(KEY_LEFT, false);
    for (; down < y; down++) desk_key(KEY_DOWN, false);
    for (; down > y; down--) desk_key(KEY_UP, false);
}
- (void)endFloatingCursor { }

// What the field is for, see PURPOSE in ../numbers.h.

- (UIKeyboardType)keyboardType {
    switch (desk_field()->purpose) {
    case PURPOSE_ADDRESS: return UIKeyboardTypeURL;
    case PURPOSE_MAIL: case PURPOSE_USER: return UIKeyboardTypeEmailAddress;
    case PURPOSE_NUMBER: return UIKeyboardTypeNumbersAndPunctuation; // the pad for decimals has no minus and no way out
    case PURPOSE_PHONE: return UIKeyboardTypePhonePad;
    case PURPOSE_CODE: return UIKeyboardTypeNumberPad;
    default: return UIKeyboardTypeDefault;
    }
}
- (UITextContentType)textContentType {
    switch (desk_field()->purpose) {
    case PURPOSE_ADDRESS: return UITextContentTypeURL;
    case PURPOSE_MAIL: return UITextContentTypeEmailAddress;
    case PURPOSE_PHONE: return UITextContentTypeTelephoneNumber;
    case PURPOSE_PASSWORD: return UITextContentTypePassword;
    case PURPOSE_NEW_PASSWORD: return UITextContentTypeNewPassword;
    case PURPOSE_USER: return UITextContentTypeUsername;
    case PURPOSE_CODE: return UITextContentTypeOneTimeCode;
    default: return nil;
    }
}
static bool prose(void) { return desk_field()->purpose == 0; }
- (BOOL)isSecureTextEntry { return desk_field()->purpose == PURPOSE_PASSWORD || desk_field()->purpose == PURPOSE_NEW_PASSWORD; }
- (UITextAutocapitalizationType)autocapitalizationType { return prose() ? UITextAutocapitalizationTypeSentences : UITextAutocapitalizationTypeNone; }
- (UITextAutocorrectionType)autocorrectionType { return prose() ? UITextAutocorrectionTypeDefault : UITextAutocorrectionTypeNo; }
- (UITextSpellCheckingType)spellCheckingType { return prose() ? UITextSpellCheckingTypeDefault : UITextSpellCheckingTypeNo; }
- (UIReturnKeyType)returnKeyType { return desk_field()->lines ? UIReturnKeyDefault : desk_field()->purpose == PURPOSE_SEARCH ? UIReturnKeySearch : UIReturnKeyDone; }

// The part of the core speaks for the field.
- (BOOL)isAccessibilityElement { return NO; }

@end

void text_open(UIView *view) {
    writer = [[FloddWriter alloc] initWithFrame:view.bounds];
    writer.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    writer.userInteractionEnabled = NO;
    [view addSubview:writer];
}

void text_show(bool on) {
    wanted = on;
    if (on) { if (![writer becomeFirstResponder]) wanted = false; }
    else if (writer.isFirstResponder) [window_view() becomeFirstResponder]; // which still hears the keys of a real keyboard
}

void text_changed(bool other) {
    if (!writer.isFirstResponder) return;
    [writer.inputDelegate textWillChange:writer];
    [writer.inputDelegate textDidChange:writer];
    [writer.inputDelegate selectionWillChange:writer];
    [writer.inputDelegate selectionDidChange:writer];
    if (other && desk_field()->id) [writer reloadInputViews];
}
