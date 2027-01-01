// Uses `tasks` the way the keyboard of the system and VoiceOver do, from inside of the app: what no person does by hand after each change.
// run.sh links it into the app. It ends the app with 0, or with 1 and the line that failed.
#import "../../desktop/desk.h"
#import "../window.h"

static int failed;
#define CHECK(is, ...) do { if (!(is)) { failed = 1; fprintf(stderr, "window.m:%d: %s", __LINE__, #is); fprintf(stderr, " " __VA_ARGS__); fputc('\n', stderr); } } while (0)

// Lets the app draw, and so tell what it shows now.
static void rest(double seconds) { [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:seconds]]; }

static UIAccessibilityElement *part(NSString *name) {
    for (UIAccessibilityElement *one in reader_parts()) if ([one.accessibilityLabel isEqual:name]) return one;
    return nil;
}

static UIView<UITextInput> *keyboard(void) {
    for (UIView *one in window_view().subviews) if ([one conformsToProtocol:@protocol(UITextInput)]) return (UIView<UITextInput> *)one;
    return nil;
}

static UITextRange *range(UIView<UITextInput> *in, NSInteger from, NSInteger to) {
    UITextPosition *start = in.beginningOfDocument;
    return [in textRangeFromPosition:[in positionFromPosition:start offset:from] toPosition:[in positionFromPosition:start offset:to]];
}

// The keyboard, the core and a screen reader agree on what is written.
static void written(UIView<UITextInput> *in, NSString *want, int line) {
    NSString *has, *read;
    // The first keyboard of a simulator takes its time, and holds up the frame with the text.
    for (int tries = 0; tries < 30; tries++) {
        rest(0.2);
        has = [in textInRange:[in textRangeFromPosition:in.beginningOfDocument toPosition:in.endOfDocument]], read = part(@"New task").accessibilityValue;
        if ([has isEqual:want] && [read isEqual:want]) return;
    }
    failed = 1;
    fprintf(stderr, "window.m:%d: want \"%s\", the keyboard has \"%s\", a screen reader \"%s\"\n", line, want.UTF8String, has.UTF8String, read.UTF8String);
}
#define WRITTEN(want) written(in, want, __LINE__)

static void writes(void) {
    UIAccessibilityElement *field = part(@"New task");
    CHECK(field && [field.accessibilityIdentifier isEqual:@"new-task"]);
    CHECK([field accessibilityActivate]);
    rest(0.3);
    UIView<UITextInput> *in = keyboard();
    CHECK(in.isFirstResponder);
    [in insertText:@"Milk"];
    WRITTEN(@"Milk");
    // Two units and one letter: nothing cuts it in half.
    [in insertText:@"🥛"];
    WRITTEN(@"Milk🥛");
    CHECK([in offsetFromPosition:in.beginningOfDocument toPosition:in.endOfDocument] == 6);
    [in deleteBackward];
    WRITTEN(@"Milk");
    // A word in preview, as Japanese is written, and then the one that the person chose.
    [in setMarkedText:@"にほ" selectedRange:NSMakeRange(2, 0)];
    WRITTEN(@"Milkにほ");
    CHECK(in.markedTextRange && [[in textInRange:in.markedTextRange] isEqual:@"にほ"]);
    [in setMarkedText:@"日本" selectedRange:NSMakeRange(2, 0)];
    [in unmarkText];
    WRITTEN(@"Milk日本");
    CHECK(!in.markedTextRange);
    // A correction, and a selection that something else takes the place of.
    [in replaceRange:range(in, 0, 4) withText:@"Oats"];
    WRITTEN(@"Oats日本");
    in.selectedTextRange = range(in, 4, 6);
    CHECK([[in textInRange:in.selectedTextRange] isEqual:@"日本"]);
    [in insertText:@" and tea"];
    WRITTEN(@"Oats and tea");
    [in insertText:@"\n"];
    WRITTEN(@"");
}

static void reads(void) {
    UIAccessibilityElement *box = part(@"Done: Oats and tea");
    CHECK(box && [box.accessibilityValue isEqual:@"0"]);
    CHECK([box accessibilityActivate]);
    rest(0.3);
    // The same object, or VoiceOver would lose its place.
    CHECK(part(@"Done: Oats and tea") == box && [box.accessibilityValue isEqual:@"1"], "(%s)", box.accessibilityValue.UTF8String);
    CHECK(part(@"Flodd").accessibilityTraits & UIAccessibilityTraitHeader);
    CHECK(part(@"Add").accessibilityTraits & UIAccessibilityTraitButton);
    CHECK(part(@"Tasks").accessibilityTraits & UIAccessibilityTraitSelected);
    // Nothing goes back from the start.
    CHECK(![window_view() accessibilityPerformEscape]);
    CGRect add = part(@"Add").accessibilityFrameInContainerSpace;
    CHECK(add.size.width >= 44 && add.size.height >= 44 && CGRectContainsRect(window_view().bounds, add));
    UIAccessibilityElement *size = part(@"Text size");
    NSString *before = size.accessibilityValue;
    CHECK(size.accessibilityTraits & UIAccessibilityTraitAdjustable);
    [size accessibilityIncrement];
    rest(0.3);
    CHECK(![part(@"Text size").accessibilityValue isEqual:before], "(%s)", before.UTF8String);
    CHECK([part(@"Rows") accessibilityActivate]);
    rest(0.5);
    CHECK(!part(@"New task") && part(@"Rows").accessibilityTraits & UIAccessibilityTraitSelected);
}

// From a timer, because the work of the main queue waits for the block that it runs now.
__attribute__((constructor)) static void start(void) {
    __block int tries = 0;
    [NSTimer scheduledTimerWithTimeInterval:0.1 repeats:YES block:^(NSTimer *timer) {
        if (!desk_app || !part(@"New task")) { if (++tries < 200) return; fputs("the app shows nothing\n", stderr); exit(1); }
        [timer invalidate];
        rest(0.5);
        writes();
        reads();
        fputs(failed ? "failed\n" : "ok\n", stderr);
        exit(failed);
    }];
}
