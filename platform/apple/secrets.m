// The secrets of packages/flodd/extras/device/safe.blood in the keychain of a Mac, iPhone and iPad.
#import "../desktop/desk.h"
#import "window.h"
#import <Security/Security.h>

enum { READ, KEEP, FORGET_IT };

// The keychain can ask the person and waits for them, so it never does that on the main thread. One after the other.
static dispatch_queue_t worker(void) {
    static dispatch_queue_t queue;
    if (!queue) queue = dispatch_queue_create("secrets", DISPATCH_QUEUE_SERIAL);
    return queue;
}

static uint32_t meaning(OSStatus status) {
    switch (status) {
    case errSecSuccess: return RESULT_DONE;
    case errSecItemNotFound: return RESULT_MISSING;
    case errSecUserCanceled: case errSecAuthFailed: return RESULT_DISMISSED;
    default: return RESULT_REFUSED;
    }
}

void face_secret(uint32_t order, uint32_t what, const char *key, const uint8_t *secret, size_t len) {
    NSData *kept = [NSData dataWithBytes:secret length:len];
    NSDictionary *item = @{(id)kSecClass : (id)kSecClassGenericPassword, (id)kSecAttrService : @APP_ID, (id)kSecAttrAccount : @(key)};
    dispatch_async(worker(), ^{
        OSStatus status;
        CFTypeRef found = NULL;
        if (what == READ) {
            NSMutableDictionary *ask = [item mutableCopy];
            ask[(id)kSecReturnData] = @YES;
            status = SecItemCopyMatching((__bridge CFDictionaryRef)ask, &found);
        } else if (what == KEEP) {
            status = SecItemUpdate((__bridge CFDictionaryRef)item, (__bridge CFDictionaryRef)@{(id)kSecValueData : kept});
            if (status == errSecItemNotFound) {
                NSMutableDictionary *all = [item mutableCopy];
                all[(id)kSecValueData] = kept;
                all[(id)kSecAttrLabel] = @TITLE;
                status = SecItemAdd((__bridge CFDictionaryRef)all, NULL);
            }
        } else {
            status = SecItemDelete((__bridge CFDictionaryRef)item);
            if (status == errSecItemNotFound) status = errSecSuccess;
        }
        NSData *read = CFBridgingRelease(found);
        dispatch_async(dispatch_get_main_queue(), ^{ desk_answer(order, meaning(status), NULL, 0, read.bytes, read.length); });
    });
}
