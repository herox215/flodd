#include "gl.h"
#include "batch.h"
#include "loader.h"
#include "shaders.h" // made from box.vert and box.frag by shaders.sh
#include <GLES3/gl3.h>
#include <stdlib.h>

// Exported by the app, see examples/tasks/embed.blood.
uint32_t fl_loaded(uint64_t app, uint32_t order);

enum { FLODD_COPIES = 10 };

struct FloddGl {
    FloddBatch batch;
    GLuint program, layout, boxes, atlas;
    GLint view;
    uint32_t atlas_side; // size of the texture
    GLuint *pictures;    // textures by the number the core gives them, 0 where there is none
    uint32_t picture_room;
    FloddLoader *loader; // from the first picture on; NULL when the driver can't
    bool tried;            // whether there was a first picture
#ifdef SPACE
    struct FloddSpaces *spaces; // from the first on
    struct { GLuint program; GLint view; } show; // see show.vert, from the first space on
#endif
#ifdef EFFECT
    struct FloddEffects *effects; // from the first on
#endif
#ifdef LOOKS
    struct { GLuint program, layout; GLint view; } looks; // see look.h
#endif
#ifdef TURN
    GLuint leaf; // the way into the textures of leaves, see leaf.h
#endif
#ifdef BEHIND
    // A copy, at most seven halves of it, and two blurs, see behind.h.
    struct { GLuint program, layout, target; GLint how, sigma, spot; struct FloddCopy { GLuint texture; GLsizei w, h; } copies[FLODD_COPIES]; } behind;
#endif
};

static GLuint compile(GLenum kind, const char *source) {
    GLuint shader = glCreateShader(kind);
    glShaderSource(shader, 1, &source, NULL);
    glCompileShader(shader);
    return shader;
}

// Many drivers do this on the side, until someone asks for the program.
static GLuint start_link(GLuint vert, GLuint frag) {
    GLuint program = glCreateProgram();
    glAttachShader(program, vert);
    glAttachShader(program, frag);
    glLinkProgram(program); // also fails when a shader did not compile
    glDeleteShader(vert);
    glDeleteShader(frag);
    return program;
}

static bool is_linked(GLuint program) {
    GLint ok = 0;
    glGetProgramiv(program, GL_LINK_STATUS, &ok);
    return ok;
}

static GLuint link_shaders(GLuint vert, GLuint frag) {
    const GLuint program = start_link(vert, frag);
    if (is_linked(program)) return program;
    glDeleteProgram(program);
    return 0;
}

static GLuint link_program(const char *vertices, const char *pixels) {
    return link_shaders(compile(GL_VERTEX_SHADER, vertices), compile(GL_FRAGMENT_SHADER, pixels));
}

#ifdef SPACE
#include "space.h"
#endif

#ifdef LOOKS
#include "look.h"
#endif

#ifdef BEHIND
#include "behind.h"
#endif

static void field(GLuint at, GLint size, GLenum type, GLboolean normal, uintptr_t offset) {
    glEnableVertexAttribArray(at);
    glVertexAttribPointer(at, size, type, normal, FLODD_BOX, (const void *)offset);
    glVertexAttribDivisor(at, 1);
}

// Lets the next draw call start at the box `first`; OpenGL ES 3.0 has no call that does.
static void aim(uint32_t first) {
    uintptr_t at = (uintptr_t)first * FLODD_BOX;
    field(0, 4, GL_UNSIGNED_SHORT, GL_FALSE, at);
    field(1, 4, GL_SHORT, GL_FALSE, at + 8);
    field(2, 4, GL_UNSIGNED_BYTE, GL_TRUE, at + 16);
    field(3, 4, GL_UNSIGNED_BYTE, GL_TRUE, at + 20);
    field(4, 1, GL_FLOAT, GL_FALSE, at + 24);
    field(5, 2, GL_UNSIGNED_SHORT, GL_FALSE, at + 28);
}

FloddGl *flodd_gl_open(void) {
    FloddGl *gl = calloc(1, sizeof *gl);
    if (!gl) return NULL;
    GLint max_side = 0;
    glGetIntegerv(GL_MAX_TEXTURE_SIZE, &max_side);
    gl->program = link_program(BOX_VERT, BOX_FRAG);
    if (!gl->program || !flodd_batch_open(&gl->batch, (uint32_t)max_side)) {
        flodd_gl_close(gl);
        return NULL;
    }
#ifdef TURN
    gl->batch.can = FLODD_LEAVES;
#endif
#ifdef GRAINS
    if (can_move_grains()) gl->batch.can |= FLODD_GRAINS;
#endif
    gl->view = glGetUniformLocation(gl->program, "u_view");
    glGenVertexArrays(1, &gl->layout);
    glGenBuffers(1, &gl->boxes);
    glGenTextures(1, &gl->atlas);

    glBindVertexArray(gl->layout);
    glBindBuffer(GL_ARRAY_BUFFER, gl->boxes);

    glUseProgram(gl->program); // the atlas is on texture unit 0, the default, and a picture on unit 1
    glUniform1i(glGetUniformLocation(gl->program, "u_picture"), 1);
    glBindTexture(GL_TEXTURE_2D, gl->atlas);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
    glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
    glEnable(GL_BLEND);
    glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
    glClearColor(1, 1, 1, 1);
    return gl;
}

static void upload_atlas(FloddGl *gl) {
    glBindTexture(GL_TEXTURE_2D, gl->atlas); // GTK binds others between frames
    const FloddBatch *b = &gl->batch;
    GLsizei side = (GLsizei)b->side;
    if (gl->atlas_side != b->side) {
        glTexImage2D(GL_TEXTURE_2D, 0, GL_R8, side, side, 0, GL_RED, GL_UNSIGNED_BYTE, NULL);
        gl->atlas_side = b->side;
    }
    if (b->to > b->from) {
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, (GLint)b->from, side, (GLsizei)(b->to - b->from), GL_RED,
                        GL_UNSIGNED_BYTE, b->atlas + (size_t)b->from * b->side);
    }
}

// The core knows this texture, or none, by the number `place` from now on.
static bool keep(FloddGl *gl, uint32_t place, GLuint texture) {
    if (place >= gl->picture_room) {
        uint32_t room = place * 2 + 8;
        GLuint *pictures = realloc(gl->pictures, room * sizeof *pictures);
        if (!pictures) return false;
        for (uint32_t i = gl->picture_room; i < room; i++) pictures[i] = 0;
        gl->pictures = pictures;
        gl->picture_room = room;
    }
    glDeleteTextures(1, &gl->pictures[place]);
    gl->pictures[place] = texture;
    return true;
}

#ifdef EFFECT
#include "effect.h"
#endif

static bool load_picture(FloddGl *gl, uint64_t app, const FloddStep *step) {
#ifdef EFFECT
    if (is_effect(step)) return true; // do_effects has done it
#endif
#ifdef SPACE
    if (!step->b) return keep(gl, step->texture, 0); // do_spaces has done it
#endif
    uint32_t *pixels = flodd_batch_pixels(app, step);
    if (!pixels) return false;
    GLuint texture;
    glGenTextures(1, &texture);
    glBindTexture(GL_TEXTURE_2D, texture);
    flodd_fill_texture(pixels, step->a, step->b);
    free(pixels);
    return keep(gl, step->texture, texture);
}

#if defined(SURFACES) || defined(SAMPLES)
// Pictures can lie on the solids of a space and in effects, so they are there before those are drawn.
static bool load_surfaces(FloddGl *gl, uint64_t app) {
    bool ok = true;
    glActiveTexture(GL_TEXTURE1);
    for (uint32_t i = 0; ok && i < gl->batch.step_count && gl->batch.steps[i].op < FLODD_BIND; i++) {
        FloddStep *step = &gl->batch.steps[i];
        if (step->op == FLODD_LOAD && !step->b) continue;
#ifdef SPACE
        if (gl->spaces && step->texture < gl->spaces->room) drop_solid(gl->spaces, &gl->spaces->all[step->texture]);
#endif
        ok = step->op == FLODD_DROP ? keep(gl, step->texture, 0) : load_picture(gl, app, step);
        step->op = FLODD_DONE;
    }
    glActiveTexture(GL_TEXTURE0);
    return ok;
}
#endif

#ifdef TURN
#include "leaf.h"
#endif

static void draw_boxes(uint32_t from, uint32_t to) {
    if (to <= from) return;
    aim(from);
    glDrawArraysInstanced(GL_TRIANGLE_STRIP, 0, 4, (GLsizei)(to - from));
}

static GLuint picture(const FloddGl *gl, uint32_t place) {
#ifdef SPACE
    if (!gl->pictures[place] && gl->spaces && place < gl->spaces->room) return gl->spaces->all[place].texture;
#endif
    return gl->pictures[place];
}

#ifdef SPACE
// Draws the box `first` if it is nothing but a whole space. Answers the first that is still to draw.
static uint32_t show_space(FloddGl *gl, const FloddStep *step, int32_t w, int32_t h) {
    if (gl->spaces && gl->spaces->held.box && step->texture == gl->spaces->held.place) {
        draw_direct(gl->spaces, &gl->batch, h);
        glActiveTexture(GL_TEXTURE1);
        glViewport(0, 0, w, h);
        glBindVertexArray(gl->layout);
        glBindBuffer(GL_ARRAY_BUFFER, gl->boxes);
        glUseProgram(gl->program);
        return step->a + 1;
    }
    const uint32_t first = step->a, *box = gl->batch.boxes + (size_t)first * (FLODD_BOX / 4);
    if (step->texture == FLODD_NO_TEXTURE || gl->pictures[step->texture] || first >= gl->batch.count || box[6] || box[7] != FLODD_STRETCHED << 16) return first;
    if (!gl->show.program) {
        gl->show.program = link_program(SHOW_VERT, SHOW_FRAG);
        if (!gl->show.program) return first;
        gl->show.view = glGetUniformLocation(gl->show.program, "u_view");
        glUseProgram(gl->show.program);
        glUniform1i(glGetUniformLocation(gl->show.program, "u_picture"), 1);
    }
    glUseProgram(gl->show.program);
    glUniform2f(gl->show.view, (float)w, (float)h);
    draw_boxes(first, first + 1);
    glUseProgram(gl->program);
    return first + 1;
}
#endif

// Clears the window for the boxes from `first` on. Answers the first that is still to draw.
static uint32_t start_window(const FloddGl *gl, uint32_t first, int32_t width, int32_t height, const int32_t part[4]) {
    glViewport(0, 0, width, height);
    glUniform2f(gl->view, (float)width, (float)height);
    if (part) {
        glEnable(GL_SCISSOR_TEST);
        glScissor(part[0], height - part[1] - part[3], part[2], part[3]);
    }
    float c[3];
    const bool page = flodd_batch_page(&gl->batch, first, width, height, c);
    if (page) glClearColor(c[0], c[1], c[2], 1);
    GLbitfield what = GL_COLOR_BUFFER_BIT;
#ifdef SPACE
    if (gl->spaces && gl->spaces->held.box) what |= GL_DEPTH_BUFFER_BIT;
#endif
    glClear(what);
    if (page) glClearColor(1, 1, 1, 1);
    return first + page;
}

#ifdef SPRITES
// Only what lies in the part of this step is drawn, and in that of the window that is drawn at all.
static void clip_to(const FloddStep *step, int32_t height, const int32_t part[4]) {
    int32_t x0 = (int32_t)(step->texture & 0xffff), y0 = (int32_t)(step->texture >> 16), x1 = (int32_t)(step->b & 0xffff), y1 = (int32_t)(step->b >> 16);
    if (part) {
        const int32_t right = part[0] + part[2], low = part[1] + part[3];
        if (!step->b) { x0 = part[0]; y0 = part[1]; x1 = right; y1 = low; }
        if (x0 < part[0]) x0 = part[0];
        if (y0 < part[1]) y0 = part[1];
        if (x1 > right) x1 = right;
        if (y1 > low) y1 = low;
    } else if (!step->b) {
        glDisable(GL_SCISSOR_TEST);
        return;
    }
    glEnable(GL_SCISSOR_TEST);
    glScissor(x0, height - y1, x1 > x0 ? x1 - x0 : 0, y1 > y0 ? y1 - y0 : 0);
}
#endif

// Performs the steps on texture unit 1 and draws in between.
static bool draw_steps(FloddGl *gl, uint64_t app, int32_t width, int32_t height, const int32_t part[4]) {
    bool ok = true;
    uint32_t drawn = 0;
    int32_t w = width, h = height; // of what is drawn into
#ifdef TURN
    GLint window = 0;
    if (starts_with_leaf(&gl->batch)) glGetIntegerv(GL_FRAMEBUFFER_BINDING, &window);
    else
#endif
        drawn = start_window(gl, 0, width, height, part);
    glActiveTexture(GL_TEXTURE1);
    for (uint32_t i = 0; ok && i < gl->batch.step_count; i++) {
        const FloddStep *step = &gl->batch.steps[i];
        if (step->op == FLODD_LOAD) {
            ok = load_picture(gl, app, step);
        } else if (step->op == FLODD_DROP) {
            keep(gl, step->texture, 0);
        } else if (step->op == FLODD_DONE) {
#ifdef BEHIND
        } else if (step->op == FLODD_BEHIND) {
            // The look after it needs all that is under it.
            draw_boxes(drawn, step[1].a);
            drawn = step[1].a;
            ok = looks_open(gl) && behind_open(gl);
            if (ok) look_behind(gl, step, w, h);
            glBindVertexArray(gl->layout);
            glBindBuffer(GL_ARRAY_BUFFER, gl->boxes);
            glUseProgram(gl->program);
#endif
#ifdef TURN
        } else if (step->op == FLODD_INTO) {
            draw_boxes(drawn, step->a);
            if (step->texture == FLODD_NO_TEXTURE) {
                glBindFramebuffer(GL_FRAMEBUFFER, (GLuint)window);
                w = width;
                h = height;
                drawn = start_window(gl, step->a, w, h, part);
            } else {
                w = (int32_t)(step->b & 0xffff);
                h = (int32_t)(step->b >> 16 & 0x7fff);
                ok = into_leaf(gl, step, w, h);
                drawn = step->a;
            }
        } else if (step->op == FLODD_CUT) {
            draw_boxes(drawn, step->a);
            drawn = step->a + step->b;
            glBlendFunc(GL_ZERO, GL_ONE_MINUS_SRC_ALPHA);
            draw_boxes(step->a, drawn);
            glBlendFunc(GL_ONE, GL_ONE_MINUS_SRC_ALPHA);
#endif
#ifdef SPRITES
        } else if (step->op == FLODD_CLIP) {
            draw_boxes(drawn, step->a);
            drawn = step->a;
            clip_to(step, h, part);
#endif
#ifdef LOOKS
        } else if (step->op == FLODD_LOOK) {
            draw_boxes(drawn, step->a);
            if (step->texture != FLODD_NO_TEXTURE) glBindTexture(GL_TEXTURE_2D, picture(gl, step->texture));
            ok = looks_open(gl);
            if (ok) draw_looks(gl, step, w, h);
            glBindVertexArray(gl->layout);
            glUseProgram(gl->program);
            drawn = step->a + step->b;
#endif
        } else {
            draw_boxes(drawn, step->a);
            glBindTexture(GL_TEXTURE_2D, picture(gl, step->texture));
            drawn = step->a;
#ifdef SPACE
            drawn = show_space(gl, step, w, h);
#endif
        }
    }
    draw_boxes(drawn, gl->batch.count);
    glActiveTexture(GL_TEXTURE0);
    (void)w; (void)h;
    return ok;
}

bool flodd_gl_draw(FloddGl *gl, uint64_t app, int32_t width, int32_t height, const int32_t part[4]) {
    if (!flodd_batch_fetch(&gl->batch, app)) return false;
#if defined(SURFACES) || defined(SAMPLES)
    if (!load_surfaces(gl, app)) return false;
#endif
#ifdef SPACE
    if (!do_spaces(&gl->spaces, &gl->pictures, app, &gl->batch)) return false;
#endif
#ifdef EFFECT
    if (!do_effects(gl, app)) return false;
#endif
#if defined(SPACE) || defined(EFFECT)
    glBindVertexArray(gl->layout);
    glBindBuffer(GL_ARRAY_BUFFER, gl->boxes);
    glUseProgram(gl->program);
#endif
    upload_atlas(gl);
    glBufferData(GL_ARRAY_BUFFER, (GLsizeiptr)gl->batch.count * FLODD_BOX, gl->batch.boxes, GL_STREAM_DRAW);
    bool ok = draw_steps(gl, app, width, height, part);
    if (part) glDisable(GL_SCISSOR_TEST);
    return ok && glGetError() == GL_NO_ERROR;
}

bool flodd_gl_share(FloddGl *gl, float share) {
#ifdef SPACE
    if (gl->spaces) {
        gl->spaces->share = share;
        return gl->spaces->held.words && !gl->spaces->held.box;
    }
#endif
    (void)gl; (void)share;
    return false;
}

void flodd_gl_ring(const int32_t b[4], int32_t line, int32_t height) {
    glEnable(GL_SCISSOR_TEST);
    glClearColor(0.10f, 0.45f, 0.91f, 1);
    const int32_t sides[4][4] = {{b[0], b[1], b[2], b[1] + line}, {b[0], b[3] - line, b[2], b[3]}, {b[0], b[1], b[0] + line, b[3]}, {b[2] - line, b[1], b[2], b[3]}};
    for (int i = 0; i < 4; i++) {
        const int32_t *s = sides[i];
        if (s[2] <= s[0] || s[3] <= s[1]) continue;
        glScissor(s[0], height - s[3], s[2] - s[0], s[3] - s[1]);
        glClear(GL_COLOR_BUFFER_BIT);
    }
    glClearColor(1, 1, 1, 1);
    glDisable(GL_SCISSOR_TEST);
}

bool flodd_gl_load(FloddGl *gl, uint32_t order, const uint32_t *pixels, uint32_t w, uint32_t h, void (*release)(void *owner), void *owner) {
    if (!gl->tried) gl->loader = flodd_loader_open();
    gl->tried = true;
    return gl->loader && flodd_loader_start(gl->loader, order, pixels, w, h, release, owner);
}

bool flodd_gl_loads(FloddGl *gl, uint64_t app) {
    if (!gl->loader) return false;
    uint32_t order;
    for (GLuint texture; (texture = flodd_loader_next(gl->loader, &order)); ) {
        uint32_t place = fl_loaded(app, order);
        if (!place || !keep(gl, place - 1, texture)) glDeleteTextures(1, &texture);
    }
    return flodd_loader_waits(gl->loader);
}

void flodd_gl_close(FloddGl *gl) {
    if (!gl) return;
#ifdef SPACE
    spaces_close(gl->spaces);
    glDeleteProgram(gl->show.program);
#endif
#ifdef EFFECT
    effects_close(gl->effects);
#endif
#ifdef LOOKS
    looks_close(gl);
#endif
#ifdef BEHIND
    behind_close(gl);
#endif
#ifdef TURN
    glDeleteFramebuffers(1, &gl->leaf);
#endif
    glDeleteTextures(1, &gl->atlas);
    glDeleteTextures((GLsizei)gl->picture_room, gl->pictures);
    free(gl->pictures);
    flodd_loader_close(gl->loader);
    glDeleteBuffers(1, &gl->boxes);
    glDeleteVertexArrays(1, &gl->layout);
    glDeleteProgram(gl->program);
    flodd_batch_close(&gl->batch);
    free(gl);
}
