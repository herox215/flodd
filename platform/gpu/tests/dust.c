// Draws the example dust with OpenGL, which no other renderer can: balls, and points of three sizes. The grains cover as much of the bowl with each number of them, so all
// pictures have to be about as bright. While they rest nothing is drawn, and a finger pushes them away.
// The same again in a window that a space goes right into. A second argument is a folder for the pictures.
#define main tasks
#include "compare.c"
#undef main
#include <math.h>

static void press(Run *r, float x, float y) {
    fl_event(r->twin, EVENT_DOWN, 0, x, y, 0, r->now);
    fl_event(r->twin, EVENT_UP, 0, x, y, 0, r->now);
}

static uint32_t next(Run *r, bool draw) {
    int32_t damage[4];
    const uint32_t bits = fl_frame(r->twin, r->now += 1000.0 / 120, NULL, 0, damage, 4);
    if (!draw) return bits;
    glBindFramebuffer(GL_FRAMEBUFFER, r->fine ? r->fine : r->plain);
    need(flodd_gl_draw(r->gl, r->twin, r->w, r->h, NULL), "flodd_gl_draw");
    if (r->fine) {
        glBindFramebuffer(GL_DRAW_FRAMEBUFFER, r->plain);
        glBlitFramebuffer(0, 0, r->w, r->h, 0, 0, r->w, r->h, GL_COLOR_BUFFER_BIT, GL_NEAREST);
        glBindFramebuffer(GL_FRAMEBUFFER, r->plain);
    }
    return bits;
}

// How much light this part of the page sends out, 0 to 100. Light is about the square of a colour.
static double light(Run *r, const int32_t part[4], const char *folder, const char *name) {
    glReadPixels(0, 0, r->w, r->h, GL_RGBA, GL_UNSIGNED_BYTE, r->hard);
    if (folder) {
        char path[300];
        snprintf(path, sizeof path, "%s/dust-%s.ppm", folder, name);
        FILE *f = fopen(path, "wb");
        need(f, path);
        fprintf(f, "P6 %d %d 255\n", r->w, r->h);
        for (int32_t y = r->h - 1; y >= 0; y--) for (int32_t x = 0; x < r->w; x++) fwrite(r->hard + (size_t)y * r->w + x, 3, 1, f);
        fclose(f);
    }
    double sum = 0;
    for (int32_t y = part[1]; y < part[3]; y++) for (int32_t x = part[0]; x < part[2]; x++) {
        const uint8_t *px = (const uint8_t *)(r->hard + (size_t)(r->h - 1 - y) * r->w + x);
        sum += px[0] * px[0] + px[1] * px[1] + px[2] * px[2];
    }
    return sum / 3 / (255 * 255) * 100 / (part[2] - part[0]) / (part[3] - part[1]);
}

// `fine` is a window with four samples a pixel and a depth buffer. `parts` receives the light of the upper and the lower half of 200,000 grains.
static void look(File fonts, const char *folder, bool fine, double parts[2]) {
    Run r = {.twin = fl_open(720, 420, 2, fonts.data, fonts.len), .gl = flodd_gl_open()};
    need(r.twin && r.gl, "open");
    const uint64_t size = fl_size(r.twin);
    r.w = (int32_t)(size >> 32);
    r.h = (int32_t)size;
    r.hard = calloc((size_t)r.w * r.h, 4);
    GLuint buffers[3];
    glGenRenderbuffers(3, buffers);
    for (int i = 0; i < (fine ? 2 : 1); i++) {
        GLuint *const frame = i ? &r.fine : &r.plain;
        glGenFramebuffers(1, frame);
        glBindFramebuffer(GL_FRAMEBUFFER, *frame);
        for (int k = 0; k < i + 1; k++) {
            glBindRenderbuffer(GL_RENDERBUFFER, buffers[i + k]);
            glRenderbufferStorageMultisample(GL_RENDERBUFFER, i ? 4 : 0, k ? GL_DEPTH_COMPONENT24 : GL_RGBA8, r.w, r.h);
            glFramebufferRenderbuffer(GL_FRAMEBUFFER, k ? GL_DEPTH_ATTACHMENT : GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, buffers[i + k]);
        }
    }
    const char *const names[] = {"1000", "30000", "200000", "1000000"};
    const float places[] = {170, 250, 350, 460}, rest = 550, row = 386; // of the buttons
    const int32_t middle[] = {0, r.h / 4, r.w, r.h * 3 / 4}, finger[] = {690, 370, 750, 430}, halves[2][4] = {{0, r.h / 4, r.w, r.h / 2}, {0, r.h / 2, r.w, r.h * 3 / 4}};
    double most = 0, least = 100;
    next(&r, true);
    const double dark = (11 * 11 + 16 * 16 + 22 * 22) / 3.0 / (255 * 255) * 100; // the page alone
    for (int i = 0; i < 4; i++) {
        press(&r, places[i], row);
        for (int k = 0; k < 24; k++) next(&r, true);
        const double now = light(&r, middle, folder, names[i]) - dark;
        printf("%s grains: %.2f %% of light\n", names[i], now);
        most = now > most ? now : most;
        least = now < least ? now : least;
        if (i == 2) for (int k = 0; k < 2; k++) parts[k] = light(&r, halves[k], NULL, NULL);
    }
    need(least > 2 && most < least * 1.4, "as bright with each number of grains");
    press(&r, places[1], row);
    for (int k = 0; k < 12; k++) next(&r, true);
    const double calm = light(&r, finger, NULL, NULL);
    fl_event(r.twin, EVENT_DOWN, 0, 360, 200, 0, r.now);
    for (int k = 0; k < 12; k++) next(&r, true);
    const double stirred = light(&r, finger, folder, "stirred");
    fl_event(r.twin, EVENT_UP, 0, 360, 200, 0, r.now);
    printf("a finger leaves %.2f %% of light where there was %.2f %%\n", stirred, calm);
    need(stirred < calm * 0.8, "a finger that pushes them away");
    press(&r, rest, row);
    uint32_t bits = 0;
    for (int k = 0; k < 90; k++) bits = next(&r, k < 60);
    need(!(bits & 1), "nothing new while they rest");
    glDeleteFramebuffers(1, &r.plain);
    glDeleteFramebuffers(1, &r.fine);
    glDeleteRenderbuffers(3, buffers);
    flodd_gl_close(r.gl);
    fl_close(r.twin);
    free(r.hard);
    need(glGetError() == GL_NO_ERROR, "OpenGL");
}

int main(int argc, char **argv) {
    if (argc < 2) return 2;
    const File fonts = load(argv[1]);
    open_context();
    double parts[2][2];
    for (int i = 0; i < 2; i++) look(fonts, i || argc < 3 ? NULL : argv[2], i, parts[i]);
    for (int k = 0; k < 2; k++) need(fabs(parts[1][k] / parts[0][k] - 1) < 0.1, "the same picture right in the window");
    need(fabs(parts[0][0] / parts[0][1] - 1) > 0.1, "to see which half is up");
    puts("ok");
}
