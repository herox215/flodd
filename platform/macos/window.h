// What window.m and reader.m need from each other.
#pragma once
#import <Cocoa/Cocoa.h>

@interface FloddView : NSView <NSTextInputClient, NSMenuItemValidation>
@end

NSView *window_view(void);     // the view that shows the app
void device_start(void);       // before the window opens, in an app with device.m
bool camera_open(uint32_t id); // takes a photo for this order; false without a camera
NSData *known_format(NSData *file); // the file of a photo, as a JPEG if the core cannot read what it is
void share_items(uint32_t id, NSString *title, NSArray *items); // opens the share sheet, and answers the order
NSArray *reader_parts(void);   // what is on the screen, for VoiceOver and test tools
id reader_hit(NSPoint point);  // the smallest part at a place on the screen
id reader_focus(void);         // the part that the keys are on
void reader_changed(void);     // the list may be a new one
void reader_focused(void);     // the keys went elsewhere
