// Sharing, photos and notifications, in an app that uses them.
#import "../desktop/desk.h"
#import "window.h"
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <UserNotifications/UserNotifications.h>

static void answer(uint32_t id, uint32_t code, NSData *body) { desk_answer(id, code, NULL, 0, body.bytes, body.length); }

// The share sheet

@interface FloddShare : NSObject <NSSharingServicePickerDelegate>
@property(nonatomic) uint32_t order;
@property(nonatomic, copy) NSString *title;
@end

static FloddShare *sharing; // the picker does not keep it

@implementation FloddShare

- (void)sharingServicePicker:(NSSharingServicePicker *)picker didChooseSharingService:(NSSharingService *)service {
    (void)picker;
    service.subject = self.title;
    sharing = nil;
    answer(self.order, service ? DONE : DISMISSED, nil);
}

@end

static void share(uint32_t id, NSString *title, NSArray *items) {
    // One at a time, and the button that opened it first gets its picture back.
    if (sharing || !items.count) { answer(id, REFUSED, nil); return; }
    sharing = [FloddShare new];
    sharing.order = id;
    sharing.title = title;
    dispatch_async(dispatch_get_main_queue(), ^{
        NSView *view = window_view();
        NSSharingServicePicker *picker = [[NSSharingServicePicker alloc] initWithItems:items];
        picker.delegate = sharing;
        // Beside the mouse, or in the middle for someone who uses the keys.
        NSPoint at = [view convertPoint:view.window.mouseLocationOutsideOfEventStream fromView:nil];
        if (!NSPointInRect(at, view.bounds)) at = NSMakePoint(NSMidX(view.bounds), NSMidY(view.bounds));
        [picker showRelativeToRect:NSMakeRect(at.x, at.y, 1, 1) ofView:view preferredEdge:NSRectEdgeMaxY];
    });
}

void face_share(uint32_t id, const char *title, const char *url, const char *text) {
    NSMutableArray *items = [NSMutableArray array];
    if (*text) [items addObject:@(text)];
    NSURL *link = *url ? [NSURL URLWithString:@(url)] : nil;
    if (link) [items addObject:link];
    share(id, @(title), items);
}

void face_share_file(uint32_t id, const char *name, const char *type, const uint8_t *body, size_t len) {
    (void)type;
    // The other app may read it later, so it stays until the system empties the folder.
    NSURL *folder = [[NSURL fileURLWithPath:NSTemporaryDirectory()] URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
    NSURL *file = [folder URLByAppendingPathComponent:@(name).lastPathComponent];
    bool made = [NSFileManager.defaultManager createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:nil error:nil]
        && [[NSData dataWithBytes:body length:len] writeToURL:file atomically:NO];
    if (made) share(id, nil, @[file]);
    else answer(id, STORAGE, nil);
}

// A photo that the person has. A Mac without a camera also comes here.

// The core knows only these. Others, such as those of an iPhone, become a JPEG.
static NSData *known_format(NSData *file) {
    CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)file, NULL);
    if (!source) return nil;
    NSArray *known = @[UTTypeJPEG.identifier, UTTypePNG.identifier, UTTypeWebP.identifier, UTTypeGIF.identifier, UTTypeBMP.identifier];
    NSMutableData *made = nil;
    if (![known containsObject:(__bridge NSString *)CGImageSourceGetType(source) ?: @""]) {
        made = [NSMutableData data];
        CGImageDestinationRef to = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)made, (__bridge CFStringRef)UTTypeJPEG.identifier, 1, NULL);
        CGImageDestinationAddImageFromSource(to, source, 0, (__bridge CFDictionaryRef)@{(id)kCGImageDestinationLossyCompressionQuality: @0.9});
        if (!CGImageDestinationFinalize(to)) made = nil;
        CFRelease(to);
        file = made;
    }
    CFRelease(source);
    return file;
}

void face_photo(uint32_t id, bool camera) {
    if (camera && camera_open(id)) return;
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.allowedContentTypes = @[UTTypeImage];
    [panel beginSheetModalForWindow:window_view().window completionHandler:^(NSModalResponse pressed) {
        if (pressed != NSModalResponseOK) { answer(id, DISMISSED, nil); return; }
        NSURL *url = panel.URL;
        dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
            NSData *file = [NSData dataWithContentsOfURL:url], *photo = file ? known_format(file) : nil;
            dispatch_async(dispatch_get_main_queue(), ^{ answer(id, photo ? DONE : STORAGE, photo); });
        });
    }];
}

// Notifications. The system keeps the planned ones, also while the app is closed.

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
        [window_view().window makeKeyAndOrderFront:nil];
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
            for (void (^next)(uint32_t) in all) next(allowed ? DONE : person ? DISMISSED : REFUSED);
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
        if (code != DONE || ![wanted[name] isEqual:@(id)]) { answer(id, code, nil); return; }
        UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:name content:content trigger:trigger_at(at)];
        [UNUserNotificationCenter.currentNotificationCenter addNotificationRequest:request withCompletionHandler:^(NSError *problem) {
            dispatch_async(dispatch_get_main_queue(), ^{ answer(id, problem ? REFUSED : DONE, nil); });
        }];
    });
}

void face_withdraw(const char *tag) {
    [wanted removeObjectForKey:@(tag)];
    UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
    [center removePendingNotificationRequestsWithIdentifiers:@[@(tag)]];
    [center removeDeliveredNotificationsWithIdentifiers:@[@(tag)]];
}
