// Runs the code of an app and its packages behind `w.call`, see native.h. build.sh lists it in CALLS, as X(Battery) X(Steps).
#import "../desktop/desk.h"
#import "native.h"

#define X(name) void name(FloddCall *call);
CALLS
#undef X

static NSMutableDictionary<NSNumber *, FloddCall *> *open_calls; // that wait for an answer

@implementation FloddCall {
    uint32_t order;
}

- (instancetype)initWith:(uint32_t)id_ name:(NSString *)name body:(NSData *)body {
    self = [super init];
    order = id_;
    _name = name;
    _body = body;
    return self;
}

- (NSString *)text { return [[NSString alloc] initWithData:self.body encoding:NSUTF8StringEncoding]; }

// `onCancel` often holds the call, which would then hold itself for good.
- (void)close {
    [open_calls removeObjectForKey:@(order)];
    self.onCancel = nil;
}

// Always later, so that code may answer while it still runs, and from any thread.
- (void)end:(uint32_t)code said:(id)said head:(NSString *)head {
    NSData *body = [said isKindOfClass:NSString.class] ? [said dataUsingEncoding:NSUTF8StringEncoding] : said, *lines = [head dataUsingEncoding:NSUTF8StringEncoding];
    dispatch_async(dispatch_get_main_queue(), ^{
        if (open_calls[@(self->order)] != self) return;
        if (code != RESULT_PIECE) [self close];
        desk_answer(self->order, code, lines.bytes, lines.length, body.bytes, body.length);
    });
}

- (void)answer:(id)said { [self end:RESULT_DONE said:said head:nil]; }
- (void)answer:(id)said head:(NSString *)head { [self end:RESULT_DONE said:said head:head]; }
- (void)more:(id)said { [self end:RESULT_PIECE said:said head:nil]; }
- (void)more:(id)said head:(NSString *)head { [self end:RESULT_PIECE said:said head:head]; }
- (void)refuse { [self end:RESULT_REFUSED said:nil head:nil]; }
- (void)dismiss { [self end:RESULT_DISMISSED said:nil head:nil]; }
- (void)missing { [self end:RESULT_MISSING said:nil head:nil]; }
- (void)offline { [self end:RESULT_OFFLINE said:nil head:nil]; }

@end

void face_call(uint32_t id, const char *to, const uint8_t *body, size_t len) {
    NSString *name = @(to).stringByDeletingPathExtension, *what = @(to).pathExtension;
    FloddCall *call = [[FloddCall alloc] initWith:id name:what body:[NSData dataWithBytes:body length:len]];
    if (!open_calls) open_calls = [NSMutableDictionary dictionary];
    open_calls[@(id)] = call;
    @try {
#define X(one) if ([name isEqual:@#one]) { one(call); return; }
        CALLS
#undef X
        NSLog(@"%s: there is no such code in a folder ios/", to);
    } @catch (NSException *wrong) {
        NSLog(@"the call of %s failed: %@", to, wrong);
    }
    [call refuse];
}

bool call_hang_up(uint32_t id) {
    FloddCall *call = open_calls[@(id)];
    void (^stop)(void) = call.onCancel;
    [call close];
    if (stop) stop();
    return call != nil;
}
