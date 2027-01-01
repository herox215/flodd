// The functions a Flodd app exports, as examples/tasks/embed.blood of the core defines them.
#pragma once
#include "numbers.h"
#include <stddef.h>
#include <stdint.h>

enum { FL_FIELD = 10, FL_EDIT = 7 }; // how many numbers `at` holds

// `fonts` is a file that `flodd tool font` packs.
uint64_t fl_open(float w, float h, float scale, const uint8_t *fonts, size_t fonts_len);
// The same with a file that `flodd tool plain` writes. A program should call only one of the two.
uint64_t fl_open_plain(float w, float h, float scale, const uint8_t *fonts, size_t fonts_len);
void fl_close(uint64_t app);
uint32_t fl_event(uint64_t app, uint32_t kind, uint32_t id, float a, float b, float c, double time_ms);
uint32_t fl_picture(uint64_t app, const uint8_t *name, size_t name_len, const uint8_t *bytes, size_t len);
void fl_text(uint64_t app, const uint8_t *utf8, size_t len);
uint32_t fl_edit(uint64_t app, const uint8_t *utf8, size_t len, const int32_t *at, size_t at_len);
// These answer the length of the text and copy it when `cap` has room for it.
uint64_t fl_field(uint64_t app, uint8_t *utf8, size_t cap, int32_t *at, size_t at_len);
uint64_t fl_copied(uint64_t app, uint8_t *utf8, size_t cap);
uint64_t fl_size(uint64_t app); // width << 32 | height, in physical pixels
uint32_t fl_frame(uint64_t app, double now_ms, uint32_t *pixels, size_t pixels_len, int32_t *damage, size_t damage_len);

// Orders and their results, see packages/flodd/host/embed_work.blood and embed_pictures.blood.
uint64_t fl_work(uint64_t app, uint8_t *out, size_t len);
uint32_t fl_answer(uint64_t app, uint32_t id, uint32_t code, const uint8_t *head, size_t head_len, const uint8_t *body, size_t body_len);
uint64_t fl_file(uint64_t app, uint32_t id, uint8_t *out, size_t len);
uint32_t fl_pixels(uint64_t app, uint32_t id, const uint32_t *px, size_t count);
// Draws an SVG into `count` pixels, `w` in a row, on any thread. 0: it is damaged.
uint32_t fl_svg(const uint8_t *file, size_t len, uint32_t w, uint32_t *px, size_t count);
// For screen readers and the keyboard, see packages/flodd/host/reader.blood.
uint32_t fl_semantics(uint64_t app, uint32_t *words, size_t count, uint8_t *text, size_t bytes, uint32_t *info, size_t info_len);
uint32_t fl_action(uint64_t app, uint64_t id, uint32_t kind, float value);

int32_t blood_last_trap_code(void); // 0 when the last call on this thread succeeded
const char *blood_last_trap_msg(void);
