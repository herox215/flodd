// The orders of packages/flodd/extras/device/gear.blood that need the window. The others are in ../apple/gear.m.
#import "../desktop/desk.h"
#import "../apple/gear.h"
#import "window.h"

@interface FloddPick : NSObject <UIDocumentPickerDelegate>
@property(nonatomic) uint32_t order;
@end

static FloddPick *current; // the system does not keep it

@implementation FloddPick

- (void)end:(NSURL *)url {
    if (current != self) return;
    current = nil;
    gear_picked(self.order, url);
}

- (void)documentPicker:(UIDocumentPickerViewController *)picker didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls { (void)picker; [self end:urls.firstObject]; }
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)picker { (void)picker; [self end:nil]; }

@end

void gear_pick(uint32_t id, NSArray<UTType *> *types) {
    if (current) { desk_answer(id, RESULT_REFUSED, NULL, 0, NULL, 0); return; }
    current = [FloddPick new];
    current.order = id;
    // The system copies the file for the app, so nothing has to be opened and closed for it.
    UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:types.count ? types : @[UTTypeItem] asCopy:YES];
    picker.delegate = current;
    [window_top() presentViewController:picker animated:YES completion:nil];
}

void gear_buzz(void) { [[[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleMedium] impactOccurred]; }
void gear_awake(bool on) { UIApplication.sharedApplication.idleTimerDisabled = on; }
void gear_full(bool on, bool sideways) { window_full(on, sideways); }
