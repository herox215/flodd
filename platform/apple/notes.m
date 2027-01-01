// Notifications. The system keeps the planned ones, also while the app is closed.
#import "../desktop/desk.h"
#import "window.h"
#import <UserNotifications/UserNotifications.h>

static void answer(uint32_t id, uint32_t code) { desk_answer(id, code, NULL, 0, NULL, 0); }

static NSString *const ADDRESS = @"address";

@interface FloddNotes : NSObject <UNUserNotificationCenterDelegate>
@end

@implementation FloddNotes

// Also while the app is in front, as everywhere else.
- (void)userNotificationCenter:(UNUserNotificationCenter *)center willPresentNotification:(UNNotification *)note
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))done {
    (void)center; (void)note;
    done(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList | UNNotificationPresentationOptionSound);
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)center didReceiveNotificationResponse:(UNNotificationResponse *)response
         withCompletionHandler:(void (^)(void))done {
    (void)center;
    NSString *address = response.notification.request.content.userInfo[ADDRESS];
    dispatch_async(dispatch_get_main_queue(), ^{
#if TARGET_OS_OSX
        [window_view().window makeKeyAndOrderFront:nil]; // a phone does it by itself
#endif
        if (address.length) desk_visit(address.UTF8String);
        done();
    });
}

@end

void device_start(void) {
    static FloddNotes *notes; // the center does not keep it
    notes = [FloddNotes new];
    UNUserNotificationCenter.currentNotificationCenter.delegate = notes;
}

// A short time counts from now. A later one keeps to the clock, also when the computer sleeps or the clock is set.
static UNNotificationTrigger *trigger_at(double at) {
    if (!at) return nil;
    double left = at - NSDate.date.timeIntervalSince1970;
    if (left < 60) return [UNTimeIntervalNotificationTrigger triggerWithTimeInterval:MAX(left, 0.1) repeats:NO];
    NSCalendarUnit all = NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay | NSCalendarUnitHour | NSCalendarUnitMinute | NSCalendarUnitSecond;
    NSDateComponents *parts = [NSCalendar.currentCalendar components:all fromDate:[NSDate dateWithTimeIntervalSince1970:ceil(at)]];
    return [UNCalendarNotificationTrigger triggerWithDateMatchingComponents:parts repeats:NO];
}

// Whether the person allows notifications. While the system still asks, a second question would be a no, so all wait for one answer.
static void ask(void (^then)(uint32_t code)) {
    static NSMutableArray<void (^)(uint32_t)> *waiting;
    if (waiting) { [waiting addObject:then]; return; }
    waiting = [NSMutableArray arrayWithObject:then];
    [UNUserNotificationCenter.currentNotificationCenter requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionSound
                                                                     completionHandler:^(BOOL allowed, NSError *error) {
        bool person = !error || ([error.domain isEqual:UNErrorDomain] && error.code == UNErrorCodeNotificationsNotAllowed);
        dispatch_async(dispatch_get_main_queue(), ^{
            NSArray<void (^)(uint32_t)> *all = waiting;
            waiting = nil;
            for (void (^next)(uint32_t) in all) next(allowed ? RESULT_DONE : person ? RESULT_DISMISSED : RESULT_REFUSED);
        });
    }];
}

// The last order for each tag. An earlier one that waited is not shown any more.
static NSMutableDictionary<NSString *, NSNumber *> *wanted;

void face_note(uint32_t id, const char *tag, double at, const char *title, const char *text, const char *address) {
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title = @(title);
    content.body = @(text);
    content.sound = UNNotificationSound.defaultSound;
    content.userInfo = @{ADDRESS: @(address)};
    NSString *name = @(tag);
    face_withdraw(tag);
    if (!wanted) wanted = [NSMutableDictionary dictionary];
    wanted[name] = @(id);
    ask(^(uint32_t code) {
        if (code != RESULT_DONE || ![wanted[name] isEqual:@(id)]) { answer(id, code); return; }
        UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:name content:content trigger:trigger_at(at)];
        [UNUserNotificationCenter.currentNotificationCenter addNotificationRequest:request withCompletionHandler:^(NSError *problem) {
            dispatch_async(dispatch_get_main_queue(), ^{ answer(id, problem ? RESULT_REFUSED : RESULT_DONE); });
        }];
    });
}

void face_withdraw(const char *tag) {
    [wanted removeObjectForKey:@(tag)];
    UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
    [center removePendingNotificationRequestsWithIdentifiers:@[@(tag)]];
    [center removeDeliveredNotificationsWithIdentifiers:@[@(tag)]];
}
