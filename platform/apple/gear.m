// The orders of packages/flodd/extras/device/gear.blood, in an app that uses one of them: any file, the clipboard, sounds, lines to a server and more.
#import "../desktop/desk.h"
#import "window.h"
#import "gear.h"
#import <AVFoundation/AVFoundation.h>
#import <Network/Network.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static void answer(uint32_t id, uint32_t code, NSData *head, NSData *body) { desk_answer(id, code, head.bytes, head.length, body.bytes, body.length); }

// What goes on until it ends or the app stops it, by the number of its order: how to stop it.
static NSMutableDictionary<NSNumber *, void (^)(void)> *lasting;

static void begin(uint32_t id, void (^stop)(void)) {
    if (!lasting) lasting = [NSMutableDictionary dictionary];
    lasting[@(id)] = stop;
}

bool gear_hang_up(uint32_t id) {
    void (^stop)(void) = lasting[@(id)];
    [lasting removeObjectForKey:@(id)];
    if (stop) stop();
    return stop != nil;
}

static void over(uint32_t id, uint32_t code) {
    if (gear_hang_up(id)) answer(id, code, nil, nil);
}

// Any file

static void pick(uint32_t id, NSString *kinds) {
    NSMutableArray<UTType *> *types = [NSMutableArray array];
    for (NSString *raw in [kinds componentsSeparatedByString:@","]) {
        NSString *kind = [raw stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
        UTType *type = [kind hasPrefix:@"."] ? [UTType typeWithFilenameExtension:[kind substringFromIndex:1]] : kind.length ? [UTType typeWithMIMEType:kind] : nil;
        if (type) [types addObject:type];
    }
    gear_pick(id, types);
}

void gear_picked(uint32_t id, NSURL *url) {
    if (!url) { answer(id, RESULT_DISMISSED, nil, nil); return; }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSData *file = [NSData dataWithContentsOfURL:url];
        NSString *type = [UTType typeWithFilenameExtension:url.pathExtension].preferredMIMEType ?: @"";
        NSString *name = [url.lastPathComponent stringByReplacingOccurrencesOfString:@"\n" withString:@" "];
        NSData *head = [[NSString stringWithFormat:@"Name: %@\nType: %@", name, type] dataUsingEncoding:NSUTF8StringEncoding];
        dispatch_async(dispatch_get_main_queue(), ^{ answer(id, file ? RESULT_DONE : RESULT_STORAGE, head, file); });
    });
}

// Sounds

@interface FloddSound : NSObject <AVAudioPlayerDelegate>
@property(nonatomic) uint32_t order;
@end

@implementation FloddSound

- (void)audioPlayerDidFinishPlaying:(AVAudioPlayer *)player successfully:(BOOL)well {
    (void)player;
    uint32_t id = self.order;
    dispatch_async(dispatch_get_main_queue(), ^{ over(id, well ? RESULT_DONE : RESULT_REFUSED); });
}

@end

// One from an address begins before all of it is there.
static void stream(uint32_t id, NSURL *url, float volume, double from, bool loops) {
    AVPlayerItem *item = [AVPlayerItem playerItemWithURL:url];
    AVPlayer *player = [AVPlayer playerWithPlayerItem:item];
    player.volume = volume;
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    NSMutableArray *ears = [NSMutableArray array];
    [ears addObject:[center addObserverForName:AVPlayerItemDidPlayToEndTimeNotification object:item queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) {
        (void)note;
        if (!loops) { over(id, RESULT_DONE); return; }
        [player seekToTime:kCMTimeZero];
        [player play];
    }]];
    [ears addObject:[center addObserverForName:AVPlayerItemFailedToPlayToEndTimeNotification object:item queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) {
        (void)note;
        over(id, RESULT_OFFLINE);
    }]];
    // A file that cannot be opened at all sends no notification.
    __block NSTimer *look = [NSTimer scheduledTimerWithTimeInterval:0.25 repeats:YES block:^(NSTimer *timer) {
        if (item.status == AVPlayerItemStatusFailed) over(id, [item.error.domain isEqual:NSURLErrorDomain] ? RESULT_OFFLINE : RESULT_REFUSED);
        else if (item.status == AVPlayerItemStatusReadyToPlay) [timer invalidate];
    }];
    begin(id, ^{
        [look invalidate];
        [player pause];
        for (NSObject *ear in ears) [center removeObserver:ear];
    });
    if (from > 0) [player seekToTime:CMTimeMakeWithSeconds(from, 1000)];
    [player play];
}

static void play(uint32_t id, NSString *url, NSString *head, NSData *bytes) {
    NSArray<NSString *> *how = [head componentsSeparatedByString:@"\n"];
    float volume = how[0].floatValue / 100;
    double from = how[1].doubleValue / 1000;
    bool loops = [how[2] isEqual:@"1"];
    if (!bytes.length) {
        NSURL *at = [NSURL URLWithString:url];
        if (at.scheme) stream(id, at, volume, from, loops);
        else answer(id, RESULT_REFUSED, nil, nil);
        return;
    }
    AVAudioPlayer *player = [[AVAudioPlayer alloc] initWithData:bytes error:nil];
    if (!player) { answer(id, RESULT_REFUSED, nil, nil); return; }
    FloddSound *ear = [FloddSound new];
    ear.order = id;
    player.delegate = ear;
    player.volume = volume;
    player.currentTime = from;
    player.numberOfLoops = loops ? -1 : 0;
    begin(id, ^{ player.delegate = nil; [player stop]; (void)ear; });
    [player play];
}

// Lines

static NSMutableDictionary<NSNumber *, NSURLSessionWebSocketTask *> *lines;

@interface FloddLine : NSObject <NSURLSessionWebSocketDelegate>
@end

static uint32_t order_of(NSURLSessionTask *task) { return (uint32_t)task.taskDescription.longLongValue; }

static void lost(uint32_t id, uint32_t code) {
    [lines removeObjectForKey:@(id)];
    over(id, code);
}

static void hear(NSURLSessionWebSocketTask *line) {
    uint32_t id = order_of(line);
    [line receiveMessageWithCompletionHandler:^(NSURLSessionWebSocketMessage *message, NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (lines[@(id)] != line) return;
            if (error) { lost(id, RESULT_OFFLINE); return; }
            bool text = message.type == NSURLSessionWebSocketMessageTypeString;
            answer(id, text ? 200 : 202, nil, text ? [message.string dataUsingEncoding:NSUTF8StringEncoding] : message.data);
            hear(line);
        });
    }];
}

@implementation FloddLine

- (void)URLSession:(NSURLSession *)session webSocketTask:(NSURLSessionWebSocketTask *)line didOpenWithProtocol:(NSString *)protocol {
    (void)session; (void)protocol;
    if (lines[@(order_of(line))] != line) return;
    answer(order_of(line), 101, nil, nil);
    hear(line);
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)line didCompleteWithError:(NSError *)error {
    (void)session;
    if (lines[@(order_of(line))] != line) return;
    lost(order_of(line), error.code == NSURLErrorServerCertificateUntrusted || error.code == NSURLErrorAppTransportSecurityRequiresSecureConnection ? RESULT_REFUSED : RESULT_OFFLINE);
}

@end

static void call(uint32_t id, NSString *url) {
    static NSURLSession *session;
    NSURL *to = [NSURL URLWithString:url];
    if (!to.host || !([to.scheme isEqual:@"wss"] || [to.scheme isEqual:@"ws"])) { answer(id, RESULT_REFUSED, nil, nil); return; }
    if (!session) {
        session = [NSURLSession sessionWithConfiguration:NSURLSessionConfiguration.ephemeralSessionConfiguration delegate:[FloddLine new] delegateQueue:NSOperationQueue.mainQueue];
        lines = [NSMutableDictionary dictionary];
    }
    NSURLSessionWebSocketTask *line = [session webSocketTaskWithURL:to];
    line.taskDescription = [NSString stringWithFormat:@"%u", id];
    line.maximumMessageSize = 64 << 20;
    lines[@(id)] = line;
    begin(id, ^{
        [lines removeObjectForKey:@(id)];
        [line cancelWithCloseCode:NSURLSessionWebSocketCloseCodeNormalClosure reason:nil];
    });
    [line resume];
}

static void say(uint32_t id, bool text, NSData *body) {
    NSString *words = text ? [[NSString alloc] initWithData:body encoding:NSUTF8StringEncoding] ?: @"" : nil;
    NSURLSessionWebSocketMessage *message = text ? [[NSURLSessionWebSocketMessage alloc] initWithString:words] : [[NSURLSessionWebSocketMessage alloc] initWithData:body];
    [lines[@(id)] sendMessage:message completionHandler:^(NSError *error) { (void)error; }]; // the listener hears of a lost line
}

// The network

static void online(uint32_t id) {
    nw_path_monitor_t monitor = nw_path_monitor_create();
    nw_path_monitor_set_queue(monitor, dispatch_get_main_queue());
    nw_path_monitor_set_update_handler(monitor, ^(nw_path_t path) { if (nw_path_get_status(path) == nw_path_status_satisfied) over(id, RESULT_DONE); });
    begin(id, ^{ nw_path_monitor_cancel(monitor); });
    nw_path_monitor_start(monitor);
}

void gear_order(uint32_t kind, uint32_t id, uint32_t ms, const char *name, const char *head, const uint8_t *body, size_t len) {
    NSData *bytes = [NSData dataWithBytes:body length:len];
    switch (kind) {
    case ORDER_PICK: pick(id, @(name)); break;
    case ORDER_CLIP: face_copy((const char *)body, len); break;
    case ORDER_BUZZ: gear_buzz(); break;
    case ORDER_AWAKE: gear_awake(ms); break;
    case ORDER_FULL: gear_full(ms & 1, ms & 2); break;
    case ORDER_SOUND: play(id, @(name), @(head), bytes); break;
    case ORDER_SOCKET: call(id, @(name)); break;
    case ORDER_TELL: say(ms, !*head, bytes); break;
    case ORDER_ONLINE: online(id); break;
    default: break;
    }
}
