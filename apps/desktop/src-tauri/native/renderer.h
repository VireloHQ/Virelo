// Load the render entry points from the very same library as the mpv_handle.
// One surface per process. All access to this table is on the GUI thread.
#pragma once
#include <stdint.h>
#include <mpv/render.h>

static __typeof__(&mpv_render_context_create) create_renderer;
static __typeof__(&mpv_render_context_update) update_renderer;
static __typeof__(&mpv_render_context_render) render_frame;
static __typeof__(&mpv_render_context_set_update_callback) set_update;
static __typeof__(&mpv_render_context_free) free_renderer;

static void load_renderer(const uintptr_t *api) {
    create_renderer = (__typeof__(create_renderer))api[0];
    update_renderer = (__typeof__(update_renderer))api[1];
    render_frame = (__typeof__(render_frame))api[2];
    set_update = (__typeof__(set_update))api[3];
    free_renderer = (__typeof__(free_renderer))api[4];
}
#define mpv_render_context_create create_renderer
#define mpv_render_context_update update_renderer
#define mpv_render_context_render render_frame
#define mpv_render_context_set_update_callback set_update
#define mpv_render_context_free free_renderer
