// GTK supplies the correct GL context for both Wayland and X11. Keep the
// existing WebKit view in the same window and render only in its reserved rect.
#include <gtk/gtk.h>
#include <epoxy/gl.h>
#include <mpv/client.h>
#include <mpv/render_gl.h>
#include <stdint.h>
#include <stdbool.h>
#include <dlfcn.h>
#include <math.h>
#include "surface.h"

typedef struct {
    GtkWidget *area, *layer, *host; GdkRectangle box;
    mpv_render_context *ctx;
    void (*input)(const char *, double, double);
    int pending;
    gint64 last_move;
    bool software;
    cairo_surface_t *image;
} Surface;

static void *symbol(void *unused, const char *name) {
    (void)unused;
    void *p = dlsym(RTLD_DEFAULT, name);
    if (p) return p;
    static void *lib;
    if (!lib) lib = dlopen("libGL.so.1", RTLD_LAZY|RTLD_LOCAL);
    return lib ? dlsym(lib, name) : NULL;
}

static void queue_frame(Surface *s) {
    if (s->software) gtk_widget_queue_draw(s->area);
    else gtk_gl_area_queue_render(GTK_GL_AREA(s->area));
}

static gboolean redraw(gpointer data) {
    Surface *s = data;
    g_atomic_int_set(&s->pending, 0);
    if (s->ctx && gtk_widget_get_visible(s->host)) queue_frame(s);
    return G_SOURCE_REMOVE;
}
static void update(void *data) {
    Surface *s = data;
    if (g_atomic_int_compare_and_exchange(&s->pending, 0, 1))
        g_idle_add_full(G_PRIORITY_HIGH_IDLE, redraw, s, NULL);
}
static gboolean render(GtkGLArea *area, GdkGLContext *gl, gpointer data) {
    Surface *s = data;
    (void)area; (void)gl;
    if (!s->ctx) {
        glClearColor(0,0,0,1);
        glClear(GL_COLOR_BUFFER_BIT);
        return TRUE;
    }
    GLint buffer;
    glGetIntegerv(GL_FRAMEBUFFER_BINDING, &buffer);
    int scale = gtk_widget_get_scale_factor(s->area);
    mpv_opengl_fbo fbo = {buffer, gtk_widget_get_allocated_width(s->area)*scale,
                          gtk_widget_get_allocated_height(s->area)*scale, 0};
    glDisable(GL_SCISSOR_TEST);
    glDisable(GL_BLEND);
    glDisable(GL_DEPTH_TEST);
    glDisable(GL_CULL_FACE);
    glColorMask(GL_TRUE,GL_TRUE,GL_TRUE,GL_TRUE);
    glViewport(0,0,fbo.w,fbo.h);
    glScissor(0,0,fbo.w,fbo.h);
    glClearColor(0,0,0,1);
    glClear(GL_COLOR_BUFFER_BIT);
    int flip = 1, wait = 0;
    mpv_render_param params[] = {
        {MPV_RENDER_PARAM_OPENGL_FBO, &fbo},
        {MPV_RENDER_PARAM_FLIP_Y, &flip},
        {MPV_RENDER_PARAM_BLOCK_FOR_TARGET_TIME, &wait}, {0}
    };
    mpv_render_context_update(s->ctx);
    mpv_render_context_render(s->ctx, params);
    glBindFramebuffer(GL_FRAMEBUFFER, buffer);
    return TRUE;
}
// Avoid round-tripping pixels through JavaScript even with a software GL
// environment (e.g. a remote desktop without graphics acceleration).
static gboolean paint(GtkWidget *area, cairo_t *cr, gpointer data) {
    Surface *s=data;
    int scale=gtk_widget_get_scale_factor(area);
    int size[]={gtk_widget_get_allocated_width(area)*scale,gtk_widget_get_allocated_height(area)*scale};
    if (!s->ctx || size[0]<2 || size[1]<2) return FALSE;
    if (!s->image || size[0]!=cairo_image_surface_get_width(s->image) || size[1]!=cairo_image_surface_get_height(s->image)) {
        if (s->image) cairo_surface_destroy(s->image);
        s->image=cairo_image_surface_create(CAIRO_FORMAT_RGB24,size[0],size[1]);
        cairo_surface_set_device_scale(s->image,scale,scale);
    }
    if (cairo_surface_status(s->image)!=CAIRO_STATUS_SUCCESS) return FALSE;
    cairo_surface_flush(s->image);
    size_t stride=cairo_image_surface_get_stride(s->image);
    int wait=0;
    mpv_render_param params[]={
        {MPV_RENDER_PARAM_SW_SIZE,size},{MPV_RENDER_PARAM_SW_STRIDE,&stride},
        {MPV_RENDER_PARAM_SW_FORMAT,G_BYTE_ORDER==G_LITTLE_ENDIAN ? "bgr0":"0rgb"},
        {MPV_RENDER_PARAM_SW_POINTER,cairo_image_surface_get_data(s->image)},
        {MPV_RENDER_PARAM_BLOCK_FOR_TARGET_TIME,&wait},{0}
    };
    mpv_render_context_update(s->ctx);
    mpv_render_context_render(s->ctx,params);
    cairo_surface_mark_dirty(s->image);
    cairo_set_source_surface(cr,s->image,0,0);
    cairo_paint(cr);
    return TRUE;
}
static gboolean button(GtkWidget *widget, GdkEventButton *e, gpointer data) {
    Surface *s = data;
    (void)widget;
    if (e->button == 1) {
        s->input(e->type == GDK_2BUTTON_PRESS ? "fullscreen" : "press", e->x, e->y);
    }
    if (e->button == 3) s->input("settings", e->x, e->y);
    return TRUE;
}
static gboolean release(GtkWidget *widget, GdkEventButton *e, gpointer data) {
    Surface *s = data;
    (void)widget;
    if (e->button == 1) s->input("release", e->x, e->y);
    return TRUE;
}
static gboolean motion(GtkWidget *widget, GdkEventMotion *e, gpointer data) {
    Surface *s = data;
    (void)e;
    (void)widget;
    gint64 now = g_get_monotonic_time();
    if (now - s->last_move > 120000) {s->last_move = now; s->input("move", e->x, e->y);}
    return TRUE;
}
static gboolean leave(GtkWidget *widget, GdkEventCrossing *e, gpointer data) {
    Surface *s = data;
    (void)widget; (void)e;
    s->input("leave", e->x, e->y);
    return FALSE;
}
static gboolean wheel(GtkWidget *widget, GdkEventScroll *e, gpointer data) {
    Surface *s = data;
    (void)widget;
    s->input(e->direction == GDK_SCROLL_UP || e->delta_y < 0 ? "louder" : "quieter", e->x, e->y);
    return TRUE;
}
static void layout(GtkWidget *parent, GtkAllocation *allocated, gpointer data){
    Surface *s = data;
    (void)parent; (void)allocated;
    if (!gtk_widget_get_visible(s->host)) return;
    gtk_widget_size_allocate(s->host,&s->box);
    if (gtk_widget_get_realized(s->host)) gdk_window_raise(gtk_widget_get_window(s->host));
}
uintptr_t surface_new(void *window, void (*callback)(const char *, double, double)) {
    GtkWidget *content = gtk_bin_get_child(GTK_BIN(window));
    if (!content || !GTK_IS_BOX(content)) return 0;
    Surface *s = g_new0(Surface, 1);
    s->input = callback;
    s->layer = content;
    s->box=(GdkRectangle){0,0,1,1};
    s->software = g_getenv("WSL_DISTRO_NAME") != NULL ||
        !g_strcmp0(g_getenv("LIBGL_ALWAYS_SOFTWARE"),"1") ||
        !g_strcmp0(g_getenv("VIRELO_VIDEO_OUTPUT"),"software");
    if(s->software) {
        s->area=gtk_drawing_area_new();
        g_signal_connect(s->area,"draw",G_CALLBACK(paint),s);
    } else {
        s->area=gtk_gl_area_new();
        gtk_gl_area_set_auto_render(GTK_GL_AREA(s->area),FALSE);
        gtk_gl_area_set_required_version(GTK_GL_AREA(s->area),3,2);
        g_signal_connect(s->area,"render",G_CALLBACK(render),s);
    }
    gtk_widget_set_size_request(s->area, 1, 1);
    s->host = gtk_event_box_new();
    gtk_event_box_set_visible_window(GTK_EVENT_BOX(s->host),TRUE);
    gtk_container_add(GTK_CONTAINER(s->host),s->area);
    gtk_box_pack_end(GTK_BOX(content),s->host,FALSE,FALSE,0);
    g_signal_connect_after(content,"size-allocate",G_CALLBACK(layout),s);
    gtk_widget_add_events(s->area, GDK_BUTTON_PRESS_MASK|GDK_BUTTON_RELEASE_MASK|GDK_POINTER_MOTION_MASK|GDK_SCROLL_MASK|GDK_LEAVE_NOTIFY_MASK);
    g_signal_connect(s->area, "button-press-event", G_CALLBACK(button), s);
    g_signal_connect(s->area, "button-release-event", G_CALLBACK(release), s);
    g_signal_connect(s->area, "motion-notify-event", G_CALLBACK(motion), s);
    g_signal_connect(s->area, "leave-notify-event", G_CALLBACK(leave), s);
    g_signal_connect(s->area, "scroll-event", G_CALLBACK(wheel), s);

    gtk_widget_hide(s->host);

    return (uintptr_t)s;
}
bool surface_reparent(uintptr_t ptr,void *window) {
    Surface *s=(Surface *)ptr;
    GtkWidget *content=gtk_bin_get_child(GTK_BIN(window));
    if(!content||!GTK_IS_BOX(content))return false;
    if(content==s->layer)return true;
    gtk_widget_hide(s->host);
    g_signal_handlers_disconnect_by_func(s->layer,G_CALLBACK(layout),s);
    // Preserve the realized GL area (and its render context) across moves.
    gtk_widget_realize(content);
    gtk_widget_reparent(s->host,content);
    gtk_box_set_child_packing(GTK_BOX(content),s->host,FALSE,FALSE,0,GTK_PACK_END);
    s->layer=content;
    g_signal_connect_after(content,"size-allocate",G_CALLBACK(layout),s);
    return true;
}
static cairo_region_t *rounded_region(cairo_rectangle_int_t box, int radius) {
    cairo_region_t *shape = cairo_region_create_rectangle(&box);
    int r = MIN(radius, MIN(box.width, box.height) / 2);
    for (int y = 0; y < r; y++) {
        int trim = r;
        while (trim > 0 && (r-trim+1)*(r-trim+1)+(r-y)*(r-y) <= r*r) --trim;
        for (int edge = 0; edge < 4; edge++) {
            cairo_rectangle_int_t corner = {
                box.x + (edge & 1 ? box.width - trim : 0),
                box.y + (edge & 2 ? box.height - 1 - y : y),
                trim, 1
            };
            cairo_region_subtract_rectangle(shape, &corner);
        }
    }
    return shape;
}
void surface_place(uintptr_t ptr, SurfaceRect rect, const SurfaceRect *cutouts, size_t count) {
    Surface *s = (Surface *)ptr;
    if (rect.width < 2 || rect.height < 2) {gtk_widget_hide(s->host);return;}
    int scale = gtk_widget_get_scale_factor(s->layer);
    GdkRectangle box = {rect.x / scale, rect.y / scale, rect.width / scale, rect.height / scale};
    if (!gtk_widget_get_visible(s->host) || !gdk_rectangle_equal(&box, &s->box)) {
        s->box = box;
        gtk_widget_queue_resize(s->layer);
        gtk_widget_show_all(s->host);
        gtk_widget_size_allocate(s->host, &s->box);
    }
    GdkWindow *host = gtk_widget_get_window(s->host);
    // On X11 the compositor must clip the video as a native child window,
    // including when GTK would ordinarily use client-side drawing windows.
    if (host && gdk_display_supports_shapes(gdk_window_get_display(host)) &&
        !gdk_window_has_native(host)) {
        gdk_window_ensure_native(host);
    }
    cairo_region_t *shape = NULL;
    if (rect.radius > 0 || count > 0) {
        shape = rounded_region((cairo_rectangle_int_t){0, 0, box.width, box.height}, rect.radius / scale);
        for (size_t i = 0; i < count; i++) {
            SurfaceRect hole = cutouts[i];
            int left = (int)floor((double)hole.x / scale), top = (int)floor((double)hole.y / scale);
            int right = (int)ceil((double)(hole.x + hole.width) / scale);
            int bottom = (int)ceil((double)(hole.y + hole.height) / scale);
            cairo_region_t *region = rounded_region(
                (cairo_rectangle_int_t){left, top, right - left, bottom - top}, hole.radius / scale);
            cairo_region_subtract(shape, region);
            cairo_region_destroy(region);
        }
    }
    gtk_widget_shape_combine_region(s->host, shape);
    gtk_widget_input_shape_combine_region(s->host, shape);
    // A windowed drawing area has a native drawable of its own. Apply the
    // same clip there so the video cannot cover exposed WebView popovers.
    if (gtk_widget_get_realized(s->area) && gtk_widget_get_has_window(s->area)) {
        gtk_widget_shape_combine_region(s->area, shape);
        gtk_widget_input_shape_combine_region(s->area, shape);
    }
    if (shape) cairo_region_destroy(shape);
    if (host) gdk_window_raise(host);
    queue_frame(s);
}
bool surface_attach(uintptr_t ptr, uintptr_t mpv, const uintptr_t *functions) {
    (void)functions;
    Surface *s = (Surface *)ptr;
    if(s->software){
        mpv_render_param params[]={{MPV_RENDER_PARAM_API_TYPE,MPV_RENDER_API_TYPE_SW},{0}};
        if(mpv_render_context_create(&s->ctx,(mpv_handle *)mpv,params)<0)return false;
        mpv_render_context_set_update_callback(s->ctx,update,s);
        return true;
    }
    gtk_widget_realize(s->area);
    gtk_gl_area_make_current(GTK_GL_AREA(s->area));
    if (gtk_gl_area_get_error(GTK_GL_AREA(s->area))) return false;
    mpv_opengl_init_params init = {.get_proc_address = symbol};
    mpv_render_param params[] = {
        {MPV_RENDER_PARAM_API_TYPE, MPV_RENDER_API_TYPE_OPENGL},
        {MPV_RENDER_PARAM_OPENGL_INIT_PARAMS, &init}, {0}
    };
    if (mpv_render_context_create(&s->ctx, (mpv_handle *)mpv, params) < 0) return false;
    mpv_render_context_set_update_callback(s->ctx, update, s);
    return true;
}
void surface_detach(uintptr_t ptr) {
    Surface *s = (Surface *)ptr;
    if (!s->ctx) return;
    if (!s->software) gtk_gl_area_make_current(GTK_GL_AREA(s->area));
    if (s->image) {cairo_surface_destroy(s->image);s->image=NULL;}
    mpv_render_context_set_update_callback(s->ctx, NULL, NULL);
    mpv_render_context_free(s->ctx);
    s->ctx = NULL;
}
