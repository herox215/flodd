// What the files of this folder and of ../apple need from each other.
#pragma once
#import <UIKit/UIKit.h>

@interface FloddView : UIView
@end

UIView *window_view(void);          // the view that shows the app
void window_draw(void);             // what changed is on the screen at once, not with the next picture
UIViewController *window_top(void); // what a sheet or a camera opens over
void window_full(bool on, bool sideways); // without the bars of the system, and a phone on its side
void device_start(void);            // before the window opens, in an app with notes.m
NSData *known_format(NSData *file); // the file of a photo, as a JPEG if the core cannot read what it is
void share_items(uint32_t id, NSString *title, NSArray *items); // opens the share sheet, and answers the order
NSArray *reader_parts(void);        // what is on the screen, for VoiceOver and test tools
id reader_hit(CGPoint point);       // the part there, or nil
NSArray *reader_tree(void);         // the same in its groups, lists and tables
void reader_changed(void);          // the list may be a new one

// The focused field for the keyboard, in text.m.
void text_open(UIView *view);
void text_show(bool on);     // the core wants the keyboard, or no longer
void text_changed(bool other);
