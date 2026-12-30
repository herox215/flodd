// Sharing and photos, in an app that uses them. Notifications are in ../apple/notes.m.
#import "../desktop/desk.h"
#import "window.h"
#import <PhotosUI/PhotosUI.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static void answer(uint32_t id, uint32_t code, NSData *body) { desk_answer(id, code, NULL, 0, body.bytes, body.length); }

// The share sheet

static void share(uint32_t id, NSString *title, NSArray *items) {
    if (!items.count || window_top() != window_view().window.rootViewController) { answer(id, REFUSED, nil); return; }
    UIActivityViewController *sheet = [[UIActivityViewController alloc] initWithActivityItems:items applicationActivities:nil];
    if (title.length) [sheet setValue:title forKey:@"subject"]; // for a mail
    sheet.completionWithItemsHandler = ^(UIActivityType kind, BOOL done, NSArray *back, NSError *error) { (void)kind; (void)back; (void)error; answer(id, done ? DONE : DISMISSED, nil); };
    // An iPad shows it as a bubble, which wants a place.
    UIView *view = window_view();
    sheet.popoverPresentationController.sourceView = view;
    sheet.popoverPresentationController.sourceRect = CGRectMake(CGRectGetMidX(view.bounds), CGRectGetMidY(view.bounds), 1, 1);
    sheet.popoverPresentationController.permittedArrowDirections = 0;
    [window_top() presentViewController:sheet animated:YES completion:nil];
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

// A photo, from the camera or from those that the person has. For the latter the system needs no permission.

@interface FloddPhoto : NSObject <PHPickerViewControllerDelegate, UIImagePickerControllerDelegate, UINavigationControllerDelegate, UIAdaptivePresentationControllerDelegate>
@property(nonatomic) uint32_t order;
@end

static FloddPhoto *current; // the system does not keep it

@implementation FloddPhoto

- (void)end:(uint32_t)code with:(NSData *)file {
    if (current != self) return;
    current = nil;
    answer(self.order, code, file);
}

- (void)picker:(PHPickerViewController *)picker didFinishPicking:(NSArray<PHPickerResult *> *)found {
    [picker dismissViewControllerAnimated:YES completion:nil];
    if (!found.count) { [self end:DISMISSED with:nil]; return; }
    [found[0].itemProvider loadDataRepresentationForTypeIdentifier:UTTypeImage.identifier completionHandler:^(NSData *file, NSError *error) {
        (void)error;
        NSData *photo = file ? known_format(file) : nil;
        dispatch_async(dispatch_get_main_queue(), ^{ [self end:photo ? DONE : STORAGE with:photo]; });
    }];
}

- (void)imagePickerController:(UIImagePickerController *)picker didFinishPickingMediaWithInfo:(NSDictionary<UIImagePickerControllerInfoKey, id> *)info {
    [picker dismissViewControllerAnimated:YES completion:nil];
    UIImage *image = info[UIImagePickerControllerOriginalImage];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSData *photo = image ? UIImageJPEGRepresentation(image, 0.9) : nil;
        dispatch_async(dispatch_get_main_queue(), ^{ [self end:photo ? DONE : STORAGE with:photo]; });
    });
}

- (void)imagePickerControllerDidCancel:(UIImagePickerController *)picker { [picker dismissViewControllerAnimated:YES completion:nil]; [self end:DISMISSED with:nil]; }
- (void)presentationControllerDidDismiss:(UIPresentationController *)sheet { (void)sheet; [self end:DISMISSED with:nil]; } // pulled down

@end

void face_photo(uint32_t id, bool camera) {
    if (current) { answer(id, REFUSED, nil); return; }
    current = [FloddPhoto new];
    current.order = id;
    UIViewController *sheet;
    if (camera && [UIImagePickerController isSourceTypeAvailable:UIImagePickerControllerSourceTypeCamera]) {
        UIImagePickerController *taker = [UIImagePickerController new];
        taker.sourceType = UIImagePickerControllerSourceTypeCamera;
        taker.delegate = current;
        sheet = taker;
    } else {
        PHPickerConfiguration *how = [PHPickerConfiguration new];
        how.filter = PHPickerFilter.imagesFilter;
        PHPickerViewController *picker = [[PHPickerViewController alloc] initWithConfiguration:how];
        picker.delegate = current;
        sheet = picker;
    }
    sheet.presentationController.delegate = current;
    [window_top() presentViewController:sheet animated:YES completion:nil];
}
