// What an app passes on, as the share sheet of the system wants it. The sheet itself is in device.m of each system.
#import "../desktop/desk.h"
#import "window.h"

void face_share(uint32_t id, const char *title, const char *url, const char *text) {
    NSMutableArray *items = [NSMutableArray array];
    if (*text) [items addObject:@(text)];
    NSURL *link = *url ? [NSURL URLWithString:@(url)] : nil;
    if (link) [items addObject:link];
    share_items(id, @(title), items);
}

void face_share_file(uint32_t id, const char *name, const char *type, const uint8_t *body, size_t len) {
    (void)type;
    // The other app may read it later, so it stays until the system empties the folder.
    NSURL *folder = [[NSURL fileURLWithPath:NSTemporaryDirectory()] URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
    NSURL *file = [folder URLByAppendingPathComponent:@(name).lastPathComponent];
    bool made = [NSFileManager.defaultManager createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:nil error:nil]
        && [[NSData dataWithBytes:body length:len] writeToURL:file atomically:NO];
    if (made) share_items(id, nil, @[file]);
    else desk_answer(id, RESULT_STORAGE, NULL, 0, NULL, 0);
}
