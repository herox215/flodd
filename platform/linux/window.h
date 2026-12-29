// What window.c and reader.c need from each other.
#pragma once
#include <gtk/gtk.h>

GtkWidget *window_view(void); // the widget that shows the app
void device_start(void);      // before the window opens, in an app with device.c
void reader_changed(void);    // the list for screen readers may be a new one
void reader_place(void);      // the view has a new size, and its children wait for theirs
void reader_focus(void);      // the keys went elsewhere
