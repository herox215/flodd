// The window of an app on macOS, with AppKit: what desk.c wants from a system, but for work.m and reader.m.
#import "../desktop/desk.h"
#import "../gpu/flodd_gpu.h"
#import "window.h"
#import <QuartzCore/QuartzCore.h>
#ifdef RELOAD
#import <ImageIO/ImageIO.h>
#endif

// What a line of a mouse's wheel moves in points, and how long that glides.
enum { WHEEL_LINE = 16, GLIDE = 45 };

static FloddView *view;
static NSWindow *window;
static FloddGpu *gpu;
static CADisplayLink *frames;
static CALayer *ring;
static NSView *guard; // only below a see-through title bar
static NSTimer *alarm_clock;
static NSString *address;
static uint32_t look;
static int dark = -1;

NSView *window_view(void) { return view; }

static NSString *string(const char *text, size_t len) { return [[NSString alloc] initWithBytes:text length:len encoding:NSUTF8StringEncoding] ?: @""; }

@interface FloddView () <CALayerDelegate>
@end

// Covers the title bar while the mouse is on a control of the app there, so that the control gets the click.
// AppKit leaves only an NSControl out of the area that moves the window, no other view that says no to it.
@interface FloddGuard : NSControl
@end

@implementation FloddGuard
- (NSView *)hitTest:(NSPoint)point { (void)point; return nil; }
- (BOOL)isAccessibilityElement { return NO; }
@end

@implementation FloddView

- (instancetype)initWithFrame:(NSRect)frame {
    if (!(self = [super initWithFrame:frame])) return nil;
    self.wantsLayer = YES;
    // The system asks for the picture of a new size, see displayLayer.
    self.layerContentsRedrawPolicy = NSViewLayerContentsRedrawDuringViewResize;
    [self addTrackingArea:[[NSTrackingArea alloc] initWithRect:NSZeroRect
                                                       options:NSTrackingMouseMoved | NSTrackingMouseEnteredAndExited | NSTrackingActiveInKeyWindow | NSTrackingInVisibleRect
                                                         owner:self
                                                      userInfo:nil]];
    return self;
}

- (CALayer *)makeBackingLayer {
    CAMetalLayer *layer = [CAMetalLayer layer];
    CGColorSpaceRef color = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    layer.colorspace = color;
    CGColorSpaceRelease(color);
    layer.delegate = self;
    return layer;
}

- (BOOL)isFlipped { return YES; }
- (BOOL)acceptsFirstResponder { return YES; }

// Frames

- (void)drawAt:(double)now again:(bool)again {
    uint32_t bits = desk_frame(now, NULL, 0, NULL);
    if (bits & FRAME_AGAIN) return;
    if (bits & FRAME_CHANGED || again) {
        CGSize size = ((CAMetalLayer *)self.layer).drawableSize;
        if (!flodd_gpu_draw(gpu, desk_app, (int32_t)size.width, (int32_t)size.height, NULL)) NSLog(@"the GPU could not draw a frame");
        desk_work();
    }
    [self follow:bits];
}

// What else a frame changes: what a screen reader is told, and how the frame of the window looks.
- (void)follow:(uint32_t)bits {
    if (bits & FRAME_AGAIN) return;
    if (bits & (FRAME_CHANGED | FRAME_REWORDED)) reader_changed();
    int now_dark = (bits & FRAME_DARK_TOP) != 0;
    if (now_dark == dark) return;
    // The frame of the window goes with the app.
    dark = now_dark;
    window.appearance = [NSAppearance appearanceNamed:dark ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
}

- (void)tick:(CADisplayLink *)link {
    link.paused = YES;
    [self drawAt:link.timestamp * 1000 again:false];
}

- (void)fit {
    CAMetalLayer *layer = (CAMetalLayer *)self.layer;
    CGFloat scale = window.backingScaleFactor;
    NSSize size = self.bounds.size;
    if (!desk_app || size.width < 1 || size.height < 1) return;
    layer.contentsScale = scale;
    layer.drawableSize = CGSizeMake(round(size.width * scale), round(size.height * scale));
    guard.frame = NSMakeRect(0, 0, size.width, self.safeAreaInsets.top);
    desk_insets(0, (float)self.safeAreaInsets.top, 0, 0); // the title bar, when the app reaches below it
    desk_resize((float)size.width, (float)size.height, (float)scale);
    [self.layer setNeedsDisplay];
}

- (void)setFrameSize:(NSSize)size { [super setFrameSize:size]; [self fit]; }
- (void)viewDidChangeBackingProperties { [super viewDidChangeBackingProperties]; [self fit]; }

// The picture of a new size, in the same step in which the window gets it.
- (void)displayLayer:(CALayer *)layer {
    if (!desk_app) return;
    ((CAMetalLayer *)layer).presentsWithTransaction = YES;
    [self drawAt:face_now() again:true];
    ((CAMetalLayer *)layer).presentsWithTransaction = NO;
}

// Mouse and touchpad

- (NSPoint)place:(NSEvent *)event { return [self convertPoint:event.locationInWindow fromView:nil]; }

- (void)send:(uint32_t)kind event:(NSEvent *)event {
    NSPoint at = [self place:event];
    desk_pointer(kind, 0, (float)at.x, (float)at.y, true);
}

// Below a see-through title bar AppKit itself moves the window, so it also docks at the edges of the screen. macOS 27.2
// often refuses performWindowDragWithEvent:.
- (BOOL)mouseDownCanMoveWindow { return YES; }

- (void)mouseDown:(NSEvent *)event {
    if (event.modifierFlags & NSEventModifierFlagControl) { [self rightMouseDown:event]; return; }
    [self send:EVENT_DOWN event:event];
}
- (void)mouseDragged:(NSEvent *)event { [self send:EVENT_MOVE event:event]; }
- (void)mouseUp:(NSEvent *)event { [self send:EVENT_UP event:event]; }

- (void)hover:(NSEvent *)event {
    NSPoint at = [self place:event];
    desk_hover((float)at.x, (float)at.y);
}
- (void)mouseMoved:(NSEvent *)event { [self hover:event]; }
- (void)mouseEntered:(NSEvent *)event { [self hover:event]; }
- (void)mouseExited:(NSEvent *)event { (void)event; desk_hover(-1, -1); }

- (void)resetCursorRects { [self addCursorRect:self.bounds cursor:look & ANSWER_HAND ? NSCursor.pointingHandCursor : look & ANSWER_BEAM ? NSCursor.IBeamCursor : NSCursor.arrowCursor]; }

- (void)scrollWheel:(NSEvent *)event {
    NSPoint at = [self place:event];
    // The system itself lets a touchpad's page roll on.
    bool smooth = event.hasPreciseScrollingDeltas;
    double unit = smooth ? 1 : WHEEL_LINE;
    NSEventPhase fingers = event.phase;
    bool gone = fingers & (NSEventPhaseEnded | NSEventPhaseCancelled);
    uint32_t pad = gone || event.momentumPhase ? WHEEL_ROLLS : fingers ? WHEEL_HELD : 0;
    // That fingers came or went counts without a distance too.
    if (gone || fingers & (NSEventPhaseMayBegin | NSEventPhaseBegan)) desk_wheel(false, pad, (float)at.x, (float)at.y, 0, 0);
    if (event.scrollingDeltaX) desk_wheel(true, pad, (float)at.x, (float)at.y, (float)(-event.scrollingDeltaX * unit), 0);
    if (event.scrollingDeltaY) desk_wheel(false, pad, (float)at.x, (float)at.y, (float)(-event.scrollingDeltaY * unit), smooth ? 0 : GLIDE);
}

- (void)magnifyWithEvent:(NSEvent *)event {
    NSPoint at = [self place:event];
    if (event.magnification > -1) desk_zoom((float)at.x, (float)at.y, (float)(-100 * log(1 + event.magnification)));
}

- (NSMenu *)menuForEvent:(NSEvent *)event {
    [self hover:event];
    if (!(look & ANSWER_BEAM) && !desk_field()->id) return nil;
    NSMenu *menu = [NSMenu new];
    [menu addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@""];
    [menu addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@""];
    [menu addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@""];
    [menu addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@""];
    return menu;
}

// Keys. AppKit turns them into commands by the person's settings, and texts pass through the input method.

#ifdef GEAR
static bool shortcut(NSEvent *event) {
    static const struct { unichar key; const char *name; } named[] = {{NSCarriageReturnCharacter, "Enter"}, {NSDeleteFunctionKey, "Delete"}, {' ', "Space"},
        {NSUpArrowFunctionKey, "Up"}, {NSDownArrowFunctionKey, "Down"}, {NSLeftArrowFunctionKey, "Left"}, {NSRightArrowFunctionKey, "Right"}};
    NSString *key = event.charactersIgnoringModifiers.uppercaseString;
    // A keyboard with Cyrillic or Greek letters writes Latin ones while Command is held.
    if (key.length && [key characterAtIndex:0] > 0x36f && [key characterAtIndex:0] < NSUpArrowFunctionKey) key = [event charactersByApplyingModifiers:NSEventModifierFlagCommand].uppercaseString;
    if (!key.length) return false;
    unichar first = [key characterAtIndex:0];
    char name[8] = "";
    if (first >= NSF1FunctionKey && first <= NSF12FunctionKey) snprintf(name, sizeof name, "F%d", first - NSF1FunctionKey + 1);
    else if (first > ' ' && first < NSUpArrowFunctionKey) strlcpy(name, key.UTF8String, sizeof name);
    for (size_t i = 0; i < sizeof named / sizeof *named; i++) if (named[i].key == first) strlcpy(name, named[i].name, sizeof name);
    NSEventModifierFlags held = event.modifierFlags;
    return desk_shortcut(held & NSEventModifierFlagCommand, held & NSEventModifierFlagOption, held & NSEventModifierFlagShift, name);
}

// Those with Command come here first, before the menu.
- (BOOL)performKeyEquivalent:(NSEvent *)event { return (event.modifierFlags & NSEventModifierFlagCommand && shortcut(event)) || [super performKeyEquivalent:event]; }
#endif

#ifdef HOLDS
// The name of a key by its place, as on an American keyboard, or NULL.
static const char *key_at(unsigned short code) {
    static const char *const names[128] = {"A", "S", "D", "F", "H", "G", "Z", "X", "C", "V", "`", "B", "Q", "W", "E", "R", "Y", "T", "1", "2", "3", "4", "6", "5", "=", "9", "7", "-", "8", "0", "]", "O", "U", "[",
        "I", "P", "Enter", "L", "J", "'", "K", ";", "\\", ",", "/", "N", "M", ".", "Tab", "Space", "`", "Backspace", [53] = "Escape", [76] = "Enter",
        [82] = "0", [83] = "1", [84] = "2", [85] = "3", [86] = "4", [87] = "5", [88] = "6", [89] = "7", [91] = "8", [92] = "9",
        [96] = "F5", [97] = "F6", [98] = "F7", [99] = "F3", [100] = "F8", [101] = "F9", [103] = "F11", [109] = "F10", [111] = "F12", [117] = "Delete", [118] = "F4", [120] = "F2", [122] = "F1",
        [123] = "Left", [124] = "Right", [125] = "Down", [126] = "Up"};
    return code < 128 ? names[code] : NULL;
}

- (void)keyUp:(NSEvent *)event { desk_hold(key_at(event.keyCode), false); }

- (void)flagsChanged:(NSEvent *)event {
    NSEventModifierFlags held = event.modifierFlags;
    // Beside Command nobody hears when a key goes up.
    if (held & NSEventModifierFlagCommand) { desk_drop(); return; }
    desk_hold("Shift", held & NSEventModifierFlagShift);
    desk_hold("Control", held & NSEventModifierFlagControl);
    desk_hold("Alt", held & NSEventModifierFlagOption);
}
#endif

- (void)keyDown:(NSEvent *)event {
#ifdef GEAR
    if (shortcut(event)) return;
#endif
#ifdef HOLDS
    if (!(event.modifierFlags & NSEventModifierFlagCommand) && desk_hold(key_at(event.keyCode), true)
        && !(event.modifierFlags & (NSEventModifierFlagControl | NSEventModifierFlagOption))) return;
#endif
    [NSCursor setHiddenUntilMouseMoves:desk_field()->id != 0];
    [self interpretKeyEvents:@[event]];
}

- (void)doCommandBySelector:(SEL)command {
    static const struct { const char *name; int key; } keys[] = {
        {"moveLeft", KEY_LEFT}, {"moveBackward", KEY_LEFT}, {"moveRight", KEY_RIGHT}, {"moveForward", KEY_RIGHT}, {"moveUp", KEY_UP}, {"moveDown", KEY_DOWN},
        {"moveWordLeft", KEY_WORD_LEFT}, {"moveWordBackward", KEY_WORD_LEFT}, {"moveWordRight", KEY_WORD_RIGHT}, {"moveWordForward", KEY_WORD_RIGHT},
        {"moveToBeginningOfLine", KEY_HOME}, {"moveToLeftEndOfLine", KEY_HOME}, {"moveToBeginningOfParagraph", KEY_HOME},
        {"moveToEndOfLine", KEY_END}, {"moveToRightEndOfLine", KEY_END}, {"moveToEndOfParagraph", KEY_END},
        {"moveToBeginningOfDocument", KEY_TOP}, {"scrollToBeginningOfDocument", KEY_TOP}, {"moveToEndOfDocument", KEY_BOTTOM}, {"scrollToEndOfDocument", KEY_BOTTOM},
        {"pageUp", KEY_PAGE_UP}, {"scrollPageUp", KEY_PAGE_UP}, {"pageDown", KEY_PAGE_DOWN}, {"scrollPageDown", KEY_PAGE_DOWN},
        {"deleteBackward", KEY_BACKSPACE}, {"deleteForward", KEY_DELETE}, {"insertNewline", KEY_ENTER}, {"insertLineBreak", KEY_ENTER},
        {"insertNewlineIgnoringFieldEditor", KEY_ENTER}, {"insertTab", KEY_TAB}, {"cancelOperation", KEY_ESCAPE}};
    static const struct { const char *name; int key; } erases[] = {
        {"deleteWordBackward", KEY_WORD_LEFT}, {"deleteWordForward", KEY_WORD_RIGHT}, {"deleteToBeginningOfLine", KEY_HOME}, {"deleteToEndOfLine", KEY_END},
        {"deleteToEndOfParagraph", KEY_END}};
    NSString *name = NSStringFromSelector(command);
    name = [name substringToIndex:name.length - 1]; // the colon
    if ([name isEqual:@"insertBacktab"]) { desk_key(KEY_TAB, true); return; }
    bool shift = [name hasSuffix:@"AndModifySelection"];
    if (shift) name = [name substringToIndex:name.length - strlen("AndModifySelection")];
    for (size_t i = 0; i < sizeof keys / sizeof *keys; i++) if (!strcmp(name.UTF8String, keys[i].name)) { desk_key(keys[i].key, shift); return; }
    for (size_t i = 0; i < sizeof erases / sizeof *erases; i++) if (!strcmp(name.UTF8String, erases[i].name)) { desk_erase(erases[i].key); return; }
}

- (void)undo:(id)sender { (void)sender; desk_key(KEY_UNDO, false); }
- (void)redo:(id)sender { (void)sender; desk_key(KEY_REDO, false); }
- (void)cut:(id)sender { (void)sender; desk_key(KEY_CUT, false); }
- (void)copy:(id)sender { (void)sender; desk_key(KEY_COPY, false); }
- (void)paste:(id)sender { (void)sender; desk_key(KEY_PASTE, false); }
- (void)selectAll:(id)sender { (void)sender; desk_key(KEY_SELECT_ALL, false); }

- (BOOL)validateMenuItem:(NSMenuItem *)item {
    return desk_field()->id != 0 || (item.action != @selector(cut:) && item.action != @selector(paste:) && item.action != @selector(undo:) && item.action != @selector(redo:));
}

// Input methods. Their positions are UTF-16 units, as those of the core.

static NSString *plain(id text) { return [text isKindOfClass:NSAttributedString.class] ? [text string] : text; }

- (void)insertText:(id)text replacementRange:(NSRange)range {
    const char *s = plain(text).UTF8String;
    if (!desk_field()->id) {
        if (!strcmp(s, " ")) desk_key(KEY_SPACE, NSApp.currentEvent.modifierFlags & NSEventModifierFlagShift);
        return;
    }
    bool some = range.location != NSNotFound;
    desk_type(s, strlen(s), some ? (int32_t)range.location : -1, some ? (int32_t)NSMaxRange(range) : -1);
}

- (void)setMarkedText:(id)text selectedRange:(NSRange)chosen replacementRange:(NSRange)range {
    const char *s = plain(text).UTF8String;
    bool some = range.location != NSNotFound;
    if (chosen.location == NSNotFound) chosen = NSMakeRange(plain(text).length, 0);
    desk_preview(s, strlen(s), (int32_t)chosen.location, (int32_t)NSMaxRange(chosen), some ? (int32_t)range.location : -1, some ? (int32_t)NSMaxRange(range) : -1);
}

- (NSString *)content { return string(desk_field()->text, desk_field()->len); }

- (void)unmarkText {
    const Field *f = desk_field();
    if (f->from == f->to) return;
    const char *s = [[self content] substringWithRange:self.markedRange].UTF8String;
    desk_type(s, strlen(s), f->from, f->to);
}

- (BOOL)hasMarkedText { return desk_field()->from != desk_field()->to; }

- (NSRange)markedRange {
    const Field *f = desk_field();
    return f->from == f->to ? NSMakeRange(NSNotFound, 0) : NSMakeRange((NSUInteger)f->from, (NSUInteger)(f->to - f->from));
}

- (NSRange)selectedRange {
    const Field *f = desk_field();
    if (!f->id) return NSMakeRange(NSNotFound, 0);
    return NSMakeRange((NSUInteger)MIN(f->anchor, f->caret), (NSUInteger)abs(f->anchor - f->caret));
}

- (NSAttributedString *)attributedSubstringForProposedRange:(NSRange)range actualRange:(NSRangePointer)actual {
    const Field *f = desk_field();
    if (!f->id || f->purpose == PURPOSE_PASSWORD || f->purpose == PURPOSE_NEW_PASSWORD) return nil;
    NSString *all = [self content];
    range = NSIntersectionRange(range, NSMakeRange(0, all.length));
    if (actual) *actual = range;
    return range.length ? [[NSAttributedString alloc] initWithString:[all substringWithRange:range]] : nil;
}

- (NSArray<NSAttributedStringKey> *)validAttributesForMarkedText { return @[]; }
- (NSUInteger)characterIndexForPoint:(NSPoint)point { (void)point; return NSNotFound; }

- (NSRect)firstRectForCharacterRange:(NSRange)range actualRange:(NSRangePointer)actual {
    const Field *f = desk_field();
    if (actual) *actual = range;
    NSRect caret = NSMakeRect((double)f->x / desk_scale, (double)f->y / desk_scale, 1, (double)f->h / desk_scale);
    return [window convertRectToScreen:[self convertRect:caret toView:nil]];
}

// Screen readers

- (BOOL)isAccessibilityElement { return NO; }
#ifdef VIEW
// Videos and web pages speak for themselves, on top of what the app draws.
- (NSArray *)accessibilityChildren { return [reader_parts() ?: @[] arrayByAddingObjectsFromArray:NSAccessibilityUnignoredChildren(self.subviews)]; }
- (id)accessibilityHitTest:(NSPoint)point {
    NSPoint here = [self convertPoint:[window convertPointFromScreen:point] fromView:nil];
    for (NSView *v in self.subviews.reverseObjectEnumerator) {
        id part = !v.hidden && NSPointInRect(here, v.frame) ? NSAccessibilityUnignoredChildren(@[v]).lastObject : nil;
        if (part) return [part accessibilityHitTest:point] ?: part;
    }
    return reader_hit(point) ?: self;
}
#else
- (NSArray *)accessibilityChildren { return reader_parts(); }
- (id)accessibilityHitTest:(NSPoint)point { return reader_hit(point) ?: self; }
#endif
- (id)accessibilityFocusedUIElement { return reader_focus() ?: self; }

@end

double face_now(void) { return CACurrentMediaTime() * 1000; }

// A hidden window has no frames. Its orders are carried out all the same.
void face_ask(void) { frames.paused = NO; }

#ifdef RELOAD
static bool unseen; // a frame changed while nobody saw the window, so its picture is still to be drawn

// While the window is covered, the layer has nowhere to draw to.
void face_frame(void) {
    if (window.occlusionState & NSWindowOcclusionStateVisible) { [view drawAt:face_now() again:false]; return; }
    uint32_t bits = desk_frame(face_now(), NULL, 0, NULL);
    if (bits & (FRAME_CHANGED | FRAME_REWORDED)) reader_changed();
    if (bits & FRAME_CHANGED) unseen = true;
}

static void window_seen(void) {
    if (!unseen || !(window.occlusionState & NSWindowOcclusionStateVisible)) return;
    unseen = false;
    [view.layer setNeedsDisplay];
}

bool face_shot(const char *path) {
    CGSize size = ((CAMetalLayer *)view.layer).drawableSize;
    size_t width = (size_t)size.width, height = (size_t)size.height;
    uint8_t *pixels = flodd_gpu_pixels(gpu, desk_app, (int32_t)width, (int32_t)height);
    if (!pixels) return false;
    CGColorSpaceRef color = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef context = CGBitmapContextCreate(pixels, width, height, 8, width * 4, color, (CGBitmapInfo)kCGImageAlphaPremultipliedFirst | kCGBitmapByteOrder32Little);
    CGImageRef image = context ? CGBitmapContextCreateImage(context) : NULL;
    NSURL *to = [NSURL fileURLWithPath:@(path)];
    CGImageDestinationRef file = CGImageDestinationCreateWithURL((__bridge CFURLRef)to, CFSTR("public.png"), 1, NULL);
    if (file && image) CGImageDestinationAddImage(file, image, NULL);
    bool saved = file && image && CGImageDestinationFinalize(file);
    if (file) CFRelease(file);
    CGImageRelease(image);
    CGContextRelease(context);
    CGColorSpaceRelease(color);
    free(pixels);
    return saved;
}
#endif

void face_wake(double ms) {
    [alarm_clock invalidate];
    alarm_clock = [NSTimer timerWithTimeInterval:ms / 1000 repeats:NO block:^(NSTimer *timer) { (void)timer; desk_wake(); }];
    // Also while a menu is open or the window changes its size.
    [NSRunLoop.mainRunLoop addTimer:alarm_clock forMode:NSRunLoopCommonModes];
}

void face_soon(void) { dispatch_async(dispatch_get_main_queue(), ^{ desk_stored(); }); }

void face_ring(float x, float y, float w, float h) {
    if (!ring) {
        ring = [CALayer layer];
        ring.borderWidth = 3;
        ring.cornerRadius = 8;
        [view.layer addSublayer:ring];
    }
    [CATransaction begin];
    CATransaction.disableActions = YES;
    ring.borderColor = NSColor.keyboardFocusIndicatorColor.CGColor;
    ring.hidden = w <= 0;
    ring.frame = CGRectInset(CGRectMake(x, y, w, h), -4, -4);
    [CATransaction commit];
    reader_focused();
}

void face_look(uint32_t bits) {
    if (bits == look) return;
    look = bits;
    guard.hidden = !look;
    [window invalidateCursorRectsForView:view];
}

void face_field(bool other) {
    const Field *f = desk_field();
    if (other || f->from == f->to) [view.inputContext discardMarkedText];
    [view.inputContext invalidateCharacterCoordinates];
    if (other) reader_focused();
}

void face_title(const char *title) { window.title = @(title) ?: @TITLE; }

void face_copy(const char *text, size_t len) {
    [NSPasteboard.generalPasteboard clearContents];
    [NSPasteboard.generalPasteboard setString:string(text, len) forType:NSPasteboardTypeString];
}

void face_paste(void) {
    const char *text = [NSPasteboard.generalPasteboard stringForType:NSPasteboardTypeString].UTF8String;
    if (text) desk_paste(text, strlen(text));
}

void face_open(const char *url) {
    NSURL *to = [NSURL URLWithString:@(url)];
    if (to) [NSWorkspace.sharedWorkspace openURL:to];
}

// What the person chose for the system. With "Multicolour" each app keeps its own accent, which is what macOS means by it.
static void tell_around(void) {
    NSColor *color = [NSUserDefaults.standardUserDefaults objectForKey:@"AppleAccentColor"] ? [NSColor.controlAccentColor colorUsingColorSpace:NSColorSpace.sRGBColorSpace] : nil;
    int32_t rgb = color ? (int32_t)lround(color.redComponent * 255) << 16 | (int32_t)lround(color.greenComponent * 255) << 8 | (int32_t)lround(color.blueComponent * 255) : -1;
    uint32_t is = NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion ? AROUND_STILL | AROUND_MOUSE : AROUND_MOUSE;
    if (NSWorkspace.sharedWorkspace.accessibilityDisplayShouldIncreaseContrast) is |= AROUND_CONTRAST;
    if (NSWorkspace.sharedWorkspace.voiceOverEnabled || NSWorkspace.sharedWorkspace.switchControlEnabled) is |= AROUND_SLOW;
    if ([[NSApp.effectiveAppearance bestMatchFromAppearancesWithNames:@[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]] isEqualToString:NSAppearanceNameDarkAqua]) is |= AROUND_DARK;
#ifdef GLASS
    if (!NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceTransparency) is |= AROUND_GLASS;
#endif
    desk_around(rgb, is, 1, NSLocale.preferredLanguages.firstObject.UTF8String);
}

// The program

@interface FloddApp : NSObject <NSApplicationDelegate>
@end

@implementation FloddApp

static NSMenu *submenu(NSMenu *bar, NSString *title) {
    NSMenuItem *item = [bar addItemWithTitle:title action:nil keyEquivalent:@""];
    return item.submenu = [[NSMenu alloc] initWithTitle:title];
}

static void make_menus(void) {
    NSMenu *bar = [NSMenu new];
    NSMenu *app = submenu(bar, @TITLE);
    [app addItemWithTitle:@"About " TITLE action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
    [app addItem:NSMenuItem.separatorItem];
    [app addItemWithTitle:@"Hide " TITLE action:@selector(hide:) keyEquivalent:@"h"];
    [app addItemWithTitle:@"Hide Others" action:@selector(hideOtherApplications:) keyEquivalent:@"h"].keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagOption;
    [app addItemWithTitle:@"Show All" action:@selector(unhideAllApplications:) keyEquivalent:@""];
    [app addItem:NSMenuItem.separatorItem];
    [app addItemWithTitle:@"Quit " TITLE action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenu *edit = submenu(bar, @"Edit");
    [edit addItemWithTitle:@"Undo" action:@selector(undo:) keyEquivalent:@"z"];
    [edit addItemWithTitle:@"Redo" action:@selector(redo:) keyEquivalent:@"Z"];
    [edit addItem:NSMenuItem.separatorItem];
    [edit addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"];
    [edit addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
    [edit addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
    [edit addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];
    NSMenu *windows = submenu(bar, @"Window");
    [windows addItemWithTitle:@"Minimize" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    [windows addItemWithTitle:@"Zoom" action:@selector(performZoom:) keyEquivalent:@""];
    [windows addItemWithTitle:@"Close" action:@selector(performClose:) keyEquivalent:@"w"];
    NSApp.mainMenu = bar;
    NSApp.windowsMenu = windows;
}

#ifdef GEAR
static bool left; // the start of the program is no return

- (void)applicationDidResignActive:(NSNotification *)note { (void)note; left = true; }
- (void)applicationDidBecomeActive:(NSNotification *)note {
    (void)note;
    if (left && desk_app) desk_back();
}
#endif

#ifdef LINKS
// A link that starts the program comes before the window, see OPENS.
- (void)application:(NSApplication *)app openURLs:(NSArray<NSURL *> *)urls {
    (void)app;
    NSString *link = urls.firstObject.absoluteString;
    if (!window) { address = link; return; }
    [window makeKeyAndOrderFront:nil];
    desk_visit(link.UTF8String);
}
#endif

// The system takes a while until it says that the start is finished, and only a link has to be there before the window.
#ifdef LINKS
#define OPENS applicationDidFinishLaunching
#else
#define OPENS applicationWillFinishLaunching
#endif
- (void)OPENS:(NSNotification *)note {
    (void)note;
    make_menus();
#ifdef DEVICE
    device_start();
#endif
    window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 960, 720)
                                         styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
                                           backing:NSBackingStoreBuffered
                                             defer:NO];
    window.releasedWhenClosed = NO;
    window.title = @TITLE;
    window.contentMinSize = NSMakeSize(320, 320);
#ifdef UNDER_TITLE_BAR
    window.styleMask |= NSWindowStyleMaskFullSizeContentView;
    window.titlebarAppearsTransparent = YES;
    window.titleVisibility = NSWindowTitleHidden;
#endif
    [window center];
    [window setFrameAutosaveName:@"window"]; // the system remembers its place and size
    view = [[FloddView alloc] initWithFrame:window.contentLayoutRect];
#ifdef GLASS
    NSVisualEffectView *glass = [[NSVisualEffectView alloc] initWithFrame:view.frame];
    glass.material = NSVisualEffectMaterialSidebar;
    window.contentView = glass;
    view.frame = glass.bounds;
    view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    view.layer.opaque = NO;
    [glass addSubview:view];
#else
    window.contentView = view;
#endif
#ifdef UNDER_TITLE_BAR
    guard = [FloddGuard new];
    guard.hidden = YES;
    [view addSubview:guard];
#endif
    gpu = flodd_gpu_open((__bridge void *)view.layer);
    frames = [view displayLinkWithTarget:view selector:@selector(tick:)];
    [frames addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
    NSSize size = view.bounds.size;
    if (!gpu || !desk_open((float)size.width, (float)size.height, (float)window.backingScaleFactor, address.UTF8String)) {
        fputs("the app did not open\n", stderr);
        exit(1);
    }
    [view fit];
    tell_around();
    void (^again)(NSNotification *) = ^(NSNotification *news) { (void)news; tell_around(); };
    [NSNotificationCenter.defaultCenter addObserverForName:NSSystemColorsDidChangeNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:again];
    [NSWorkspace.sharedWorkspace.notificationCenter addObserverForName:NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification
                                                                object:nil queue:NSOperationQueue.mainQueue usingBlock:again];
    // The window has an appearance of its own, which goes with the app, so only the program hears when that of the system changes.
    [NSApp addObserver:self forKeyPath:@"effectiveAppearance" options:0 context:NULL];
    for (NSString *aid in @[@"voiceOverEnabled", @"switchControlEnabled"]) [NSWorkspace.sharedWorkspace addObserver:self forKeyPath:aid options:0 context:NULL];
#ifdef RELOAD
    [NSNotificationCenter.defaultCenter addObserverForName:NSWindowDidChangeOcclusionStateNotification object:window queue:NSOperationQueue.mainQueue
                                                usingBlock:^(NSNotification *seen) { (void)seen; window_seen(); }];
#endif
    // Before the first picture: a new look of the window makes AppKit ask for another one, which would stay in memory beside it.
    [view follow:desk_frame(face_now(), NULL, 0, NULL)];
    [window makeFirstResponder:view];
#ifdef HOLDS
    [NSNotificationCenter.defaultCenter addObserverForName:NSWindowDidResignKeyNotification object:window queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *lost) { (void)lost; desk_drop(); }];
#endif
#ifdef RELOAD
    // A test plays with the app while the person works in another one, perhaps on another desktop.
    if (getenv("FLODD_BEHIND")) { [window orderBack:nil]; return; }
#endif
    [window makeKeyAndOrderFront:nil];
    [CATransaction flush]; // the first picture comes now, not after the rest of the start
    [NSApp activate];
}

- (void)observeValueForKeyPath:(NSString *)path ofObject:(id)of change:(NSDictionary *)change context:(void *)context {
    (void)path; (void)of; (void)change; (void)context;
    tell_around();
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { (void)app; return YES; }
- (BOOL)applicationSupportsSecureRestorableState:(NSApplication *)app { (void)app; return YES; }

@end

int main(int count, char **words) {
    @autoreleasepool {
        flodd_gpu_warm();
        address = count > 1 && words[1][0] != '-' ? @(words[1]) : @"";
        static FloddApp *delegate; // NSApp does not keep it
        delegate = [FloddApp new];
        [NSApplication sharedApplication].delegate = delegate;
        [NSApp setActivationPolicy:NSApplicationActivationPolicyRegular];
        [NSApp run];
    }
    return 0;
}
