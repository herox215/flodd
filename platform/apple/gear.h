// What gear.m wants from the window of a system, in its gear_window.m.
#pragma once
#import <Foundation/Foundation.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

void gear_pick(uint32_t id, NSArray<UTType *> *types); // asks for a file, any without `types`, and calls gear_picked
void gear_picked(uint32_t id, NSURL *url);             // nil when the person wants none
void gear_buzz(void);
void gear_awake(bool on);
void gear_full(bool on, bool sideways); // `sideways` turns a phone on its side for as long
