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

#ifdef SOUNDS
// Sounds

// How loud and how fast it is, and where it comes from.
typedef struct { float volume, speed, side; } How;

static How how_of(NSArray<NSString *> *head) { return (How){ head[0].floatValue / 100, head[3].floatValue / 1000, head[4].floatValue / 100 - 1 }; }

// How to change those that play, by the number of their order.
static NSMutableDictionary<NSNumber *, void (^)(How)> *playing;

static void plays(uint32_t id, void (^tune)(How), void (^stop)(void)) {
    if (!playing) playing = [NSMutableDictionary dictionary];
    playing[@(id)] = tune;
    begin(id, ^{ [playing removeObjectForKey:@(id)]; stop(); });
}

// A short sound goes through one engine that stays open, as a game begins many in a second. It makes them higher too, which no player does.
enum { SHORT_SOUND = 1 << 20, KEPT_UP_TO = 10 /* s */, ENGINE_RESTS = 10 /* s */, SOUNDS_KEPT = 64 };

// What one sound after the other goes through, as the engine takes long to get a new one.
@interface FloddVoice : NSObject
@property(nonatomic) AVAudioPlayerNode *node;
@property(nonatomic) AVAudioUnitVarispeed *speed;
@property(nonatomic) AVAudioMixerNode *mix;
@property(nonatomic) AVAudioFormat *format;
@end

@implementation FloddVoice
@end

static AVAudioEngine *engine;
static NSMutableArray<FloddVoice *> *resting;
static NSCache<NSData *, AVAudioPCMBuffer *> *heard;
static NSUInteger speaking, spoken;

static AVAudioPCMBuffer *buffer_of(NSData *bytes) {
    AVAudioPCMBuffer *buffer = [heard objectForKey:bytes];
    if (buffer) return buffer;
    // The engine reads files only.
    NSURL *at = [NSFileManager.defaultManager.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
    if (![bytes writeToURL:at atomically:NO]) return nil;
    AVAudioFile *file = [[AVAudioFile alloc] initForReading:at error:nil];
    if (file && file.length && file.length <= KEPT_UP_TO * file.processingFormat.sampleRate) {
        buffer = [[AVAudioPCMBuffer alloc] initWithPCMFormat:file.processingFormat frameCapacity:(AVAudioFrameCount)file.length];
        if (![file readIntoBuffer:buffer error:nil]) buffer = nil;
    }
    [NSFileManager.defaultManager removeItemAtURL:at error:nil];
    if (!heard) { heard = [NSCache new]; heard.countLimit = SOUNDS_KEPT; }
    if (buffer) [heard setObject:buffer forKey:bytes];
    return buffer;
}

static FloddVoice *voice_for(AVAudioFormat *format) {
    // A loop does not hold what it walks through, and after the removal nobody else does.
    for (FloddVoice *each in resting) if ([each.format isEqual:format]) { FloddVoice *v = each; [resting removeObject:v]; return v; }
    FloddVoice *v = [FloddVoice new];
    v.node = [AVAudioPlayerNode new];
    v.speed = [AVAudioUnitVarispeed new];
    v.mix = [AVAudioMixerNode new];
    v.format = format;
    for (AVAudioNode *n in @[v.node, v.speed, v.mix]) [engine attachNode:n];
    [engine connect:v.node to:v.speed format:format];
    [engine connect:v.speed to:v.mix format:format];
    [engine connect:v.mix to:engine.mainMixerNode format:nil];
    return v;
}

static bool speak(uint32_t id, How how, bool loops, NSData *bytes) {
    AVAudioPCMBuffer *buffer = bytes.length < SHORT_SOUND ? buffer_of(bytes) : nil;
    if (!buffer) return false;
    if (!engine) { engine = [AVAudioEngine new]; resting = [NSMutableArray array]; }
    FloddVoice *v = voice_for(buffer.format);
    if (!engine.running && ![engine startAndReturnError:nil]) { [resting addObject:v]; return false; }
    void (^tune)(How) = ^(How h) { v.mix.volume = h.volume; v.mix.pan = h.side; v.speed.rate = h.speed; };
    tune(how);
    speaking++;
    plays(id, tune, ^{
        [v.node stop];
        [resting addObject:v];
        const NSUInteger now = ++spoken;
        // An open engine takes power.
        if (!--speaking) dispatch_after(dispatch_time(DISPATCH_TIME_NOW, ENGINE_RESTS * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ if (!speaking && spoken == now) [engine pause]; });
    });
    [v.node scheduleBuffer:buffer atTime:nil options:loops ? AVAudioPlayerNodeBufferLoops : 0 completionCallbackType:AVAudioPlayerNodeCompletionDataPlayedBack
        completionHandler:^(AVAudioPlayerNodeCompletionCallbackType type) { (void)type; dispatch_async(dispatch_get_main_queue(), ^{ over(id, RESULT_DONE); }); }];
    [v.node play];
    return true;
}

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
static void stream(uint32_t id, NSURL *url, How how, double from, bool loops) {
    AVPlayerItem *item = [AVPlayerItem playerItemWithURL:url];
    AVPlayer *player = [AVPlayer playerWithPlayerItem:item];
    // So that what plays faster is higher as well.
    item.audioTimePitchAlgorithm = AVAudioTimePitchAlgorithmVarispeed;
    void (^tune)(How) = ^(How h) { player.volume = h.volume; player.rate = h.speed; };
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    NSMutableArray *ears = [NSMutableArray array];
    [ears addObject:[center addObserverForName:AVPlayerItemDidPlayToEndTimeNotification object:item queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note) {
        (void)note;
        if (!loops) { over(id, RESULT_DONE); return; }
        const float speed = player.rate ?: how.speed;
        [player seekToTime:kCMTimeZero];
        player.rate = speed;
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
    plays(id, tune, ^{
        [look invalidate];
        [player pause];
        for (NSObject *ear in ears) [center removeObserver:ear];
    });
    if (from > 0) [player seekToTime:CMTimeMakeWithSeconds(from, 1000)];
    tune(how); // a rate that is not 0 lets it play
}

static void play(uint32_t id, NSString *url, NSString *head, NSData *bytes) {
    NSArray<NSString *> *all = [head componentsSeparatedByString:@"\n"];
    const How how = how_of(all);
    double from = all[1].doubleValue / 1000;
    bool loops = [all[2] isEqual:@"1"];
    if (!bytes.length) {
        NSURL *at = [NSURL URLWithString:url];
        if (at.scheme) stream(id, at, how, from, loops);
        else answer(id, RESULT_REFUSED, nil, nil);
        return;
    }
    if (from == 0 && speak(id, how, loops, bytes)) return;
    AVAudioPlayer *player = [[AVAudioPlayer alloc] initWithData:bytes error:nil];
    if (!player) { answer(id, RESULT_REFUSED, nil, nil); return; }
    FloddSound *ear = [FloddSound new];
    ear.order = id;
    player.delegate = ear;
    player.enableRate = YES;
    player.currentTime = from;
    player.numberOfLoops = loops ? -1 : 0;
    void (^tune)(How) = ^(How h) { player.volume = h.volume; player.pan = h.side; player.rate = h.speed; };
    tune(how);
    plays(id, tune, ^{ player.delegate = nil; [player stop]; (void)ear; });
    [player play];
}
#endif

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
#ifdef SOUNDS
    case ORDER_SOUND:
        if (!ms) play(id, @(name), @(head), bytes);
        else if (playing[@(ms)]) playing[@(ms)](how_of([@(head) componentsSeparatedByString:@"\n"]));
        break;
#endif
    case ORDER_SOCKET: call(id, @(name)); break;
    case ORDER_TELL: say(ms, !*head, bytes); break;
    case ORDER_ONLINE: online(id); break;
    default: break;
    }
}
