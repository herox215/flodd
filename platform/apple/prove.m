// Whether it is the person, by finger, watch or password, for packages/flodd/safe.blood.
#import "../desktop/desk.h"
#import "window.h"
#import <LocalAuthentication/LocalAuthentication.h>

static uint32_t asked;
static LAContext *asking;

void face_prove(uint32_t id, const char *why) {
    LAContext *one = [LAContext new];
    NSError *error;
    if (![one canEvaluatePolicy:LAPolicyDeviceOwnerAuthentication error:&error]) { desk_answer(id, REFUSED, NULL, 0, NULL, 0); return; }
    asked = id;
    asking = one;
    // The system refuses to ask without a reason.
    [one evaluatePolicy:LAPolicyDeviceOwnerAuthentication localizedReason:*why ? @(why) : @TITLE reply:^(BOOL is, NSError *no) {
        uint32_t code = is ? DONE : no.code == LAErrorPasscodeNotSet || no.code == LAErrorNotInteractive ? REFUSED : DISMISSED;
        dispatch_async(dispatch_get_main_queue(), ^{
            if (asking == one) asking = nil;
            desk_answer(id, code, NULL, 0, NULL, 0);
        });
    }];
}

bool prove_hang_up(uint32_t id) {
    if (!asking || id != asked) return false;
    [asking invalidate];
    return true;
}
