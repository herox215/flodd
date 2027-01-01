// Signing in, for packages/flodd/extras/device/safe.blood, in the window that the system has for this. It knows the passwords of the browser.
#import "../desktop/desk.h"
#import "window.h"
#import <AuthenticationServices/AuthenticationServices.h>
#import <CommonCrypto/CommonDigest.h>
#import <Security/Security.h>

@interface FloddEntry : NSObject <ASWebAuthenticationPresentationContextProviding>
@property(nonatomic) uint32_t order;
@property(nonatomic) ASWebAuthenticationSession *session;
@end

@implementation FloddEntry
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session { (void)session; return window_view().window; }
@end

static FloddEntry *current;

// Bytes as a part of an address.
static NSString *plain(NSData *bytes) {
    NSString *text = [bytes base64EncodedStringWithOptions:0];
    text = [[text stringByReplacingOccurrencesOfString:@"+" withString:@"-"] stringByReplacingOccurrencesOfString:@"/" withString:@"_"];
    return [text stringByReplacingOccurrencesOfString:@"=" withString:@""];
}

static NSString *random_word(void) {
    NSMutableData *bytes = [NSMutableData dataWithLength:32];
    if (SecRandomCopyBytes(kSecRandomDefault, bytes.length, bytes.mutableBytes) != errSecSuccess) abort();
    return plain(bytes);
}

void face_enter(uint32_t id, const char *url, const char *done) {
    (void)done;
    [current.session cancel]; // only one at a time
    NSString *scheme = [@APP_ID.lowercaseString stringByReplacingOccurrencesOfString:@"_" withString:@"-"], *back = [scheme stringByAppendingString:@":/signed-in"];
    NSString *state = random_word(), *verifier = random_word(), *whole = @(url);
    NSData *word = [verifier dataUsingEncoding:NSUTF8StringEncoding];
    NSMutableData *hash = [NSMutableData dataWithLength:CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(word.bytes, (CC_LONG)word.length, hash.mutableBytes);
    bool checked = [whole containsString:@"{state}"];
    whole = [whole stringByReplacingOccurrencesOfString:@"{back}" withString:[back stringByAddingPercentEncodingWithAllowedCharacters:NSCharacterSet.alphanumericCharacterSet]];
    whole = [[whole stringByReplacingOccurrencesOfString:@"{state}" withString:state] stringByReplacingOccurrencesOfString:@"{challenge}" withString:plain(hash)];
    NSURL *to = [NSURL URLWithString:whole];
    if (![@[@"https", @"http"] containsObject:to.scheme.lowercaseString ?: @""]) { desk_answer(id, RESULT_REFUSED, NULL, 0, NULL, 0); return; }
    FloddEntry *entry = [FloddEntry new];
    entry.order = id;
    entry.session = [[ASWebAuthenticationSession alloc] initWithURL:to callback:[ASWebAuthenticationSessionCallback callbackWithCustomScheme:scheme]
                                                  completionHandler:^(NSURL *came, NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (current == entry) current = nil;
            NSString *address = came.absoluteString;
            uint32_t code = came ? !checked || [address containsString:state] ? RESULT_DONE : RESULT_REFUSED : error.code == ASWebAuthenticationSessionErrorCodeCanceledLogin ? RESULT_DISMISSED : RESULT_REFUSED;
            const char *text = code == RESULT_DONE ? address.UTF8String : NULL, *head = text ? [NSString stringWithFormat:@"Back: %@\nVerifier: %@", back, verifier].UTF8String : NULL;
            desk_answer(id, code, head, head ? strlen(head) : 0, text, text ? strlen(text) : 0);
        });
    }];
    entry.session.presentationContextProvider = entry;
    current = entry;
    if (![entry.session start]) { current = nil; desk_answer(id, RESULT_REFUSED, NULL, 0, NULL, 0); }
}

bool enter_hang_up(uint32_t id) {
    if (!current || id != current.order) return false;
    [current.session cancel];
    return true;
}
