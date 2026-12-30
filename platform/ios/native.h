// Code of an app or a package for `w.call("NAME.what", ..)`: a file NAME.m in its folder ios/ with a function `void NAME(FloddCall *call)`.
// It runs on the main thread. Work that takes long goes to another, from which every method of `call` may be used.
#pragma once
#import "window.h"

// One call of the app, which wants an answer. Only the first of `answer`, `refuse`, `dismiss`, `missing` and `offline` counts.
@interface FloddCall : NSObject
@property(readonly) NSString *name; // `level` for `w.call("Battery.level", ..)`
@property(readonly) NSData *body;
@property(readonly) NSString *text; // the same as text
@property(copy) void (^onCancel)(void); // runs when the app cancels the call before the last answer

// `said` is an NSString or NSData. `head` holds lines `Name: value`, which `r.header("Name")` finds in the app.
- (void)answer:(id)said;
- (void)answer:(id)said head:(NSString *)head;
// An answer after which others follow. The app takes them with `w.called`.
- (void)more:(id)said;
- (void)more:(id)said head:(NSString *)head;
- (void)refuse;  // it does not work here
- (void)dismiss; // the person did not want it
- (void)missing; // there is no such thing
- (void)offline; // no connection
@end
