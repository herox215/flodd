// Uses an app from two libraries in the same random way: compare LIBRARY LIBRARY FONTS. Everything they answer has to be equal.
// compare.mjs does the same for the web.
#include <dlfcn.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { STEPS = 1500, ROOM = 200000, SIDE = 1700, APPS = 2 };
static const char *WORDS[] = {"a", "Milk", "ß€", "\n", "hello world ", "שלום", "😀", NULL};
static char long_word[301];

typedef struct {
  uint64_t (*open)(float, float, float, const uint8_t *, size_t);
  void (*close)(uint64_t);
  uint64_t (*size)(uint64_t);
  uint32_t (*event)(uint64_t, uint32_t, uint32_t, float, float, float, double);
  void (*text)(uint64_t, const uint8_t *, size_t);
  uint32_t (*frame)(uint64_t, double, uint32_t *, size_t, uint32_t *, size_t);
  uint64_t (*work)(uint64_t, uint8_t *, size_t);
  uint32_t (*semantics)(uint64_t, uint32_t *, size_t, uint8_t *, size_t, uint32_t *, size_t);
  uint64_t app;
  uint32_t *pixels, damage[64], *words, info[64];
  uint8_t *bytes;
} App;
static App apps[APPS];
static char **files;
static int step;
static double now = 1000;

static void *need(void *what, const char *name) {
  if (!what) { fprintf(stderr, "%s is missing: %s\n", name, dlerror()); exit(1); }
  return what;
}

// Always the same numbers, so that a difference can be found again.
static uint64_t seed = 1;
static double number(void) { return (double)(seed = seed * 48271 % 2147483647) / 2147483647; }
static double between(double a, double b) { return a + number() * (b - a); }
#define PICK(...) ((double[]){__VA_ARGS__})[(int)(number() * (sizeof((double[]){__VA_ARGS__}) / sizeof(double)))]

static void same(int equal, const char *what) {
  if (!equal) { fprintf(stderr, "%s and %s differ in step %d: %s\n", files[0], files[1], step, what); exit(1); }
}
#define SAME(field, size) same(!memcmp(apps[0].field, apps[1].field, size), #field)

static void event(uint32_t kind, uint32_t id, double a, double b, double c) {
  uint32_t said[APPS];
  for (int i = 0; i < APPS; i++) said[i] = apps[i].event(apps[i].app, kind, id, (float)a, (float)b, (float)c, now);
  same(said[0] == said[1], "the answer to an event");
}

static void show(void) {
  uint32_t said[APPS];
  uint64_t size[APPS], count = 0;
  for (int i = 0; i < APPS; i++) {
    size[i] = apps[i].size(apps[i].app);
    count = (size[i] >> 32) * (size[i] & 0xffffffff);
    said[i] = apps[i].frame(apps[i].app, now, apps[i].pixels, count, apps[i].damage, 64);
  }
  same(said[0] == said[1] && size[0] == size[1], "the answer to a frame");
  SAME(pixels, count * 4);
  SAME(damage, sizeof apps[0].damage);
}

static void read_screen(void) {
  uint32_t said[APPS];
  for (int i = 0; i < APPS; i++) said[i] = apps[i].semantics(apps[i].app, apps[i].words, ROOM, apps[i].bytes, ROOM, apps[i].info, 64);
  same(said[0] == said[1], "how much there is for screen readers");
  SAME(words, ROOM * 4);
  SAME(bytes, ROOM);
  SAME(info, sizeof apps[0].info);
}

static void orders(void) {
  uint64_t said[APPS];
  for (int i = 0; i < APPS; i++) said[i] = apps[i].work(apps[i].app, apps[i].bytes, ROOM);
  same(said[0] == said[1], "how many orders there are");
  SAME(bytes, ROOM);
}

static void press(double x, double y) {
  event(1, 1, x, y, 0);
  for (int moves = (int)PICK(0, 0, 0, 3, 6); moves; moves--) {
    x += between(-60, 60); y += between(-90, 90); now += 8;
    event(2, 1, x, y, 0);
    show();
  }
  now += PICK(20, 60, 700);
  event((uint32_t)PICK(3, 3, 3, 4), 1, x, y, 0);
}

int main(int count, char **words) {
  if (count != 4) { fprintf(stderr, "compare LIBRARY LIBRARY FONTS\n"); return 2; }
  files = words + 1;
  FILE *file = need(fopen(words[3], "rb"), words[3]);
  static uint8_t fonts[1 << 20];
  size_t length = fread(fonts, 1, sizeof fonts, file);
  fclose(file);
  memset(long_word, 'x', 300);
  for (int i = 0; i < APPS; i++) {
    App *a = &apps[i];
    void *core = need(dlopen(files[i], RTLD_NOW | RTLD_LOCAL), files[i]);
#define CALL(name) *(void **)&a->name = need(dlsym(core, "fl_" #name), #name)
    CALL(open); CALL(close); CALL(size); CALL(event); CALL(text); CALL(frame); CALL(work); CALL(semantics);
    a->pixels = need(calloc(SIDE * SIDE, 4), "memory");
    a->words = need(calloc(ROOM, 4), "memory");
    a->bytes = need(calloc(ROOM, 1), "memory");
    a->app = a->open(390, 844, 2, fonts, length);
  }
  for (; step < STEPS; step++) {
    now += PICK(1, 8, 16, 16, 16, 40, 300);
    double what = number(), x = number() * 390, y = number() * 844;
    if (what < 0.35) press(x, y);
    else if (what < 0.45) event(5, (uint32_t)PICK(0, 4, 8), x, y, between(-300, 300));
    else if (what < 0.6) { uint32_t key = (uint32_t)(number() * 21); event(6, key, PICK(0, 1), 0, 0); }
    else if (what < 0.75) {
      const char *word = WORDS[(int)(number() * 8)];
      if (!word) word = long_word;
      for (int i = 0; i < APPS; i++) apps[i].text(apps[i].app, (const uint8_t *)word, strlen(word));
    } else if (what < 0.78) { double w = PICK(390, 600, 320, 844), h = PICK(844, 500, 390); event(7, 0, w, h, PICK(1, 1.5, 2)); }
    else if (what < 0.8) event(11, 0, PICK(1, 1.3, 2), 0, 0);
    else if (what < 0.87) event(12, 0, x, y, 0);
    else if (what < 0.95) read_screen();
    else orders();
    for (int frames = (int)PICK(1, 1, 3); frames; frames--) { show(); now += 16; }
  }
  // Two apps at once, of which one closes: it answers nothing any more, not even to a second close, and the other one goes on.
  uint64_t closed[APPS];
  for (int i = 0; i < APPS; i++) {
    App *a = &apps[i];
    closed[i] = a->app;
    a->app = a->open(390, 844, 2, fonts, length);
    a->close(closed[i]);
    a->close(closed[i]);
    same(!a->size(closed[i]) && !a->event(closed[i], 1, 1, 100, 100, 0, now) && a->app != closed[i], "a closed app");
  }
  for (int i = 0; i < 3; i++) { now += 16; show(); press(200, 400); read_screen(); orders(); }
  for (int i = 0; i < APPS; i++) apps[i].close(apps[i].app);
  printf("ok: %s and %s are the same in %d steps\n", files[0], files[1], STEPS);
}
