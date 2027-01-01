// The microphone, for packages/flodd/extras/device/record.blood. The system asks the person once.
#import "../desktop/desk.h"
#import "window.h"
#import <AVFoundation/AVFoundation.h>

@interface FloddTake : NSObject <AVAudioRecorderDelegate>
@property(nonatomic) uint32_t order;
@property(nonatomic) AVAudioRecorder *recorder;
@end

static NSMutableDictionary<NSNumber *, FloddTake *> *takes; // also while the system asks

static void rest(void);

static void end(FloddTake *take, uint32_t code) {
    if (takes[@(take.order)] != take) return;
    [takes removeObjectForKey:@(take.order)];
    NSURL *file = take.recorder.url;
    if (file) rest();
    NSData *sound = code == RESULT_DONE ? [NSData dataWithContentsOfURL:file] : nil;
    if (file) [NSFileManager.defaultManager removeItemAtURL:file error:NULL];
    static const char head[] = "Type: audio/mp4";
    if (code == RESULT_DONE && !sound.length) code = RESULT_REFUSED;
    if (code == RESULT_DONE) desk_answer(take.order, RESULT_DONE, head, sizeof head - 1, sound.bytes, sound.length);
    else desk_answer(take.order, code, NULL, 0, NULL, 0);
}

#if TARGET_OS_IPHONE
static void rest(void) {
    if (takes.count) return;
    AVAudioSession *session = AVAudioSession.sharedInstance;
    [session setActive:NO withOptions:AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation error:NULL];
    [session setCategory:AVAudioSessionCategorySoloAmbient error:NULL];
}
#else
static void rest(void) { }
#endif

@implementation FloddTake

// After `stop`, and when the time is over.
- (void)audioRecorderDidFinishRecording:(AVAudioRecorder *)recorder successfully:(BOOL)well { (void)recorder; end(self, well ? RESULT_DONE : RESULT_REFUSED); }
- (void)audioRecorderEncodeErrorDidOccur:(AVAudioRecorder *)recorder error:(NSError *)error { (void)recorder; (void)error; end(self, RESULT_REFUSED); }

- (void)begin:(uint32_t)longest {
#if TARGET_OS_IPHONE
    // Until then a phone only plays, and what plays in another app goes on afterwards.
    AVAudioSession *session = AVAudioSession.sharedInstance;
    [session setCategory:AVAudioSessionCategoryPlayAndRecord withOptions:AVAudioSessionCategoryOptionDefaultToSpeaker error:NULL];
    [session setActive:YES error:NULL];
#endif
    NSURL *file = [[NSURL fileURLWithPath:NSTemporaryDirectory()] URLByAppendingPathComponent:[NSUUID.UUID.UUIDString stringByAppendingString:@".m4a"]];
    NSDictionary *how = @{AVFormatIDKey : @(kAudioFormatMPEG4AAC), AVSampleRateKey : @44100, AVNumberOfChannelsKey : @1, AVEncoderBitRateKey : @96000};
    self.recorder = [[AVAudioRecorder alloc] initWithURL:file settings:how error:NULL];
    self.recorder.delegate = self;
    if (![self.recorder recordForDuration:longest / 1000.0]) end(self, RESULT_REFUSED);
}

@end

void face_record(uint32_t id, uint32_t longest) {
    if (!takes) takes = [NSMutableDictionary dictionary];
    FloddTake *take = [FloddTake new];
    take.order = id;
    takes[@(id)] = take;
    if (![AVCaptureDevice defaultDeviceWithMediaType:AVMediaTypeAudio]) { end(take, RESULT_REFUSED); return; }
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL may) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (takes[@(id)] != take) return;
            if (may) [take begin:longest]; else end(take, RESULT_DISMISSED);
        });
    }];
}

void face_recorded(uint32_t id) {
    FloddTake *take = takes[@(id)];
    if (!take) return;
    if (take.recorder) [take.recorder stop];
    else end(take, RESULT_DISMISSED); // the system still asks, and nothing was heard
}

bool record_hang_up(uint32_t id) {
    FloddTake *take = takes[@(id)];
    if (!take) return false;
    [takes removeObjectForKey:@(id)];
    [take.recorder stop];
    if (take.recorder) rest();
    if (take.recorder) [NSFileManager.defaultManager removeItemAtURL:take.recorder.url error:NULL];
    return true;
}
