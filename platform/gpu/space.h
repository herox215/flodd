// Draws spaces into textures of their own, which then lie on the page like pictures: solids with a depth buffer and four samples a pixel.
// Part of gl.c when the app is built with SPACE. packages/flodd/extras/space/space_gpu.blood describes the numbers from the core.
#pragma once

#include <EGL/egl.h>
#include <GLES2/gl2ext.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

// How many words come before the runs of a space and the solids of a swarm.
enum { SPACE_HEAD = 16 };
// The programs for solids, for those that move on their own, for those of them that do all of it at once, for those with bones, for crowds, and for solids that the
// chip turns, see `Shape.loose` in packages/flodd/extras/space/space.blood. The same six draw the picture of the light.
enum { SOLIDS, SWARMS, FULL, HELD, CROWDED, TURNED, CASTS };
// And all of them for corners that lie where they are, for blocks with three sides, for caps, for shapes that the app built and for those with flat sides, see `Mesh.seen`.
enum { SEEN = 5, BUILT_SHAPE = 3, FLAT_SIDES = 4 };
enum { DEPTHS_UNIT = 3, BONES_UNIT, SEEN_UNIT, PICTURE_UNIT }; // the page has the first two, and behind.h the third, which must not get the sampler of the pictures

// What a picture of the solids is for: the space itself, what its mirror shows, and only what glows.
enum { WHOLE, MIRRORED, GLOW, PASSES };

typedef struct {
    GLuint layout, corners, faces, more; // of a mesh
    GLsizei count;
    GLenum wide; // the kind of its indices
    uint32_t extras; // what else it has, and its colour without a picture
    uint32_t on; // what its corners get from a solid, a bit for each, and where in the buffer `source` that lies
    GLuint source;
    uintptr_t from;
    GLuint target, texture; // of a space
    uint32_t w, h;
    struct FloddGrains *grains; // or NULL, see grains.h
} FloddSolid;

// A program that draws solids, where its numbers are, and which numbers it has.
typedef struct { GLuint id; bool ready; GLint lens, sun, air, frame, time, cover, to, shade, more, eye, pass, page, edge; uint32_t told, ink, rim; } FloddProgram;

// Two buffers, which serve all spaces.
typedef struct {
    uint32_t w, h;
    GLuint frame, buffers[2];
} FloddRoom;

struct FloddSpaces {
    FloddSolid *all; // by the number the core gives them
    uint32_t room;
    FloddRoom rooms[PASSES];
    FloddSolid seen[PASSES]; // what the mirror shows and what glows, and at 0 the latter on its way
    size_t wide[3]; // bytes in `bodies`
    uint32_t turn;
    GLuint bodies[3]; // the chip still reads the solids of the last pictures while the next ones are written
    // Each is built when the first solid needs it, and gets the numbers of a space once for each pass.
    FloddProgram programs[2 * CASTS * SEEN];
    uint32_t told;
    struct { float lens[3], sun[3], air[2], shade[16], more[120], eye[3], page[12]; uint32_t high; int pass; } now; // `high` is the height of the picture
    // The space of the last picture that has no texture of full size yet: its number, its words, where its solids are and its box, if it goes right into
    // the window, see `goes_direct`. Without a box it was drawn coarser than it is, see share.h.
    struct { uint32_t place, *words, box; uintptr_t bodies; float page[12]; } held;
    float share; // how much of its size a space is drawn in while it moves
    GLuint *const *pictures; // where the page has its own, for the surfaces; that list moves when it grows
#ifdef SURFACES
    GLuint repeat, lies; // how a surface reads its picture, and the one that lies on the runs already
#endif
#ifdef SHADE
    GLuint depths, light; // the picture of the light, and what draws into it
    uint32_t side;
#endif
#if defined(FIGURES) || defined(LAMPS)
    GLuint bones;
#endif
#ifdef BLOOM
    GLuint blur, empty; // the program, and a layout without anything
    GLint step, much;
#endif
#ifdef SPRAYS
    GLuint spray, bare; // the program, and a layout without anything
    GLint spray_at[5];
    const float *sprays; // those of the space that is drawn, 40 numbers for each
    uint32_t spray_count;
#endif
    // Phones keep the samples in the memory of the chip and write only the finished pixels. That saves 8 bytes of memory for each sample of
    // each frame. NULL where the driver cannot.
    PFNGLFRAMEBUFFERTEXTURE2DMULTISAMPLEEXTPROC attach;
    PFNGLRENDERBUFFERSTORAGEMULTISAMPLEEXTPROC store;
};

static void mesh_field(GLuint at, GLint size, GLenum type, GLboolean normal, GLsizei step, uintptr_t offset) {
    glEnableVertexAttribArray(at);
    glVertexAttribPointer(at, size, type, normal, step, (const void *)offset);
}

// What a corner of a mesh gets from its solid. That it does so stays with the mesh, and only where the numbers lie is another place for each run.
static void once(FloddSolid *m, GLuint at) {
    if (m->on >> at & 1) return;
    m->on |= 1u << at;
    glEnableVertexAttribArray(at);
    glVertexAttribDivisor(at, 1);
}

static void solid_field(FloddSolid *m, GLuint at, GLint size, GLenum type, GLboolean normal, GLsizei step, uintptr_t offset) {
    once(m, at);
    glVertexAttribPointer(at, size, type, normal, step, (const void *)offset);
}

static void solid_words(FloddSolid *m, GLuint at, GLint size, GLsizei step, uintptr_t offset) {
    once(m, at);
    glVertexAttribIPointer(at, size, GL_UNSIGNED_INT, step, (const void *)offset);
}

// A shader starts with its version, and the constants come after it.
static GLuint compile_solid(GLenum kind, const char *source, const char *constants, const char *more) {
    static const char version[] = "#version 300 es\n";
    const GLuint shader = glCreateShader(kind);
    glShaderSource(shader, 4, (const char *const[]){version, constants, more, source + sizeof version - 1}, NULL);
    glCompileShader(shader);
    return shader;
}

// `which` is SOLIDS to TURNED, or that and CASTS.
enum { SOLID_CONSTANTS = 220 };
static void write_constants(char to[SOLID_CONSTANTS], int which, int seen) {
    const int part = which % CASTS;
    snprintf(to, SOLID_CONSTANTS, "const bool CAST = %s, HELD = %s, FULL = %s, TURNED = %s, PAGED = true;\nconst int SEEN = %d;\n#define ACROSS %s\n#define INKED %s\n", which >= CASTS ? "true" : "false", part == HELD ? "true" : "false", part == FULL ? "true" : "false", part == TURNED ? "true" : "false", seen, seen == 1 || seen == FLAT_SIDES ? "flat" : "", seen == BUILT_SHAPE ? "" : "flat");
}

static void start_program(struct FloddSpaces *s, int which) {
    const int part = which % CASTS;
    char constants[SOLID_CONSTANTS];
    write_constants(constants, which % (2 * CASTS), which / (2 * CASTS));
    const char *source = part == SWARMS || part == FULL ? SWARM_VERT : SPACE_VERT;
#ifdef CROWDS
    if (part == CROWDED) source = CROWD_VERT;
#endif
    const GLuint vert = compile_solid(GL_VERTEX_SHADER, source, constants, SOLID_VERT), frag = compile_solid(GL_FRAGMENT_SHADER, SPACE_FRAG, constants, "");
    s->programs[which].id = start_link(vert, frag);
}

static bool open_program(FloddProgram *p) {
    if (!is_linked(p->id)) return false;
    glUseProgram(p->id);
    glUniform1i(glGetUniformLocation(p->id, "u_picture"), PICTURE_UNIT);
    glUniform1i(glGetUniformLocation(p->id, "u_depths"), DEPTHS_UNIT);
    glUniform1i(glGetUniformLocation(p->id, "u_bones"), BONES_UNIT);
    glUniform1i(glGetUniformLocation(p->id, "u_mirror"), SEEN_UNIT);
    GLint at[13];
    static const char *const names[] = {"u_lens", "u_sun", "u_air", "u_frame", "u_time", "u_cover", "u_to", "u_shade", "u_more", "u_eye", "u_pass", "u_page", "u_edge"};
    for (int i = 0; i < 13; i++) at[i] = glGetUniformLocation(p->id, names[i]);
    p->ready = true;
    memcpy(&p->lens, at, sizeof at);
    return true;
}

// Has one more program made that the space may need soon, so that the first ball that is thrown does not wait for its own.
static void start_ahead(struct FloddSpaces *s, bool shadows) {
    static const uint8_t parts[] = {TURNED, SOLIDS};
    for (int i = 0; i < (shadows ? 8 : 4); i++) {
        const int which = parts[i & 1] + i / 4 * CASTS + ((i >> 1 & 1) + 1) * 2 * CASTS;
        if (!s->programs[which].id) { start_program(s, which); return; }
    }
}

// Tells a program the numbers of the space that is drawn, unless it knows them.
static bool use_program(const struct FloddSpaces *s, FloddProgram *p) {
    if (!p->ready && !open_program(p)) return false;
    glUseProgram(p->id);
    if (p->told == s->told) return true;
    p->told = s->told;
    glUniform3fv(p->lens, 1, s->now.lens);
    glUniform3fv(p->sun, 1, s->now.sun);
    glUniform2fv(p->air, 1, s->now.air);
    glUniformMatrix4x3fv(p->to, 1, GL_FALSE, s->now.shade);
    glUniform4fv(p->shade, 1, s->now.shade + 12);
    glUniform4fv(p->page, 3, s->now.page);
#ifdef LIT
    glUniform4fv(p->more, 30, s->now.more);
    glUniform3fv(p->eye, 1, s->now.eye);
    glUniform1i(p->pass, s->now.pass);
#endif
    return true;
}

static struct FloddSpaces *spaces_open(void) {
    struct FloddSpaces *s = calloc(1, sizeof *s);
    if (!s) return NULL;
#ifdef SHADE
    glGenFramebuffers(1, &s->light);
#endif
#ifdef BLOOM
    s->blur = link_shaders(compile(GL_VERTEX_SHADER, BLUR_VERT), compile(GL_FRAGMENT_SHADER, BLUR_FRAG));
    glGenVertexArrays(1, &s->empty);
    glUseProgram(s->blur);
    glUniform1i(glGetUniformLocation(s->blur, "u_from"), SEEN_UNIT);
    s->step = glGetUniformLocation(s->blur, "u_step");
    s->much = glGetUniformLocation(s->blur, "u_much");
#endif
#ifdef SPRAYS
    s->spray = link_shaders(compile(GL_VERTEX_SHADER, SPRAY_VERT), compile(GL_FRAGMENT_SHADER, SPRAY_FRAG));
    glGenVertexArrays(1, &s->bare);
    static const char *const names[] = {"u_spray", "u_more", "u_lens", "u_mist", "u_pass"};
    for (int i = 0; i < 5; i++) s->spray_at[i] = glGetUniformLocation(s->spray, names[i]);
#endif
#ifdef SURFACES
    glGenSamplers(1, &s->repeat);
    glSamplerParameteri(s->repeat, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
    glSamplerParameteri(s->repeat, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
#endif
#if defined(FIGURES) || defined(LAMPS)
    glGenTextures(1, &s->bones);
#endif
    glGenBuffers(3, s->bodies);
    s->share = 1;
    const char *can = (const char *)glGetString(GL_EXTENSIONS);
    if (can && strstr(can, "GL_EXT_multisampled_render_to_texture")) {
        s->attach = (PFNGLFRAMEBUFFERTEXTURE2DMULTISAMPLEEXTPROC)eglGetProcAddress("glFramebufferTexture2DMultisampleEXT");
        s->store = (PFNGLRENDERBUFFERSTORAGEMULTISAMPLEEXTPROC)eglGetProcAddress("glRenderbufferStorageMultisampleEXT");
        if (!s->store) s->attach = NULL;
    }
    return s;
}

#ifdef GRAINS
#include "grains.h"
#endif

static void open_room(FloddRoom *r) {
    if (!r->frame) { glGenFramebuffers(1, &r->frame); glGenRenderbuffers(2, r->buffers); }
    glBindFramebuffer(GL_FRAMEBUFFER, r->frame);
}

static void size_buffers(FloddRoom *r, uint32_t w, uint32_t h) {
    open_room(r);
    if (r->w == w && r->h == h) return;
    r->w = w;
    r->h = h;
    static const GLenum formats[] = {GL_RGBA8, GL_DEPTH_COMPONENT24}, parts[] = {GL_COLOR_ATTACHMENT0, GL_DEPTH_ATTACHMENT};
    for (int i = 0; i < 2; i++) {
        glBindRenderbuffer(GL_RENDERBUFFER, r->buffers[i]);
        glRenderbufferStorageMultisample(GL_RENDERBUFFER, 4, formats[i], (GLsizei)w, (GLsizei)h);
        glFramebufferRenderbuffer(GL_FRAMEBUFFER, parts[i], GL_RENDERBUFFER, r->buffers[i]);
    }
}

// Lets the chip draw right into the texture. False: it does not want to, and never again.
static bool draw_into(struct FloddSpaces *s, FloddRoom *r, const FloddSolid *to) {
    if (!s->attach) return false;
    open_room(r);
    s->attach(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, to->texture, 0, 4);
    if (r->w != to->w || r->h != to->h) {
        r->w = to->w;
        r->h = to->h;
        glBindRenderbuffer(GL_RENDERBUFFER, r->buffers[1]);
        s->store(GL_RENDERBUFFER, 4, GL_DEPTH_COMPONENT24, (GLsizei)to->w, (GLsizei)to->h);
        glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_RENDERBUFFER, r->buffers[1]);
        if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) { s->attach = NULL; r->w = 0; }
    }
    return s->attach != NULL;
}

static void drop_solid(struct FloddSpaces *s, FloddSolid *one) {
    FloddRoom *r = &s->rooms[WHOLE];
    if (one->target && s->attach) {
        glBindRenderbuffer(GL_RENDERBUFFER, r->buffers[1]);
        s->store(GL_RENDERBUFFER, 4, GL_DEPTH_COMPONENT24, 1, 1);
        r->w = r->h = 1;
    } else if (one->target) { // they are large
        GLint before = 0; // mostly the window, which the page needs next
        glGetIntegerv(GL_FRAMEBUFFER_BINDING, &before);
        size_buffers(r, 1, 1);
        glBindFramebuffer(GL_FRAMEBUFFER, (GLuint)before);
    }
    glDeleteVertexArrays(1, &one->layout);
    glDeleteBuffers(1, &one->corners);
    glDeleteBuffers(1, &one->faces);
    glDeleteBuffers(1, &one->more);
    glDeleteFramebuffers(1, &one->target);
    glDeleteTextures(1, &one->texture);
#ifdef GRAINS
    drop_grains(one->grains);
#endif
    *one = (FloddSolid){0};
}

// Gives something a texture of this size, and what draws into it.
static void size_texture(struct FloddSpaces *s, FloddSolid *to, uint32_t w, uint32_t h) {
    if (to->w == w && to->h == h) return;
    drop_solid(s, to);
    glGenTextures(1, &to->texture);
    glGenFramebuffers(1, &to->target);
    glBindTexture(GL_TEXTURE_2D, to->texture);
    glTexStorage2D(GL_TEXTURE_2D, 1, GL_RGBA8, (GLsizei)w, (GLsizei)h);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    glBindFramebuffer(GL_FRAMEBUFFER, to->target);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, to->texture, 0);
    to->w = w;
    to->h = h;
}

#ifdef GRAINS
// Grains go on in each picture, and begin with the first one or when they have other rules.
static bool load_grains(struct FloddSpaces *s, FloddSolid *one, uint64_t app, const FloddStep *step) {
    uint32_t *words = flodd_batch_pixels(app, step);
    if (!words) return false;
    const char *text = (const char *)(words + GRAIN_WORDS);
    if (!one->grains || strcmp(one->grains->text, text)) {
        drop_solid(s, one);
        one->grains = open_grains(text);
    }
    const bool ok = one->grains;
    if (ok) go_on_grains(one->grains, words);
    free(words);
    return ok;
}
#endif

// The solids of a swarm stay with the chip. The core writes them right there, as a crowd has megabytes of them for each step.
static bool load_swarm(FloddSolid *one, uint64_t app, const FloddStep *step) {
    const GLsizeiptr size = (GLsizeiptr)step->a * 4;
    glGenBuffers(1, &one->corners);
    glBindBuffer(GL_ARRAY_BUFFER, one->corners);
    glBufferData(GL_ARRAY_BUFFER, size, NULL, GL_STATIC_DRAW);
    void *to = glMapBufferRange(GL_ARRAY_BUFFER, 0, size, GL_MAP_WRITE_BIT | GL_MAP_INVALIDATE_BUFFER_BIT);
    const bool ok = flodd_batch_words(app, step, to, step->a);
    return to && glUnmapBuffer(GL_ARRAY_BUFFER) && ok;
}

static void load_mesh(FloddSolid *m, const uint32_t *words) {
    glGenVertexArrays(1, &m->layout);
    glGenBuffers(1, &m->corners);
    glGenBuffers(1, &m->faces);
    m->count = (GLsizei)words[2];
    m->wide = GL_UNSIGNED_INT;
    glBindVertexArray(m->layout);
    glBindBuffer(GL_ARRAY_BUFFER, m->corners);
    m->extras = words[3];
#ifdef BUILT
    // See `Mesh.build` in packages/flodd/extras/space/built.blood.
    if ((words[3] >> 2 & 7) == BUILT_SHAPE) {
        const bool small = words[1] <= 65536;
        if (small) m->wide = GL_UNSIGNED_SHORT;
        glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)words[1] * 16, words + 4, GL_STATIC_DRAW);
        glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, m->faces);
        glBufferData(GL_ELEMENT_ARRAY_BUFFER, (GLsizeiptr)words[2] * (small ? 2 : 4), words + 4 + (size_t)words[1] * 4, GL_STATIC_DRAW);
        mesh_field(0, 3, GL_SHORT, GL_TRUE, 16, 0);
        mesh_field(1, 4, GL_INT_2_10_10_10_REV, GL_TRUE, 16, 8);
        mesh_field(2, 4, GL_UNSIGNED_BYTE, GL_TRUE, 16, 12);
    } else
#endif
    {
        glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)words[1] * 28, words + 4, GL_STATIC_DRAW);
        glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, m->faces);
        glBufferData(GL_ELEMENT_ARRAY_BUFFER, (GLsizeiptr)words[2] * 4, words + 4 + (size_t)words[1] * 7, GL_STATIC_DRAW);
        mesh_field(0, 3, GL_FLOAT, GL_FALSE, 28, 0);
        mesh_field(1, 3, GL_FLOAT, GL_FALSE, 28, 12);
        mesh_field(2, 4, GL_UNSIGNED_BYTE, GL_TRUE, 28, 24);
    }
#if defined(SURFACES) || defined(FIGURES)
    const uint32_t each = (words[3] & 1) + (words[3] >> 1 & 1);
    if (!each) return;
    const size_t corners = (size_t)words[1] * ((words[3] >> 2 & 7) == BUILT_SHAPE ? 4 : 7), faces = m->wide == GL_UNSIGNED_SHORT ? (words[2] + 1) / 2 : words[2];
    glGenBuffers(1, &m->more);
    glBindBuffer(GL_ARRAY_BUFFER, m->more);
    glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)words[1] * 8 * each, words + 4 + corners + faces, GL_STATIC_DRAW);
    if (words[3] & 1) mesh_field(12, 2, GL_FLOAT, GL_FALSE, 8, 0);
    if (words[3] & 2) {
        const uintptr_t from = words[3] & 1 ? (uintptr_t)words[1] * 8 : 0;
        glEnableVertexAttribArray(13);
        glVertexAttribIPointer(13, 4, GL_UNSIGNED_BYTE, 8, (const void *)from);
        mesh_field(14, 4, GL_UNSIGNED_BYTE, GL_TRUE, 8, from + 4);
    }
#endif
}

// Lets the core write a space right into the memory of the chip, as there can be megabytes of solids in each picture. Answers where they begin
// in `bodies`, or 0. `start` is how many words come before them.
static uintptr_t load_bodies(struct FloddSpaces *s, uint64_t app, const FloddStep *step, size_t start) {
    const uintptr_t first = (start * 4 + 63) & ~(uintptr_t)63, from = first - start * 4, size = (uintptr_t)step->a * 4;
    s->turn = (s->turn + 1) % 3;
    glBindBuffer(GL_ARRAY_BUFFER, s->bodies[s->turn]);
    size_t *wide = &s->wide[s->turn];
    if (*wide < from + size) {
        *wide = from + size + size / 4;
        glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)*wide, NULL, GL_STREAM_DRAW);
    }
    void *to = glMapBufferRange(GL_ARRAY_BUFFER, (GLintptr)from, (GLsizeiptr)size, GL_MAP_WRITE_BIT | GL_MAP_INVALIDATE_BUFFER_BIT);
    const bool ok = flodd_batch_words(app, step, to, step->a);
    return to && glUnmapBuffer(GL_ARRAY_BUFFER) && ok ? first : 0;
}

#ifdef SURFACES
// Puts a picture on the solids that come next. One that lies on a surface for the first time gets its halves, which its last level of detail tells.
static void cover_with(struct FloddSpaces *s, uint32_t place, uint32_t color, FloddProgram *program) {
    const uint32_t ink = place ? 1 : color + 2; // 0 as long as the program knows none
    if (program->ink != ink) {
        program->ink = ink;
        glUniform4f(program->cover, (float)(color & 255) / 255, (float)(color >> 8 & 255) / 255, (float)(color >> 16 & 255) / 255, place ? 1 : 0);
    }
    if (!place || s->lies == (*s->pictures)[place - 1]) return;
    s->lies = (*s->pictures)[place - 1];
    glBindTexture(GL_TEXTURE_2D, s->lies);
    GLfloat last = 0;
    glGetTexParameterfv(GL_TEXTURE_2D, GL_TEXTURE_MAX_LOD, &last);
    if (last == 999) return;
    glGenerateMipmap(GL_TEXTURE_2D);
    glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_MAX_LOD, 999);
}
#endif

// Draws all solids, or with `cast` only how far the opaque ones are, from the eye or from the light. The bit `unseen` of a run says that nobody there sees it.
__attribute__((noinline)) static bool draw_runs(struct FloddSpaces *s, const uint32_t *words, uintptr_t bodies, int cast, int unseen) {
    const uint32_t runs = cast ? words[10] : words[3], *run = words + SPACE_HEAD, *swarms = run + (size_t)words[3] * 4;
    glBindBuffer(GL_ARRAY_BUFFER, s->bodies[s->turn]);
    int now = -1;
    uint32_t group = 0;
#ifdef SURFACES
    s->lies = 0;
#endif
    for (uint32_t i = 0; i < runs; i++, run += 4) {
        if (run[2] >> unseen & 1) continue; // see NOT_SEEN in packages/flodd/extras/space/swarm.blood
        FloddSolid *mesh = &s->all[run[0]];
        const uint32_t next = run[3] & 0x7fff, long_ones = run[3] >> 15 & 1;
        const uint32_t *swarm = swarms + (size_t)(next ? next - 1 : 0) * 16;
        const bool crowd = next && swarm[14], loose = next && swarm[13] == 0xffffffff;
        const int which = cast + (loose ? TURNED : crowd ? CROWDED : next ? SWARMS + (int)long_ones : mesh->extras & 2 ? HELD : SOLIDS) + (int)(mesh->extras >> 2 & 7) * 2 * CASTS;
        if (i == words[10]) {
            glEnable(GL_BLEND); // which does what `page` is for
            memset(s->now.page, 0, sizeof s->now.page);
            s->told++;
            now = -1;
        }
#ifdef GRAINS
        if (next && !loose && s->all[swarm[13]].grains) {
            float frame[12];
            memcpy(frame, swarm, sizeof frame);
            if (!cast && !draw_grains(s, s->all[swarm[13]].grains, mesh, frame, long_ones)) return false;
            now = -1;
            continue;
        }
#endif
        glBindVertexArray(mesh->layout);
        FloddProgram *program = &s->programs[which];
        if (which != now) {
            if (!program->id) start_program(s, which);
            if (!use_program(s, program)) return false;
        }
        if (which != now || next != group) {
            glBindBuffer(GL_ARRAY_BUFFER, s->bodies[s->turn]);
            if (next) {
                float at[13];
                memcpy(at, swarm, sizeof at);
                glUniformMatrix4x3fv(program->frame, 1, GL_FALSE, at);
                glUniform1f(program->time, at[12]);
                if (!loose) glBindBuffer(GL_ARRAY_BUFFER, s->all[swarm[13]].corners);
            }
        }
        now = which;
        group = next;
#ifdef LAMPS
        static const float edges[] = {1e9f, 0.25f, 0.354f, 0.5f, 0.7072f, 1, 1.4143f, 2}; // see `Mesh.longest_edge`
        const uint32_t rim = (mesh->extras >> 5 & 7) + 1; // 0 as long as the program knows none
        if (!cast && program->rim != rim) glUniform1f(program->edge, edges[(program->rim = rim) - 1]);
#endif
#ifdef SURFACES
        if (!cast) cover_with(s, run[3] >> 16, mesh->extras >> 8, program);
#endif
#ifdef CROWDS
        if (crowd) {
            const uintptr_t from = SPACE_HEAD * 4 + (uintptr_t)run[1] * 20;
            glBindBuffer(GL_ARRAY_BUFFER, s->all[swarm[13]].corners);
            mesh->source = 0;
            solid_field(mesh, 3, 3, GL_FLOAT, GL_FALSE, 20, from);
            solid_field(mesh, 7, 4, GL_UNSIGNED_BYTE, GL_TRUE, 20, from + 12);
            solid_field(mesh, 8, 2, GL_UNSIGNED_BYTE, GL_TRUE, 20, from + 16);
            for (GLuint k = 0; k < 2; k++) {
                glBindBuffer(GL_ARRAY_BUFFER, s->all[swarm[14 + k] - 1].corners);
                solid_field(mesh, 4 + 2 * k, 3, GL_FLOAT, GL_FALSE, 20, from);
                solid_field(mesh, 5 + 4 * k, 4, GL_SHORT, GL_TRUE, 20, from + 12);
            }
        } else
#endif
        if (next && !loose) {
            const uintptr_t from = (SPACE_HEAD + (uintptr_t)run[1]) * 4;
            const GLsizei size = long_ones ? 92 : 72;
            mesh->source = 0;
            for (GLuint k = 0; k < 4; k++) solid_words(mesh, 3 + k, 4, size, from + k * 16);
            solid_words(mesh, 7, long_ones ? 4 : 2, size, from + 64);
            if (long_ones) solid_words(mesh, 8, 3, size, from + 80);
        } else if (mesh->source != s->bodies[s->turn] || mesh->from != bodies + (uintptr_t)run[1] * 64) { // most lie where the light saw them
            const uintptr_t first = bodies + (uintptr_t)run[1] * 64;
            mesh->source = s->bodies[s->turn];
            mesh->from = first;
            for (GLuint k = 0; k < 3; k++) solid_field(mesh, 3 + k, 4, GL_FLOAT, GL_FALSE, 64, first + k * 16);
            solid_words(mesh, 6, 4, 64, first + 48);
        }
        glDrawElementsInstanced(GL_TRIANGLES, mesh->count, mesh->wide, NULL, (GLsizei)(run[2] & 0x3fffffff));
    }
    return true;
}

#ifdef DEPTHS
// Draws only how far the solids are, so that the chip then lights nothing that another solid hides, see space_depths.blood. The chips of phones look for that on
// their own, as their makers say, so Android is built without it.
static void draw_depths(struct FloddSpaces *s, const uint32_t *words, uintptr_t bodies) {
    if (!(words[2] & 1) || s->now.pass == GLOW) return;
    const float dark = s->now.shade[12];
    s->now.shade[12] = -1; // see solid.vert
    s->told++;
    glColorMask(GL_FALSE, GL_FALSE, GL_FALSE, GL_FALSE);
    glEnable(GL_POLYGON_OFFSET_FILL);
    glPolygonOffset(1, 4); // a little further than they are, or they would hide themselves
    draw_runs(s, words, bodies, CASTS, 31);
    glDisable(GL_POLYGON_OFFSET_FILL);
    glColorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
    s->now.shade[12] = dark;
    s->told++;
}
#endif

#ifdef SHADE
// Draws the picture of the light, `side` pixels wide and high, and leaves it for the solids to look at.
static bool draw_light(struct FloddSpaces *s, const uint32_t *words, uintptr_t bodies, uint32_t side) {
    glActiveTexture(GL_TEXTURE0 + DEPTHS_UNIT);
    glBindFramebuffer(GL_FRAMEBUFFER, s->light);
    if (s->side != side) {
        s->side = side;
        glDeleteTextures(1, &s->depths);
        glGenTextures(1, &s->depths);
        glBindTexture(GL_TEXTURE_2D, s->depths);
        glTexStorage2D(GL_TEXTURE_2D, 1, GL_DEPTH_COMPONENT16, (GLsizei)side, (GLsizei)side);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_COMPARE_MODE, GL_COMPARE_REF_TO_TEXTURE);
        glFramebufferTexture2D(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_TEXTURE_2D, s->depths, 0);
    }
    glViewport(0, 0, (GLsizei)side, (GLsizei)side);
    glDisable(GL_CULL_FACE); // a sheet is dark behind whichever side it shows
    glClear(GL_DEPTH_BUFFER_BIT);
    const bool ok = draw_runs(s, words, bodies, CASTS, 30);
    glEnable(GL_CULL_FACE);
    glBindTexture(GL_TEXTURE_2D, s->depths);
    return ok;
}
#endif

#ifdef BLOOM
static void draw_blur(const struct FloddSpaces *s, const FloddSolid *from, float dx, float dy, float much) {
    glUseProgram(s->blur);
    glUniform2f(s->step, dx, dy);
    glUniform1f(s->much, much);
    glBindTexture(GL_TEXTURE_2D, from->texture);
    glBindVertexArray(s->empty);
    glDrawArrays(GL_TRIANGLES, 0, 3);
}

// Spreads what glows, through the texture at 0 and back.
static void spread_glow(struct FloddSpaces *s) {
    FloddSolid *const glow = &s->seen[GLOW], *const other = &s->seen[WHOLE];
    size_texture(s, other, glow->w, glow->h);
    glDisable(GL_BLEND);
    glDisable(GL_CULL_FACE);
    glDisable(GL_DEPTH_TEST);
    glBindFramebuffer(GL_FRAMEBUFFER, other->target);
    draw_blur(s, glow, 1 / (float)glow->w, 0, 1);
    glBindFramebuffer(GL_FRAMEBUFFER, glow->target);
    draw_blur(s, other, 0, 1 / (float)glow->h, 1);
    glEnable(GL_CULL_FACE);
    glEnable(GL_DEPTH_TEST);
}
#endif

#ifdef SPRAYS
// Draws what flies over the solids, which hide it but are not hidden by it.
static void draw_sprays(const struct FloddSpaces *s) {
    if (!s->spray_count) return;
    glUseProgram(s->spray);
    glUniform4fv(s->spray_at[1], 30, s->now.more);
    glUniform3fv(s->spray_at[2], 1, s->now.lens);
    glUniform1f(s->spray_at[3], s->now.air[1]);
    glUniform1i(s->spray_at[4], s->now.pass);
    glBindVertexArray(s->bare);
    glEnable(GL_BLEND);
    glDisable(GL_CULL_FACE);
    glDepthMask(GL_FALSE);
    for (uint32_t i = 0; i < s->spray_count; i++) {
        const float *one = s->sprays + (size_t)i * 40;
        glUniform4fv(s->spray_at[0], 10, one);
        // Light on light never gets brighter than white.
        glBlendFuncSeparate(GL_ONE, one[33] > 0 ? GL_ONE_MINUS_SRC_COLOR : GL_ONE_MINUS_SRC_ALPHA, GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
        glDrawArraysInstanced(GL_TRIANGLE_STRIP, 0, 4, (GLsizei)one[23]);
    }
    glDepthMask(GL_TRUE);
    glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
}
#endif

// Draws the solids into the texture.
static bool draw_pass(struct FloddSpaces *s, FloddSolid *to, const uint32_t *words, uintptr_t bodies, int pass) {
    s->told++;
    s->now.pass = pass;
    s->now.high = to->h;
    memset(s->now.eye, 0, sizeof s->now.eye);
    if (pass == MIRRORED) memcpy(s->now.eye, s->now.more + 52, sizeof s->now.eye);
    FloddRoom *const r = &s->rooms[pass];
    const bool direct = draw_into(s, r, to);
    if (!direct) size_buffers(r, to->w, to->h);
    glFrontFace(pass == MIRRORED ? GL_CCW : GL_CW); // the picture stands on its head, and what a mirror shows goes round the other way
    glDisable(GL_BLEND);
    glViewport(0, 0, (GLsizei)to->w, (GLsizei)to->h);
    glClearColor(0, 0, 0, 0);
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
#ifdef DEPTHS
    draw_depths(s, words, bodies);
#endif
    const bool ok = draw_runs(s, words, bodies, 0, 31);
#ifdef SPRAYS
    draw_sprays(s);
#endif
    if (!direct) {
        glBindFramebuffer(GL_DRAW_FRAMEBUFFER, to->target);
        glBlitFramebuffer(0, 0, (GLint)to->w, (GLint)to->h, 0, 0, (GLint)to->w, (GLint)to->h, GL_COLOR_BUFFER_BIT, GL_NEAREST);
    }
#ifdef BLOOM
    // Laid on here it costs each pixel once, and before the samples were put together each of them.
    if (pass == WHOLE && words[15]) {
        glActiveTexture(GL_TEXTURE0 + SEEN_UNIT);
        glEnable(GL_BLEND);
        glBlendFuncSeparate(GL_ONE, GL_ONE_MINUS_SRC_COLOR, GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
        glDisable(GL_DEPTH_TEST);
        glDisable(GL_CULL_FACE);
        draw_blur(s, &s->seen[GLOW], 0, 0, sqrtf(s->now.more[51]));
        glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
    }
#endif
    if (direct) { glInvalidateFramebuffer(GL_FRAMEBUFFER, 1, (const GLenum[]){GL_DEPTH_ATTACHMENT}); return ok; }
    // The chip need not write these to memory.
    glInvalidateFramebuffer(GL_READ_FRAMEBUFFER, 2, (const GLenum[]){GL_COLOR_ATTACHMENT0, GL_DEPTH_ATTACHMENT});
    return ok;
}

// What is under the box `first`, if it is one colour, or strips from one to another from the top down, as `ui.shaded` draws them. `page` gets the
// colour above and the one below, and how far the upper edge of the window is between them and each row of pixels further up.
static bool page_under(const FloddBatch *b, uint32_t first, float page[12]) {
    const uint32_t *box = b->boxes + (size_t)first * (FLODD_BOX / 4), *last = box - FLODD_BOX / 4, *at = box;
    uint32_t end = box[1] >> 16;
    do {
        if (at == b->boxes) return false;
        at -= FLODD_BOX / 4;
        if ((at[0] & 65535) > (box[0] & 65535) || (at[1] & 65535) < (box[1] & 65535) || at[1] >> 16 < end || at[4] >> 24 != 255 || at[6] || at[7]) return false;
        end = at[0] >> 16;
    } while (end > box[0] >> 16);
    const uint32_t *half = at + (size_t)(last - at) / (FLODD_BOX / 2) * (FLODD_BOX / 4);
#define MIDDLE(one) ((float)(((one)[0] >> 16) + ((one)[1] >> 16)) / 2)
    const float from = MIDDLE(at), size = at == last ? 1 : MIDDLE(last) - from, t = (MIDDLE(half) - from) / size;
#undef MIDDLE
    for (int i = 0; i < 4; i++) {
        const float above = (float)(at[4] >> i * 8 & 255), below = (float)(last[4] >> i * 8 & 255);
        if (fabsf(above + (below - above) * t - (float)(half[4] >> i * 8 & 255)) > 2) return false;
        page[i] = above / 255;
        page[4 + i] = below / 255;
    }
    page[8] = -from / size;
    page[9] = -1 / size;
    return true;
}

// Whether a space can do without a texture: the window has four samples a pixel and a depth buffer, and the space is not cut off. What fades in the
// mist shows the page, so then the shaders have to know that. This saves the chip a copy of the space in each picture. With a mirror, glow or
// sprays it was measured to cost 4 % more on a phone, as those then work on each sample of the window.
static bool goes_direct(const FloddBatch *b, uint32_t place, const uint32_t *words, uint32_t *first, float page[12]) {
    uint32_t found = 0;
    bool leaf = false, part = false;
    for (uint32_t i = 0; i < b->step_count; i++) {
        const FloddStep *step = &b->steps[i];
        // Glass copies the window. A leaf, which comes before the page, and a part of the page are no reason, as long as the space is not in them.
        if (step->op == FLODD_BEHIND) return false;
        if (step->op == FLODD_INTO) leaf = step->texture != FLODD_NO_TEXTURE;
        if (step->op == FLODD_CLIP) part = step->b;
        if (step->op != FLODD_BIND || step->texture != place) continue;
        if (leaf || part) return false;
        found++;
        *first = step->a;
    }
    if (found != 1 || !*first || *first >= b->count || words[15] || words[14] > 120) return false;
    float mirror = 0, mist;
    memcpy(&mist, words + 9, sizeof mist);
    if (words[14]) memcpy(&mirror, words + SPACE_HEAD + (size_t)words[3] * 4 + (size_t)words[11] * 16 + (words[13] ? 16 : 0) + (size_t)words[12] * 12 + 20, sizeof mirror);
    const uint32_t *box = b->boxes + (size_t)*first * (FLODD_BOX / 4);
    if (mist > 0 && !page_under(b, *first, page)) return false;
    const int32_t w = (int32_t)(box[1] & 65535) - (int32_t)(box[0] & 65535), h = (int32_t)(box[1] >> 16) - (int32_t)(box[0] >> 16);
    return !(mirror > 0) && box[0] == box[2] && box[1] == box[3] && box[4] >> 24 == 255 && !box[6] && box[7] == FLODD_STRETCHED << 16 && words[1] == ((uint32_t)w << 16 | (uint32_t)h);
}

// Draws the solids right into the window, whose depth is clear, over the page.
static bool draw_direct(struct FloddSpaces *s, const FloddBatch *b, int32_t height) {
    const uint32_t *box = b->boxes + (size_t)s->held.box * (FLODD_BOX / 4), *words = s->held.words;
    s->told++;
    s->now.pass = WHOLE;
    s->now.high = words[1] & 65535;
    s->now.lens[1] = -s->now.lens[1]; // the window stands on its feet
    memcpy(s->now.page, s->held.page, sizeof s->now.page);
    s->now.page[8] -= (float)height * s->now.page[9];
    glActiveTexture(GL_TEXTURE0 + PICTURE_UNIT);
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_CULL_FACE);
    glDisable(GL_BLEND);
    glFrontFace(GL_CCW);
    glViewport((GLint)(box[0] & 65535), height - (GLint)(box[1] >> 16), (GLsizei)(words[1] >> 16), (GLsizei)(words[1] & 65535));
#ifdef DEPTHS
    draw_depths(s, words, s->held.bodies);
#endif
    const bool ok = draw_runs(s, words, s->held.bodies, 0, 31);
    glEnable(GL_BLEND);
    glDisable(GL_DEPTH_TEST);
    glDisable(GL_CULL_FACE);
    return ok;
}

static uint32_t part_of(uint32_t size, float share) { return (uint32_t)ceilf((float)size * share); }

// `words` are those before the solids. Without `last` it does all but the space itself, for draw_direct.
__attribute__((noinline)) static bool draw_space(struct FloddSpaces *s, FloddSolid *to, const uint32_t *words, uintptr_t bodies, float share, bool last) {
    const uint32_t w = part_of(words[1] >> 16, share), h = part_of(words[1] & 65535, share);
    float light[6], near;
    memcpy(light, words + 4, sizeof light);
    memcpy(&near, words + 2, sizeof near);
    if (last) size_texture(s, to, w, h);
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_CULL_FACE);
    glDisable(GL_BLEND);
    const uint32_t *more = words + SPACE_HEAD + (size_t)words[3] * 4 + (size_t)words[11] * 16;
    memset(&s->now, 0, sizeof s->now);
    memcpy(s->now.lens, (float[]){light[0] * (float)h / (float)w, light[0], fabsf(near)}, sizeof s->now.lens);
    memcpy(s->now.sun, light + 1, 5 * sizeof *light); // and the air
    if (words[13]) { memcpy(s->now.shade, more, sizeof s->now.shade); more += 16; }
    if (words[14]) memcpy(s->now.more, more + (size_t)words[12] * 12, sizeof s->now.more);
    s->now.more[22] = 1 / (float)w; // of the picture that is drawn
    s->now.more[23] = 1 / (float)h;
#ifdef SPRAYS
    s->spray_count = words[14] ? (words[14] - 120) / 40 : 0;
    s->sprays = (const float *)(more + (size_t)words[12] * 12 + 120);
#endif
    s->told++;
#if defined(FIGURES) || defined(LAMPS)
    if (words[12]) {
        glActiveTexture(GL_TEXTURE0 + BONES_UNIT);
        glBindTexture(GL_TEXTURE_2D, s->bones);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
        glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA32F, 192, (GLsizei)(words[12] / 64), 0, GL_RGBA, GL_FLOAT, more);
    }
#endif
#ifdef SHADE
    if (words[13] && !draw_light(s, words, bodies, words[13])) return false;
#endif
#ifdef SURFACES
    glBindSampler(PICTURE_UNIT, s->repeat);
#endif
    bool ok = true;
#ifdef BLOOM
    if (words[15]) {
        glActiveTexture(GL_TEXTURE0 + SEEN_UNIT);
        size_texture(s, &s->seen[GLOW], words[15] >> 16, words[15] & 65535);
        glBindTexture(GL_TEXTURE_2D, 0); // nobody may read what is drawn
        glActiveTexture(GL_TEXTURE0 + PICTURE_UNIT);
        ok = ok && draw_pass(s, &s->seen[GLOW], words, bodies, GLOW);
        glActiveTexture(GL_TEXTURE0 + SEEN_UNIT);
        spread_glow(s);
    }
#endif
#ifdef MIRRORS
    if (s->now.more[20] > 0) {
        glActiveTexture(GL_TEXTURE0 + SEEN_UNIT);
        size_texture(s, &s->seen[MIRRORED], (w + 1) / 2, (h + 1) / 2);
        glBindTexture(GL_TEXTURE_2D, 0);
        glActiveTexture(GL_TEXTURE0 + PICTURE_UNIT);
        ok = ok && draw_pass(s, &s->seen[MIRRORED], words, bodies, MIRRORED);
        glActiveTexture(GL_TEXTURE0 + SEEN_UNIT);
        glBindTexture(GL_TEXTURE_2D, s->seen[MIRRORED].texture);
    }
#endif
    glActiveTexture(GL_TEXTURE0 + PICTURE_UNIT);
    ok = ok && (!last || draw_pass(s, to, words, bodies, WHOLE));
    glEnable(GL_BLEND);
    glDisable(GL_DEPTH_TEST);
    glDisable(GL_CULL_FACE);
    glClearColor(1, 1, 1, 1);
    return ok;
}

static bool solid_room(struct FloddSpaces *s, uint32_t place) {
    if (place < s->room) return true;
    const uint32_t room = place * 2 + 8;
    FloddSolid *all = realloc(s->all, room * sizeof *all);
    if (!all) return false;
    memset(all + s->room, 0, (room - s->room) * sizeof *all);
    s->all = all;
    s->room = room;
    return true;
}

// A space that went into the window has no texture, or a coarse one. When it is still there and nothing in it moved since, it gets a full one now, which then serves all
// pictures that follow. The chip still has its solids.
static bool settle(struct FloddSpaces *s, const FloddBatch *b) {
    if (!s->held.words) return true;
    bool gone = false;
    for (uint32_t i = 0; i < b->step_count && b->steps[i].op < FLODD_BIND; i++) gone |= b->steps[i].texture == s->held.place;
    const bool ok = gone || draw_space(s, &s->all[s->held.place], s->held.words, s->held.bodies, 1, true);
    free(s->held.words);
    s->held.words = NULL;
    s->held.box = 0;
    return ok;
}

// Does the steps that concern spaces, before the page is drawn: first the meshes, which the spaces need.
static bool do_spaces(struct FloddSpaces **spaces, GLuint *const *pictures, uint64_t app, const FloddBatch *b) {
    struct FloddSpaces *s = *spaces;
    GLint before = 0, samples = 0, depth = 0;
    bool ok = true, any = s && s->held.words;
    uint32_t moved = 0;
    if (any) { glGetIntegerv(GL_FRAMEBUFFER_BINDING, &before); glGetIntegerv(GL_SAMPLES, &samples); glGetIntegerv(GL_DEPTH_BITS, &depth); }
    if (any) { s->pictures = pictures; ok = settle(s, b); }
    for (int round = 0; ok && round < 2; round++) for (uint32_t i = 0; ok && i < b->step_count; i++) {
        const FloddStep *step = &b->steps[i];
        if (step->op == FLODD_DONE) continue;
        if (step->op >= FLODD_BIND) break;
        const bool ours = step->op == FLODD_LOAD && !step->b && !(step->a >> 31);
        if (!ours && (round || !s || step->texture >= s->room)) continue;
        if (!any) { glGetIntegerv(GL_FRAMEBUFFER_BINDING, &before); glGetIntegerv(GL_SAMPLES, &samples); glGetIntegerv(GL_DEPTH_BITS, &depth); } // GTK draws into one of its own
        any = true;
        if (!ours) { drop_solid(s, &s->all[step->texture]); continue; }
        if (!s) s = *spaces = spaces_open();
        ok = s && solid_room(s, step->texture);
        if (!ok) break;
        FloddSolid *one = &s->all[step->texture];
        uint32_t head[SPACE_HEAD];
        const bool there = flodd_batch_words(app, step, head, SPACE_HEAD);
        if (round && !there) continue; // a mesh, which the first round took
        if (!(ok = there)) break;
        if (!round && head[0] == 1) { moved++; continue; }
        if (round) {
            const size_t start = SPACE_HEAD + (size_t)head[3] * 4 + (size_t)head[11] * 16 + (head[13] ? 16 : 0) + (size_t)head[12] * 12 + head[14];
            uint32_t *words = malloc(start * 4);
            uintptr_t bodies = 0;
            // A space can be nothing but swarms. Then these are all its words, and the core has handed them over.
            ok = flodd_batch_words(app, step, words, start) && (start == step->a || (bodies = load_bodies(s, app, step, start)));
            s->pictures = pictures;
            if (s->told) start_ahead(s, head[13]); // after the first picture
            uint32_t box = 0;
            const float share = moved == 1 && words[2] >> 31 ? s->share : 1;
            const bool direct = ok && share == 1 && moved == 1 && samples == 4 && depth >= 16 && goes_direct(b, step->texture, words, &box, s->held.page);
            if (direct) drop_solid(s, one); // its texture is of no use now
            ok = ok && draw_space(s, one, words, bodies, share, !direct);
            if (ok && (direct || share < 1)) {
                s->held.place = step->texture;
                s->held.words = words;
                s->held.bodies = bodies;
                s->held.box = box;
            } else free(words);
        } else {
#ifdef GRAINS
            if (head[0] == GRAIN_LIST) { ok = load_grains(s, one, app, step); continue; }
#endif
            drop_solid(s, one);
            uint32_t *words = head[0] ? NULL : flodd_batch_pixels(app, step);
            if (words) load_mesh(one, words);
            ok = head[0] ? load_swarm(one, app, step) : words != NULL;
            free(words);
        }
    }
    if (any) glBindFramebuffer(GL_FRAMEBUFFER, (GLuint)before);
    if (any) glActiveTexture(GL_TEXTURE0);
    return ok;
}

static void spaces_close(struct FloddSpaces *s) {
    if (!s) return;
    for (uint32_t i = 0; i < s->room; i++) drop_solid(s, &s->all[i]);
    for (int i = 0; i < 2 * CASTS * SEEN; i++) glDeleteProgram(s->programs[i].id);
#ifdef SURFACES
    glDeleteSamplers(1, &s->repeat);
#endif
#ifdef SHADE
    glDeleteTextures(1, &s->depths);
    glDeleteFramebuffers(1, &s->light);
#endif
#if defined(FIGURES) || defined(LAMPS)
    glDeleteTextures(1, &s->bones);
#endif
    glDeleteBuffers(3, s->bodies);
    for (int i = 0; i < PASSES; i++) {
        drop_solid(s, &s->seen[i]);
        glDeleteFramebuffers(1, &s->rooms[i].frame);
        glDeleteRenderbuffers(2, s->rooms[i].buffers);
    }
#ifdef BLOOM
    glDeleteProgram(s->blur);
    glDeleteVertexArrays(1, &s->empty);
#endif
#ifdef SPRAYS
    glDeleteProgram(s->spray);
    glDeleteVertexArrays(1, &s->bare);
#endif
    free(s->held.words);
    free(s->all);
    free(s);
}
