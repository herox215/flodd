// A small heap for released apps, in place of the one in Blood's runtime. That one serves many threads and has guards, a profiler
// and a scrubber behind environment variables: 40 KB of machine code. An app runs on one thread and has no environment.
//
// Each function stands for the one of the same name in std.rt, with the same meaning; packages/command/small/link.blood puts it there. A block's size follows
// from its bytes alone, so a free finds the list that the block came from. Results of several numbers go through `out`.
#include <stdatomic.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef uint64_t u64;

enum { LISTS = 10, GUARD = 8 }; // blocks of 16 to 8192 bytes; the zeroed word behind the items of each buffer
#define CAP_LIMIT (1ull << 48)
#define BORROWED 0xB000000000000000ull // the room of a text that lies in another one

#define AS __attribute__((visibility("hidden")))
#define BAD() __builtin_trap()

static void *lists[LISTS];

// Scanning a code runs beside the app, on a thread that ends. Only the first thread here, the one of the app, uses the lists. All
// blocks come from malloc, so each thread may free those of another.
#ifdef THREADS
static _Thread_local char role;
static atomic_flag has_app = ATOMIC_FLAG_INIT;
static int listed(unsigned k) {
    if (!role) role = atomic_flag_test_and_set(&has_app) ? 2 : 1;
    return k < LISTS && role == 1;
}
#else
static int listed(unsigned k) { return k < LISTS; }
#endif

static unsigned list_of(u64 bytes) { return bytes <= 16 ? 0 : 60 - (unsigned)__builtin_clzll(bytes - 1); }

static __attribute__((noinline)) u64 take(u64 bytes) {
    unsigned k = list_of(bytes);
    void **head = listed(k) ? lists[k] : 0;
    if (head) { lists[k] = *head; return (u64)head; }
    if (k < LISTS) bytes = 16ull << k;
    void *block = malloc(bytes);
    if (!block) BAD();
    return (u64)block;
}

static __attribute__((noinline)) void give(u64 block, u64 bytes) {
    if (!block) return;
    if (block & 7) BAD();
    unsigned k = list_of(bytes);
    if (!listed(k)) { free((void *)block); return; }
    if ((void *)block == lists[k]) BAD(); // freed twice
    *(void **)block = lists[k];
    lists[k] = (void *)block;
}

static u64 bytes_of(u64 cap, u64 size) {
    u64 bytes;
    if (cap >= CAP_LIMIT || __builtin_mul_overflow(cap, size, &bytes) || bytes > INT64_MAX) BAD();
    return bytes;
}

// How many items fit into the block that `cap` of them get anyway.
static u64 fill(u64 cap, u64 size) {
    unsigned k = list_of(bytes_of(cap, size) + GUARD);
    return size && k < LISTS ? ((16ull << k) - GUARD) / size : cap;
}

static u64 items(u64 cap, u64 size) {
    u64 bytes = bytes_of(cap, size), block = take(bytes + GUARD);
    memset((char *)block + bytes, 0, GUARD);
    return block;
}

// A block for `new_cap` items with the first `keep` bytes of `old`, which it frees. `cap` 0 is a constant, which stays.
static __attribute__((noinline)) u64 resize(u64 old, u64 cap, u64 keep, u64 new_cap, u64 size) {
    u64 room = bytes_of(new_cap, size), had = cap * size;
    if (cap && list_of(room + GUARD) >= LISTS && list_of(had + GUARD) >= LISTS) {
        char *block = realloc((void *)old, room + GUARD);
        if (!block) BAD();
        memset(block + room, 0, GUARD);
        return (u64)block;
    }
    u64 block = items(new_cap, size);
    if (keep > room) keep = room;
    if (cap && keep > had) keep = had;
    if (old) {
        memcpy((void *)block, (void *)old, keep);
        if (cap) give(old, had + GUARD);
    }
    return block;
}

AS void buf_free_bytes(u64 block, u64 bytes) { give(block, bytes); }
AS void str_free_val(u64 block, u64 cap) { if ((int64_t)cap > 0) give(block, cap + GUARD); }
AS void str_free_slow(u64 block, u64 cap) { str_free_val(block, cap); }

#define BOX_16 0x7FFF424F58313600ull
#define BOX 0x7FFF424F58000000ull
AS void box_free_16(u64 block) { give(block, 16); }
AS void box_free_bytes(u64 block, u64 bytes) { give(block, bytes); }
AS void buf_free_sized(u64 block, u64 cap, u64 size) {
    give(block, cap == BOX_16 ? 16 : cap == BOX ? size : cap >= CAP_LIMIT ? (BAD(), 0) : cap * size + GUARD);
}
AS u64 box_alloc_16(u64 site) { (void)site; return take(16); }
AS u64 box_alloc_16_slow(u64 site) { (void)site; return take(16); }
AS u64 box_alloc(u64 bytes, u64 align, u64 site) { (void)align; (void)site; return take(bytes); }

AS u64 buf_alloc_checked_aligned(u64 want, u64 size, u64 align, u64 site) { (void)align; (void)site; return items(want ? want : 1, size); }
AS u64 buf_alloc_checked(u64 want, u64 size, u64 site) { (void)site; return items(want ? want : 1, size); }
AS u64 buf_alloc_exact_buf(u64 want, u64 size, u64 site) { (void)site; return items(want ? want : 1, size); }
AS u64 buf_alloc_exact_buf_aligned(u64 want, u64 size, u64 align, u64 site) { (void)align; (void)site; return items(want ? want : 1, size); }
AS u64 buf_alloc_zeroed_buf(u64 want, u64 size, u64 site) {
    (void)site;
    u64 bytes = bytes_of(want ? want : 1, size) + GUARD;
    if (list_of(bytes) < LISTS) return (u64)memset((void *)take(bytes), 0, bytes);
    void *block = calloc(bytes, 1);
    if (!block) BAD();
    return (u64)block;
}
AS u64 buf_alloc_zeroed_buf_aligned(u64 want, u64 size, u64 align, u64 site) { (void)align; return buf_alloc_zeroed_buf(want, size, site); }

AS u64 str_block_for(u64 n, u64 site) { (void)n; (void)site; return 0; }
AS void str_alloc(u64 *out, u64 n, u64 site) {
    (void)site;
    out[1] = n > 4096 ? n + n / 2 : fill(n, 1);
    out[0] = items(out[1], 1);
}
// A text of its own with the same bytes. One of less than 24 bytes lies in its three numbers, with its length in the last byte, and a constant stays as it is.
// Blood made for speed builds `str_block_for` into this one, so it cannot be left to ask that.
AS void str_clone_val(u64 *out, u64 data, u64 len, u64 cap) {
    out[0] = data, out[1] = len, out[2] = cap;
    if ((int64_t)cap <= 0 && cap != BORROWED) return;
    if (len < 24) {
        out[0] = out[1] = out[2] = 0;
        if (!len) return;
        memcpy(out, (void *)data, len);
        out[2] |= (0x80 | len) << 56;
        return;
    }
    str_alloc(out, len, 0);
    memcpy((void *)out[0], (void *)data, len);
    out[2] = out[1], out[1] = len;
}
// A longer block for a text of more than 8 KB, with its first `len` bytes.
AS void str_realloc_uncached(u64 *out, u64 old, u64 len, u64 cap, u64 total, u64 site) {
    (void)site;
    out[1] = total + total / 2;
    out[0] = resize(old, cap, len, out[1], 1);
}

static void grow(u64 *out, u64 old, u64 len, u64 cap, u64 size) {
    if (len >= CAP_LIMIT - 1) BAD();
    u64 want = len < 4 ? 4 : 1ull << (64 - __builtin_clzll(len));
    out[1] = fill(want, size);
    out[0] = resize(old, cap, len * size, out[1], size);
}
AS void buf_grow_val(u64 *out, u64 old, u64 len, u64 cap, u64 size, u64 site) { (void)site; grow(out, old, len, cap, size); }
AS void buf_grow_val_aligned(u64 *out, u64 old, u64 len, u64 cap, u64 size, u64 align, u64 site) { (void)align; (void)site; grow(out, old, len, cap, size); }

// With `flag` it is bytes: `used_or_size` of them are kept, and the new length is `target`. Else it is items of that size.
AS void buf_regrow_u8_val(u64 *out, u64 old, u64 len, u64 cap, u64 used_or_size, u64 target, u64 flag, u64 site) {
    (void)site;
    u64 size = flag ? 1 : used_or_size, used = flag ? used_or_size : len * size, wanted = flag ? target : len;
    out[2] = fill(target ? target : !size && wanted > 1 ? wanted : 1, size);
    out[1] = wanted < out[2] ? wanted : out[2];
    out[0] = resize(old, cap, used, out[2], size);
}
AS void buf_regrow_u8_val_aligned(u64 *out, u64 old, u64 len, u64 cap, u64 used_or_size, u64 target, u64 flag, u64 align, u64 site) {
    (void)align;
    buf_regrow_u8_val(out, old, len, cap, used_or_size, target, flag, site);
}

AS void buf_copy_val_aligned(u64 *out, u64 old, u64 room, u64 len, u64 size, u64 align, u64 site) {
    (void)align; (void)site;
    out[2] = fill(room ? room : 1, size);
    out[1] = !old && size ? 0 : len < out[2] ? len : out[2];
    out[0] = items(out[2], size);
    if (old) memcpy((void *)out[0], (void *)old, out[1] * size);
}

AS u64 rt_alloc(u64 bytes) { return (u64)malloc(bytes); }
AS void rt_free(u64 block) { free((void *)block); }
