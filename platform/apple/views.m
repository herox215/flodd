// The videos, moving pictures and web pages of packages/flodd/views.blood, in an app that shows one. They lie over the picture of the app.
#include "../desktop/desk.h"
#include "window.h"
#import <AVKit/AVKit.h>
#import <WebKit/WebKit.h>

enum { PAGE = 1, CONTROLS = 2, PLAYS = 4, LOOPS = 8, MUTED = 16, COVERED = 32, PICTURE = 64, OWN = 128 };

#if TARGET_OS_OSX


@interface FloddFilm : AVPlayerView
@property NSString *url;
@property bool plays, loops;
@end

@implementation FloddFilm
// The player tells screen readers of nothing by itself, so a press starts and stops the video.
- (BOOL)isAccessibilityElement { return YES; }
- (NSAccessibilityRole)accessibilityRole { return NSAccessibilityGroupRole; }
- (BOOL)accessibilityPerformPress {
    if (self.controlsStyle == AVPlayerViewControlsStyleNone) return NO;
    if (self.player.rate > 0) [self.player pause]; else [self.player play];
    return YES;
}
- (void)controls:(bool)on { self.controlsStyle = on ? AVPlayerViewControlsStyleInline : AVPlayerViewControlsStyleNone; }
- (void)over:(NSNotification *)news {
    if (!self.loops || news.object != self.player.currentItem) return;
    [self.player seekToTime:kCMTimeZero];
    [self.player play];
}
@end

// A picture that moves. Clicks go through it to the app.
@interface FloddMoving : NSImageView
@end

@implementation FloddMoving
- (NSView *)hitTest:(NSPoint)point { (void)point; return nil; }
@end

// What is seen of a view: a window onto it, that counts from the top like the app.
@interface FloddCut : NSView
@property NSView *seen;
@end

@implementation FloddCut
- (BOOL)isFlipped { return YES; }
- (NSView *)hitTest:(NSPoint)point { NSView *hit = [super hitTest:point]; return hit == self ? nil : hit; }
@end

static FloddMoving *moving_view(void) {
    FloddMoving *moving = [FloddMoving new];
    moving.animates = YES;
    moving.cell.accessibilityElement = NO; // the app names it already
    moving.imageScaling = NSImageScaleProportionallyUpOrDown;
    // It gives in to the frame of the app instead of asking for the size of the picture.
    [moving setContentCompressionResistancePriority:1 forOrientation:NSLayoutConstraintOrientationHorizontal];
    [moving setContentCompressionResistancePriority:1 forOrientation:NSLayoutConstraintOrientationVertical];
    return moving;
}

static void set_moving(FloddMoving *moving, NSData *file) { moving.image = file ? [[NSImage alloc] initWithData:file] : nil; }
#else
#import <ImageIO/ImageIO.h>


// The player of the system comes as a controller. It speaks to VoiceOver by itself.
@interface FloddFilm : UIView
@property AVPlayerViewController *box;
@property NSString *url;
@property bool plays, loops;
@property(nonatomic) AVPlayer *player;
@end

@implementation FloddFilm
- (AVPlayer *)player { return self.box.player; }
- (void)setPlayer:(AVPlayer *)player {
    self.box = [AVPlayerViewController new];
    self.box.player = player;
    self.box.view.frame = self.bounds;
    self.box.view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.box.view.backgroundColor = UIColor.clearColor;
    [self addSubview:self.box.view];
}
// Its buttons work only as a part of the controller of the window.
- (void)didMoveToWindow {
    [super didMoveToWindow];
    if (!self.box) return;
    if (self.window) { [self.window.rootViewController addChildViewController:self.box]; [self.box didMoveToParentViewController:self.window.rootViewController]; }
    else [self.box removeFromParentViewController];
}
- (void)controls:(bool)on { self.box.showsPlaybackControls = on; self.userInteractionEnabled = on; }
- (void)over:(NSNotification *)news {
    if (!self.loops || news.object != self.player.currentItem) return;
    [self.player seekToTime:kCMTimeZero];
    [self.player play];
}
@end

// A picture that moves. Touches go through it to the app, which also names it.
@interface FloddMoving : UIImageView
@end

@implementation FloddMoving
@end

// What is seen of a view: a window onto it.
@interface FloddCut : UIView
@property UIView *seen;
@end

@implementation FloddCut
- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event { UIView *hit = [super hitTest:point withEvent:event]; return hit == self ? nil : hit; }
@end

static FloddMoving *moving_view(void) {
    FloddMoving *moving = [FloddMoving new];
    moving.contentMode = UIViewContentModeScaleAspectFit;
    return moving;
}

static void set_moving(FloddMoving *moving, NSData *file) {
    __weak FloddMoving *shown = moving;
    if (file) CGAnimateImageDataWithBlock((__bridge CFDataRef)file, NULL, ^(size_t n, CGImageRef image, bool *stop) {
        (void)n;
        if (shown) shown.image = [UIImage imageWithCGImage:image]; else *stop = true;
    });
}
#endif

static NSMutableDictionary<NSString *, FloddCut *> *cuts;

static void remove_cut(NSString *id) {
    FloddCut *cut = cuts[id];
    if ([cut.seen isKindOfClass:FloddFilm.class]) {
        [((FloddFilm *)cut.seen).player pause];
        [NSNotificationCenter.defaultCenter removeObserver:cut.seen];
    }
    [cut removeFromSuperview];
    [cuts removeObjectForKey:id];
}

#ifdef TALKS
// What the pages said that the app has not heard yet, and the order that waits for it.
static NSMutableArray<NSArray<NSString *> *> *said;
static uint32_t ear;

static void hear(void) {
    if (!ear || !said.count) return;
    NSArray<NSString *> *one = said[0];
    uint32_t id = ear;
    [said removeObjectAtIndex:0];
    ear = 0;
    NSData *head = [[@"From: " stringByAppendingString:one[0]] dataUsingEncoding:NSUTF8StringEncoding], *text = [one[1] dataUsingEncoding:NSUTF8StringEncoding];
    desk_answer(id, DONE, head.bytes, head.length, text.bytes, text.length);
}

static NSString *site(NSURL *url) {
    NSString *port = url.port ? [NSString stringWithFormat:@":%@", url.port] : @"";
    return [NSString stringWithFormat:@"%@://%@%@", url.scheme.lowercaseString, url.host.lowercaseString, port];
}

@interface FloddEar : NSObject <WKScriptMessageHandler>
@end

@implementation FloddEar
- (void)userContentController:(WKUserContentController *)from didReceiveScriptMessage:(WKScriptMessage *)message {
    (void)from;
    if (![message.body isKindOfClass:NSString.class]) return;
    WKSecurityOrigin *o = message.frameInfo.securityOrigin;
    NSString *port = o.port ? [NSString stringWithFormat:@":%ld", (long)o.port] : @"";
    if (!said) said = [NSMutableArray new];
    [said addObject:@[[NSString stringWithFormat:@"%@://%@%@", o.protocol, o.host, port], message.body]];
    hear();
}
@end

void talk_order(uint32_t id, uint32_t says, const char *url, const char *text, size_t len) {
    if (!says) { ear = id; hear(); return; }
    NSString *to = site([NSURL URLWithString:@(url)]), *words = [[NSString alloc] initWithBytes:text length:len encoding:NSUTF8StringEncoding];
    if (!words) return;
    // As JSON, so that no text can be read as script.
    NSString *list = [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:@[words] options:0 error:nil] encoding:NSUTF8StringEncoding];
    for (FloddCut *cut in cuts.allValues) {
        WKWebView *web = (WKWebView *)cut.seen;
        if ([web isKindOfClass:WKWebView.class] && [site(web.URL) isEqual:to])
            [web evaluateJavaScript:[NSString stringWithFormat:@"dispatchEvent(new MessageEvent('message', { data: %@[0] })); 0", list] completionHandler:nil];
    }
}

bool talk_hang_up(uint32_t id) {
    if (id != ear) return false;
    ear = 0;
    return true;
}
#endif

static FloddCut *make(NSString *url, int flags) {
    FloddCut *cut = [FloddCut new];
    cut.clipsToBounds = YES;
    NSURL *to = [NSURL URLWithString:url];
    if (![@[@"http", @"https"] containsObject:to.scheme.lowercaseString ?: @""]) to = nil;
    if (flags & PICTURE) {
        FloddMoving *moving = moving_view();
        if (to) [[NSURLSession.sharedSession dataTaskWithURL:to completionHandler:^(NSData *file, NSURLResponse *head, NSError *error) {
            (void)head; (void)error;
            dispatch_async(dispatch_get_main_queue(), ^{ set_moving(moving, file); });
        }] resume];
        cut.seen = moving;
    } else if (flags & PAGE) {
        WKWebViewConfiguration *look = [WKWebViewConfiguration new];
#ifdef TALKS
        [look.userContentController addScriptMessageHandler:[FloddEar new] name:@"flodd"];
        [look.userContentController addUserScript:[[WKUserScript alloc] initWithSource:@"window.flodd = { postMessage: text => webkit.messageHandlers.flodd.postMessage(text) }"
            injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
#endif
        WKWebView *web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:look];
        if (to) [web loadRequest:[NSURLRequest requestWithURL:to]];
        cut.seen = web;
    } else {
        FloddFilm *film = [FloddFilm new];
        film.url = url;
        if (to) film.player = [AVPlayer playerWithURL:to];
        [NSNotificationCenter.defaultCenter addObserver:film selector:@selector(over:) name:AVPlayerItemDidPlayToEndTimeNotification object:nil];
        cut.seen = film;
    }
    [cut addSubview:cut.seen];
    [window_view() addSubview:cut];
    return cut;
}

void views_order(const uint8_t *body, size_t len) {
    static NSMutableDictionary<NSString *, NSString *> *urls;
    if (!cuts) { cuts = [NSMutableDictionary new]; urls = [NSMutableDictionary new]; }
    NSMutableSet *gone = [NSMutableSet setWithArray:cuts.allKeys];
    NSString *text = [[NSString alloc] initWithBytes:body length:len encoding:NSUTF8StringEncoding] ?: @"";
    for (NSString *line in [text componentsSeparatedByString:@"\x1e"]) {
        NSArray<NSString *> *part = [line componentsSeparatedByString:@"\x1f"], *n = [part[0] componentsSeparatedByString:@" "];
        if (part.count < 3 || n.count < 10) continue;
        NSString *id = n[0];
        int flags = n[1].intValue;
        if (flags & OWN) continue; // only Android and browsers have code of an app
        if (cuts[id] && ![urls[id] isEqual:part[1]]) remove_cut(id);
        FloddCut *cut = cuts[id] ?: (cuts[id] = make(part[1], flags));
        urls[id] = part[1];
        [gone removeObject:id];
        double x = n[2].doubleValue, y = n[3].doubleValue, w = n[4].doubleValue, h = n[5].doubleValue;
        double left = n[6].doubleValue, top = n[7].doubleValue, right = n[8].doubleValue, bottom = n[9].doubleValue;
        cut.frame = CGRectMake(x + left, y + top, w - left - right, h - top - bottom); // the view of the app counts from its top
        cut.seen.frame = CGRectMake(-left, -top, w, h);
        cut.seen.accessibilityLabel = part[2].length ? part[2] : nil;
#if TARGET_OS_OSX
        cut.hidden = (flags & COVERED) != 0;
#else
        cut.alpha = flags & COVERED ? 0 : 1; // a film that was `hidden` comes back as a still picture, while its sound goes on
#endif
        if (flags & (PAGE | PICTURE)) continue;
        FloddFilm *film = (FloddFilm *)cut.seen;
        [film controls:flags & CONTROLS];
        film.loops = flags & LOOPS;
        film.player.muted = (flags & MUTED) != 0;
        bool plays = flags & PLAYS;
        if (plays != film.plays) { film.plays = plays; if (plays) [film.player play]; else [film.player pause]; }
    }
    for (NSString *id in gone) { remove_cut(id); [urls removeObjectForKey:id]; }
}
