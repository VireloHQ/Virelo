// Use a native Retina drawable in the same NSWindow. Cocoa, not JavaScript,
// composites the video. All NSView and OpenGL work stays on the main queue.
#import <Cocoa/Cocoa.h>
#import <QuartzCore/QuartzCore.h>
#import <OpenGL/gl3.h>
#include <mpv/client.h>
#include <mpv/render_gl.h>
#include <dlfcn.h>
#include <stdatomic.h>
#include <stdbool.h>
#include "renderer.h"
#include "surface.h"

@interface VireloSurface : NSOpenGLView {
@public
    mpv_render_context *context;
    void (*input)(const char *, double, double);
    atomic_bool pending;
    NSTrackingArea *tracking;
    NSTimeInterval lastMotion;
    NSArray<NSValue *> *inputCutouts;
}
@end
@implementation VireloSurface
- (BOOL)isOpaque {return YES;}
- (BOOL)acceptsFirstResponder {return NO;}
- (BOOL)acceptsFirstMouse:(NSEvent *)event {(void)event; return YES;}
- (NSView *)hitTest:(NSPoint)point {
    NSPoint local = [self convertPoint:point fromView:self.superview];
    for (NSValue *value in inputCutouts) {
        if (NSPointInRect(local, value.rectValue)) return nil;
    }
    return [super hitTest:point];
}
- (void)sendPointer:(const char *)kind event:(NSEvent *)event {
    NSPoint point = [self convertPoint:event.locationInWindow fromView:nil];
    input(kind, point.x, self.isFlipped ? point.y : NSHeight(self.bounds) - point.y);
}
- (void)mouseDown:(NSEvent *)event {
    [self sendPointer:(event.clickCount == 2 ? "fullscreen" : "press") event:event];
}
- (void)mouseUp:(NSEvent *)event {[self sendPointer:"release" event:event];}
- (void)rightMouseDown:(NSEvent *)event {input("settings", 0, 0);}
- (void)scrollWheel:(NSEvent *)event {
    if (fabs(event.scrollingDeltaY)>0.1) input(event.scrollingDeltaY>0 ? "louder" : "quieter", 0, 0);
}
- (void)updateTrackingAreas {
    if(tracking) [self removeTrackingArea:tracking];
    tracking=[[NSTrackingArea alloc] initWithRect:NSZeroRect options:NSTrackingMouseMoved|NSTrackingMouseEnteredAndExited|NSTrackingActiveAlways|NSTrackingInVisibleRect owner:self userInfo:nil];
    [self addTrackingArea:tracking];
    [super updateTrackingAreas];
}
- (void)mouseExited:(NSEvent *)event { (void)event; input("leave", 0, 0); }
- (void)mouseMoved:(NSEvent *)event {
    if (event.timestamp-lastMotion>0.12) {lastMotion=event.timestamp;input("move", 0, 0);}
}
- (void)drawRect:(NSRect)dirty {
    [self.openGLContext makeCurrentContext];
    NSSize size = [self convertRectToBacking:self.bounds].size;
    if (!context) {glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);}
    else{
        GLint buffer;
        glGetIntegerv(GL_FRAMEBUFFER_BINDING, &buffer);
        mpv_opengl_fbo fbo={buffer,(int)size.width,(int)size.height,0};
        int flip=1, wait=0;
        mpv_render_param params[]={{MPV_RENDER_PARAM_OPENGL_FBO,&fbo},
            {MPV_RENDER_PARAM_FLIP_Y,&flip},{MPV_RENDER_PARAM_BLOCK_FOR_TARGET_TIME,&wait},{0}};
        mpv_render_context_update(context);
        mpv_render_context_render(context,params);
    }
    [self.openGLContext flushBuffer];
}
@end
static void *symbol(void *unused,const char *name) {return dlsym(RTLD_DEFAULT,name);}
static void update(void *data) {
    VireloSurface *view=(__bridge VireloSurface *)data;
    if (atomic_exchange(&view->pending,true)) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        atomic_store(&view->pending,false);
        if (view->context && !view.hidden) [view setNeedsDisplay:YES];
    });
}
uintptr_t surface_new(void *window, void (*callback)(const char *, double, double)){
    NSWindow *host=(__bridge NSWindow *)window;
    NSOpenGLPixelFormatAttribute attrs[]={NSOpenGLPFAOpenGLProfile, NSOpenGLProfileVersion3_2Core,
        NSOpenGLPFAAccelerated,NSOpenGLPFADoubleBuffer,NSOpenGLPFAColorSize,24,0};
    NSOpenGLPixelFormat *format=[[NSOpenGLPixelFormat alloc] initWithAttributes:attrs];
    VireloSurface *view=[[VireloSurface alloc] initWithFrame:NSMakeRect(0,0,1,1) pixelFormat:format];
    if (!view) return 0;
    view.wantsLayer=YES;
    view.wantsBestResolutionOpenGLSurface=YES;
    view.hidden=YES;
    view->input=callback;
    [host.contentView addSubview:view positioned:NSWindowAbove relativeTo:nil];
    return (uintptr_t)(__bridge_retained void *)view;
}
bool surface_reparent(uintptr_t ptr,void *window) {
    NSWindow *host=(__bridge NSWindow *)window;
    VireloSurface *view=(__bridge VireloSurface *)(void *)ptr;
    if(!host.contentView)return false;
    view.hidden=YES;
    [view removeFromSuperview];
    [host.contentView addSubview:view positioned:NSWindowAbove relativeTo:nil];
    [view.openGLContext update];
    return true;
}
static void apply_cutouts(VireloSurface *view, SurfaceRect rect, const SurfaceRect *cutouts, size_t count) {
    view->inputCutouts = nil;
    if (count == 0) {
        view.layer.mask = nil;
        return;
    }
    // Only the alpha mask is rasterized, and only when the menu geometry
    // changes. The OpenGL video remains on the native drawable.
    CGContextRef mask = CGBitmapContextCreate(NULL, rect.width, rect.height, 8, 0, NULL, kCGImageAlphaOnly);
    if (!mask) {
        view.layer.mask = nil;
        return;
    }
    CGContextFillRect(mask, CGRectMake(0, 0, rect.width, rect.height));
    CGContextSetBlendMode(mask, kCGBlendModeClear);
    CGFloat scale = view.window.backingScaleFactor;
    NSMutableArray<NSValue *> *input = [NSMutableArray arrayWithCapacity:count];
    for (size_t i = 0; i < count; ++i) {
        SurfaceRect hole = cutouts[i];
        CGRect box = CGRectMake(hole.x, rect.height - hole.y - hole.height, hole.width, hole.height);
        CGFloat radius = MIN(hole.radius, MIN(hole.width, hole.height) / 2.0);
        CGPathRef path = CGPathCreateWithRoundedRect(box, radius, radius, NULL);
        CGContextAddPath(mask, path);
        CGContextFillPath(mask);
        CGPathRelease(path);
        CGFloat y = view.isFlipped ? hole.y : CGRectGetMinY(box);
        [input addObject:[NSValue valueWithRect:NSMakeRect(hole.x / scale, y / scale,
            hole.width / scale, hole.height / scale)]];
    }
    CGImageRef image = CGBitmapContextCreateImage(mask);
    CGContextRelease(mask);
    if (!image) {
        view.layer.mask = nil;
        return;
    }
    CALayer *layer = [CALayer layer];
    layer.frame = view.layer.bounds;
    layer.contents = (__bridge id)image;
    CGImageRelease(image);
    view.layer.mask = layer;
    view->inputCutouts = input;
}
void surface_place(uintptr_t ptr, SurfaceRect rect, const SurfaceRect *cutouts, size_t count){
    VireloSurface *view=(__bridge VireloSurface *)(void *)ptr;
    if(rect.width<2||rect.height<2){view.hidden=YES;return;}
    NSView *parent=view.superview;
    NSRect box=[parent convertRectFromBacking:NSMakeRect(rect.x,rect.y,rect.width,rect.height)];
    if(!parent.isFlipped) box.origin.y=NSHeight(parent.bounds)-NSMaxY(box);
    BOOL resized = !NSEqualRects(view.frame, box) || view.hidden;
    if (resized) view.frame=box;
    BOOL hadCutouts = view->inputCutouts.count > 0;
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    view.layer.cornerRadius=rect.radius/view.window.backingScaleFactor;
    view.layer.masksToBounds=rect.radius>0;
    apply_cutouts(view, rect, cutouts, count);
    [CATransaction commit];
    view.hidden=NO;
    if (resized) [view.openGLContext update];
    if (resized || hadCutouts) [view setNeedsDisplay:YES];
}
bool surface_attach(uintptr_t ptr,uintptr_t mpv,const uintptr_t *functions) {
    load_renderer(functions);
    VireloSurface *view=(__bridge VireloSurface *)(void *)ptr;
    [view.openGLContext makeCurrentContext];
    mpv_opengl_init_params init={.get_proc_address=symbol};
    mpv_render_param params[]={{MPV_RENDER_PARAM_API_TYPE,MPV_RENDER_API_TYPE_OPENGL},
        {MPV_RENDER_PARAM_OPENGL_INIT_PARAMS,&init},{0}};
    if(mpv_render_context_create(&view->context,(mpv_handle *)mpv,params)<0)return false;
    mpv_render_context_set_update_callback(view->context,update,(__bridge void *)view);
    return true;
}
void surface_detach(uintptr_t ptr) {
    VireloSurface *view=(__bridge VireloSurface *)(void *)ptr;
    if(!view->context)return;
    [view.openGLContext makeCurrentContext];
    mpv_render_context_set_update_callback(view->context,NULL,NULL);
    mpv_render_context_free(view->context);
    view->context=NULL;
}
