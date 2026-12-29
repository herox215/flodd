// The few functions of the C library that SQLite needs, for a WebAssembly module without one.
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

// Memory in blocks of 16, 32, 64 .. bytes. A free block waits in the list of its size.
extern unsigned char __heap_base;
static uintptr_t next, end;
static struct block { struct block *next; } *spare[28];
enum { BEFORE = 16 }; // holds the number of the list and keeps the alignment

void *malloc(size_t n) {
    unsigned size = n + BEFORE <= 16 ? 0 : 28 - (unsigned)__builtin_clz(n + BEFORE - 1);
    if (n > 1u << 30) return NULL;
    struct block *b = spare[size];
    if (b) {
        spare[size] = b->next;
        return b;
    }
    size_t whole = (size_t)16 << size;
    if (!next) {
        next = ((uintptr_t)&__heap_base + 15) & ~(uintptr_t)15;
        end = __builtin_wasm_memory_size(0) << 16;
    }
    if (end - next < whole) {
        size_t pages = (whole - (end - next) + 65535) >> 16;
        if (__builtin_wasm_memory_grow(0, pages) == (size_t)-1) return NULL;
        end += pages << 16;
    }
    unsigned *at = (unsigned *)next;
    next += whole;
    *at = size;
    return (char *)at + BEFORE;
}

static unsigned list_of(void *p) { return *(unsigned *)((char *)p - BEFORE); }

void free(void *p) {
    if (!p) return;
    struct block *b = p;
    unsigned size = list_of(p);
    b->next = spare[size];
    spare[size] = b;
}

void *calloc(size_t count, size_t n) {
    void *p = malloc(count * n);
    return p ? memset(p, 0, count * n) : NULL;
}

void *realloc(void *p, size_t n) {
    if (!p) return malloc(n);
    size_t had = ((size_t)16 << list_of(p)) - BEFORE;
    if (n <= had) return p;
    void *to = malloc(n);
    if (!to) return NULL;
    memcpy(to, p, had);
    free(p);
    return to;
}

// The compiler makes a single instruction of each of these three builtins, see -mbulk-memory in build.sh.
void *memcpy(void *to, const void *from, size_t n) { return __builtin_memcpy(to, from, n); }
void *memmove(void *to, const void *from, size_t n) { return __builtin_memmove(to, from, n); }
void *memset(void *to, int byte, size_t n) { return __builtin_memset(to, byte, n); }

int memcmp(const void *a, const void *b, size_t n) {
    const unsigned char *x = a, *y = b;
    for (; n; n--, x++, y++) if (*x != *y) return *x - *y;
    return 0;
}

const void *memchr(const void *in, int byte, size_t n) {
    const unsigned char *at = in;
    for (; n; n--, at++) if (*at == (unsigned char)byte) return at;
    return NULL;
}

size_t strlen(const char *s) {
    const char *end = s;
    while (*end) end++;
    return (size_t)(end - s);
}

int strncmp(const char *a, const char *b, size_t n) {
    for (; n; n--, a++, b++) if (*a != *b || !*a) return (unsigned char)*a - (unsigned char)*b;
    return 0;
}

int strcmp(const char *a, const char *b) { return strncmp(a, b, (size_t)-1); }

char *strchr(const char *s, int c) {
    for (;; s++) {
        if (*s == (char)c) return (char *)s;
        if (!*s) return NULL;
    }
}

char *strrchr(const char *s, int c) {
    const char *last = NULL;
    for (; (s = strchr(s, c)); s++) {
        last = s;
        if (!*s) break;
    }
    return (char *)last;
}

size_t strspn(const char *s, const char *set) {
    size_t n = 0;
    while (s[n] && strchr(set, s[n])) n++;
    return n;
}

size_t strcspn(const char *s, const char *set) {
    size_t n = 0;
    while (s[n] && !strchr(set, s[n])) n++;
    return n;
}
