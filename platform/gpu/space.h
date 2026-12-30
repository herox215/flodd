// Draws spaces into textures of their own, which then lie on the page like pictures: solids with a depth buffer and four samples a pixel.
// Part of gl.c when the app is built with SPACE. packages/flodd/space_gpu.blood describes the numbers from the core.
#pragma once

#include <EGL/egl.h>
#include <GLES2/gl2ext.h>
#include <string.h>

typedef struct {
    GLuint layout, corners, faces; // of a mesh
    GLsizei count;
    GLuint target, texture; // of a space
    uint32_t w, h;
} FloddSolid;

struct FloddSpaces {
    FloddSolid *all; // by the number the core gives them
    uint32_t room, w, h; // `w` by `h` is the size of the two buffers, which serve all spaces
    size_t wide[3]; // bytes in `bodies`
    uint32_t turn;
    GLuint program, bodies[3], frame, buffers[2]; // the chip still reads the solids of the last pictures while the next ones are written
    GLint lens, sun, air;
    GLuint swarm; // the program for solids that move on their own
    GLint swarm_lens, swarm_sun, swarm_air, swarm_frame, swarm_time;
    // Phones keep the samples in the memory of the chip and write only the finished pixels. That saves 8 bytes of memory for each sample of
    // each frame. NULL where the driver cannot.
    PFNGLFRAMEBUFFERTEXTURE2DMULTISAMPLEEXTPROC attach;
    PFNGLRENDERBUFFERSTORAGEMULTISAMPLEEXTPROC store;
};

static void solid_field(GLuint at, GLint size, GLenum type, GLboolean normal, GLsizei step, uintptr_t offset, GLuint each) {
    glEnableVertexAttribArray(at);
    glVertexAttribPointer(at, size, type, normal, step, (const void *)offset);
    glVertexAttribDivisor(at, each);
}

static struct FloddSpaces *spaces_open(void) {
    struct FloddSpaces *s = calloc(1, sizeof *s);
    if (!s) return NULL;
    s->program = link_program(SPACE_VERT, SPACE_FRAG);
    s->swarm = link_program(SWARM_VERT, SPACE_FRAG);
    if (!s->program || !s->swarm) { free(s); return NULL; }
    s->swarm_lens = glGetUniformLocation(s->swarm, "u_lens");
    s->swarm_sun = glGetUniformLocation(s->swarm, "u_sun");
    s->swarm_air = glGetUniformLocation(s->swarm, "u_air");
    s->swarm_frame = glGetUniformLocation(s->swarm, "u_frame");
    s->swarm_time = glGetUniformLocation(s->swarm, "u_time");
    s->lens = glGetUniformLocation(s->program, "u_lens");
    s->sun = glGetUniformLocation(s->program, "u_sun");
    s->air = glGetUniformLocation(s->program, "u_air");
    glGenBuffers(3, s->bodies);
    glGenFramebuffers(1, &s->frame);
    glGenRenderbuffers(2, s->buffers);
    const char *can = (const char *)glGetString(GL_EXTENSIONS);
    if (can && strstr(can, "GL_EXT_multisampled_render_to_texture")) {
        s->attach = (PFNGLFRAMEBUFFERTEXTURE2DMULTISAMPLEEXTPROC)eglGetProcAddress("glFramebufferTexture2DMultisampleEXT");
        s->store = (PFNGLRENDERBUFFERSTORAGEMULTISAMPLEEXTPROC)eglGetProcAddress("glRenderbufferStorageMultisampleEXT");
        if (!s->store) s->attach = NULL;
    }
    return s;
}

static void size_buffers(struct FloddSpaces *s, uint32_t w, uint32_t h) {
    glBindFramebuffer(GL_FRAMEBUFFER, s->frame);
    if (s->w == w && s->h == h) return;
    s->w = w;
    s->h = h;
    static const GLenum formats[] = {GL_RGBA8, GL_DEPTH_COMPONENT24}, parts[] = {GL_COLOR_ATTACHMENT0, GL_DEPTH_ATTACHMENT};
    for (int i = 0; i < 2; i++) {
        glBindRenderbuffer(GL_RENDERBUFFER, s->buffers[i]);
        glRenderbufferStorageMultisample(GL_RENDERBUFFER, 4, formats[i], (GLsizei)w, (GLsizei)h);
        glFramebufferRenderbuffer(GL_FRAMEBUFFER, parts[i], GL_RENDERBUFFER, s->buffers[i]);
    }
}

// Lets the chip draw right into the texture. False: it does not want to, and never again.
static bool draw_into(struct FloddSpaces *s, const FloddSolid *to) {
    if (!s->attach) return false;
    glBindFramebuffer(GL_FRAMEBUFFER, s->frame);
    s->attach(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, to->texture, 0, 4);
    if (s->w != to->w || s->h != to->h) {
        s->w = to->w;
        s->h = to->h;
        glBindRenderbuffer(GL_RENDERBUFFER, s->buffers[1]);
        s->store(GL_RENDERBUFFER, 4, GL_DEPTH_COMPONENT24, (GLsizei)to->w, (GLsizei)to->h);
        glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_RENDERBUFFER, s->buffers[1]);
        if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) { s->attach = NULL; s->w = 0; }
    }
    return s->attach != NULL;
}

static void drop_solid(struct FloddSpaces *s, FloddSolid *one) {
    if (one->target && s->attach) {
        glBindRenderbuffer(GL_RENDERBUFFER, s->buffers[1]);
        s->store(GL_RENDERBUFFER, 4, GL_DEPTH_COMPONENT24, 1, 1);
        s->w = s->h = 1;
    } else if (one->target) size_buffers(s, 1, 1); // they are large
    glDeleteVertexArrays(1, &one->layout);
    glDeleteBuffers(1, &one->corners);
    glDeleteBuffers(1, &one->faces);
    glDeleteFramebuffers(1, &one->target);
    glDeleteTextures(1, &one->texture);
    *one = (FloddSolid){0};
}

// The solids of a swarm stay with the chip.
static void load_swarm(FloddSolid *one, const uint32_t *words, uint32_t count) {
    glGenBuffers(1, &one->corners);
    glBindBuffer(GL_ARRAY_BUFFER, one->corners);
    glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)(count - 12) * 4, words + 12, GL_STATIC_DRAW);
}

static void load_mesh(FloddSolid *m, const uint32_t *words) {
    glGenVertexArrays(1, &m->layout);
    glGenBuffers(1, &m->corners);
    glGenBuffers(1, &m->faces);
    m->count = (GLsizei)words[2];
    glBindVertexArray(m->layout);
    glBindBuffer(GL_ARRAY_BUFFER, m->corners);
    glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)words[1] * 28, words + 4, GL_STATIC_DRAW);
    glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, m->faces);
    glBufferData(GL_ELEMENT_ARRAY_BUFFER, (GLsizeiptr)words[2] * 4, words + 4 + (size_t)words[1] * 7, GL_STATIC_DRAW);
    solid_field(0, 3, GL_FLOAT, GL_FALSE, 28, 0, 0);
    solid_field(1, 3, GL_FLOAT, GL_FALSE, 28, 12, 0);
    solid_field(2, 4, GL_UNSIGNED_BYTE, GL_TRUE, 28, 24, 0);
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

// `words` are those before the solids.
static void draw_space(struct FloddSpaces *s, FloddSolid *to, const uint32_t *words, uintptr_t bodies) {
    const uint32_t w = words[1] >> 16, h = words[1] & 65535, runs = words[3], opaque = words[10], *run = words + 12, *swarms = run + (size_t)runs * 4;
    float light[6], near;
    memcpy(light, words + 4, sizeof light);
    memcpy(&near, words + 2, sizeof near);
    if (to->w != w || to->h != h) {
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
    const bool direct = draw_into(s, to);
    if (!direct) size_buffers(s, w, h);
    glViewport(0, 0, (GLsizei)w, (GLsizei)h);
    glClearColor(0, 0, 0, 0);
    glEnable(GL_DEPTH_TEST);
    glEnable(GL_CULL_FACE);
    glFrontFace(GL_CW); // the picture stands on its head
    glDisable(GL_BLEND);
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
    if (words[11]) {
        glUseProgram(s->swarm);
        glUniform3f(s->swarm_lens, light[0] * (float)h / (float)w, light[0], near);
        glUniform3f(s->swarm_sun, light[1], light[2], light[3]);
        glUniform2f(s->swarm_air, light[4], light[5]);
    }
    glUseProgram(s->program);
    glUniform3f(s->lens, light[0] * (float)h / (float)w, light[0], near);
    glUniform3f(s->sun, light[1], light[2], light[3]);
    glUniform2f(s->air, light[4], light[5]);
    glBindBuffer(GL_ARRAY_BUFFER, s->bodies[s->turn]);
    for (uint32_t i = 0, now = 0; i < runs; i++, run += 4) {
        const FloddSolid *mesh = &s->all[run[0]];
        const uintptr_t first = bodies + (uintptr_t)run[1] * 64;
        if (i == opaque) glEnable(GL_BLEND);
        glBindVertexArray(mesh->layout);
        if (run[3] != now) {
            now = run[3];
            glUseProgram(now ? s->swarm : s->program);
            glBindBuffer(GL_ARRAY_BUFFER, s->bodies[s->turn]);
            if (now) {
                float at[13];
                const uint32_t *swarm = swarms + (size_t)(now - 1) * 16;
                memcpy(at, swarm, sizeof at);
                glUniformMatrix4x3fv(s->swarm_frame, 1, GL_FALSE, at);
                glUniform1f(s->swarm_time, at[12]);
                glBindBuffer(GL_ARRAY_BUFFER, s->all[swarm[13]].corners);
            }
        }
        if (now) {
            const uintptr_t from = (uintptr_t)run[1] * 128;
            for (GLuint k = 0; k < 4; k++) solid_field(3 + k, k < 3 ? 4 : 3, GL_FLOAT, GL_FALSE, 128, from + k * 16, 1);
            solid_field(7, 4, GL_UNSIGNED_BYTE, GL_TRUE, 128, from + 60, 1);
            for (GLuint k = 0; k < 4; k++) solid_field(8 + k, 4, GL_FLOAT, GL_FALSE, 128, from + 64 + k * 16, 1);
            glDrawElementsInstanced(GL_TRIANGLES, mesh->count, GL_UNSIGNED_INT, NULL, (GLsizei)run[2]);
            continue;
        }
        for (GLuint k = 0; k < 4; k++) solid_field(3 + k, 3, GL_FLOAT, GL_FALSE, 64, first + k * 12, 1);
        solid_field(7, 4, GL_UNSIGNED_BYTE, GL_TRUE, 64, first + 48, 1);
        solid_field(8, 2, GL_FLOAT, GL_FALSE, 64, first + 52, 1);
        glDrawElementsInstanced(GL_TRIANGLES, mesh->count, GL_UNSIGNED_INT, NULL, (GLsizei)run[2]);
    }
    glEnable(GL_BLEND);
    glDisable(GL_DEPTH_TEST);
    glDisable(GL_CULL_FACE);
    glClearColor(1, 1, 1, 1);
    if (direct) { glInvalidateFramebuffer(GL_FRAMEBUFFER, 1, (const GLenum[]){GL_DEPTH_ATTACHMENT}); return; }
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, to->target);
    glBlitFramebuffer(0, 0, (GLint)w, (GLint)h, 0, 0, (GLint)w, (GLint)h, GL_COLOR_BUFFER_BIT, GL_NEAREST);
    // The chip need not write these to memory.
    glInvalidateFramebuffer(GL_READ_FRAMEBUFFER, 2, (const GLenum[]){GL_COLOR_ATTACHMENT0, GL_DEPTH_ATTACHMENT});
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

// Does the steps that concern spaces, before the page is drawn: first the meshes, which the spaces need.
static bool do_spaces(struct FloddSpaces **spaces, uint64_t app, const FloddBatch *b) {
    struct FloddSpaces *s = *spaces;
    GLint before = 0;
    bool ok = true, any = false;
    for (int round = 0; ok && round < 2; round++) for (uint32_t i = 0; ok && i < b->step_count; i++) {
        const FloddStep *step = &b->steps[i];
        if (step->op >= FLODD_BIND) break;
        const bool ours = step->op == FLODD_LOAD && !step->b && !(step->a >> 31);
        if (!ours && (round || !s || step->texture >= s->room)) continue;
        if (!any) glGetIntegerv(GL_FRAMEBUFFER_BINDING, &before); // GTK draws into one of its own
        any = true;
        if (!ours) { drop_solid(s, &s->all[step->texture]); continue; }
        if (!s) s = *spaces = spaces_open();
        ok = s && solid_room(s, step->texture);
        if (!ok) break;
        FloddSolid *one = &s->all[step->texture];
        uint32_t head[12];
        const bool there = flodd_batch_words(app, step, head, 12);
        if (round && !there) continue; // a mesh, which the first round took
        if (!(ok = there)) break;
        if (!round && head[0] == 1) continue;
        if (round) {
            const size_t start = 12 + (size_t)head[3] * 4 + (size_t)head[11] * 16;
            uint32_t *words = malloc(start * 4);
            uintptr_t bodies = 0;
            // A space can be nothing but swarms. Then these are all its words, and the core has handed them over.
            ok = flodd_batch_words(app, step, words, start) && (start == step->a || (bodies = load_bodies(s, app, step, start)));
            if (ok) draw_space(s, one, words, bodies);
            free(words);
        } else {
            uint32_t *words = flodd_batch_pixels(app, step);
            if ((ok = words)) { drop_solid(s, one); if (head[0]) load_swarm(one, words, step->a); else load_mesh(one, words); }
            free(words);
        }
    }
    if (any) glBindFramebuffer(GL_FRAMEBUFFER, (GLuint)before);
    return ok;
}

static void spaces_close(struct FloddSpaces *s) {
    if (!s) return;
    for (uint32_t i = 0; i < s->room; i++) drop_solid(s, &s->all[i]);
    glDeleteProgram(s->program);
    glDeleteProgram(s->swarm);
    glDeleteBuffers(3, s->bodies);
    glDeleteFramebuffers(1, &s->frame);
    glDeleteRenderbuffers(2, s->buffers);
    free(s->all);
    free(s);
}
