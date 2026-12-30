// Sharing and photos, in an app that uses them. Notifications are in ../apple/notes.m.
#import "../desktop/desk.h"
#import "window.h"
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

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
