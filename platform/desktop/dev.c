// Hot reload in a window, only in a build with RELOAD=1: platform/dev/core.c stands in for the app's code and takes a new version
// from the folder FLODD_DEV with the next frame. This file asks for that frame. When a change does not compile, `flodd dev` puts what
// is wrong into the file `trouble` there, and the title of the window says it. The requests of an agent, see core.c, come the same
// way. For a picture it puts the file `shoot` there, and gets `shot.png`.
#include "desk.h"
#include <pthread.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

static char title[256] = TITLE;
static struct timespec seen;
static atomic_bool late; // the window has no frames, so a request still lies there

enum { LOOK = 20, PATIENCE = 10 }; // milliseconds between two looks, and how many of them a request may take

static bool there(const char *name, char path[1024]) {
    const char *folder = getenv("FLODD_DEV");
    return folder && snprintf(path, 1024, "%s/%s", folder, name) < 1024 && !access(path, F_OK);
}

static struct timespec changed(void) {
    struct stat s;
    if (stat(getenv("FLODD_DEV"), &s)) return seen;
#ifdef __APPLE__
    return s.st_mtimespec;
#else
    return s.st_mtim;
#endif
}

static void *watch(void *none) {
    (void)none;
    int waited = 0;
    char path[1024];
    for (;;) {
        nanosleep(&(struct timespec){.tv_nsec = LOOK * 1000 * 1000}, NULL);
        waited = there("ask", path) ? waited + 1 : 0;
        if (waited > PATIENCE) { waited = 0; late = true; face_soon(); }
        struct timespec now = changed();
        if (now.tv_sec == seen.tv_sec && now.tv_nsec == seen.tv_nsec) continue;
        seen = now;
        face_soon();
    }
    return NULL;
}

void dev_start(void) {
    if (!getenv("FLODD_DEV")) return;
    seen = changed();
    pthread_t thread;
    if (!pthread_create(&thread, NULL, watch, NULL)) pthread_detach(thread);
}

void dev_title(const char *text) {
    snprintf(title, sizeof title, "%s", text);
    dev_look();
}

void dev_look(void) {
    char path[1024], trouble[256] = "";
    const char *folder = getenv("FLODD_DEV");
    snprintf(path, sizeof path, "%s/trouble", folder ? folder : "");
    FILE *file = folder ? fopen(path, "r") : NULL;
    if (file) {
        if (!fgets(trouble, sizeof trouble, file)) trouble[0] = 0;
        trouble[strcspn(trouble, "\n")] = 0;
        fclose(file);
    }
    face_title(*trouble ? trouble : title);
    face_ask();
    if (atomic_exchange(&late, false)) face_frame();
    if (there("shoot", path)) {
        remove(path);
        char part[1024];
        snprintf(part, sizeof part, "%s/shot-part", folder);
        snprintf(path, sizeof path, "%s/shot.png", folder);
        if (face_shot(part)) rename(part, path);
    }
}
