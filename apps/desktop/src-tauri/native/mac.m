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

@interface VireloSurface : NSOpenGLView {
@public
    mpv_render_context *context;
    void (*input)(const char *);
    atomic_bool pending;
    NSTrackingArea *tracking;
    NSTimeInterval lastMotion;
}
@end
@implementation VireloSurface
- (BOOL)isOpaque {return YES;}
- (BOOL)acceptsFirstResponder {return NO;}
- (void)mouseDown:(NSEvent *)event {input(event.clickCount==2 ? "fullscreen" : "toggle");}
- (void)rightMouseDown:(NSEvent *)event {input("settings");}
- (void)scrollWheel:(NSEvent *)event {
    if (fabs(event.scrollingDeltaY)>0.1) input(event.scrollingDeltaY>0 ? "louder" : "quieter");
}
- (void)updateTrackingAreas {
    if(tracking) [self removeTrackingArea:tracking];
    tracking=[[NSTrackingArea alloc] initWithRect:NSZeroRect options:NSTrackingMouseMoved|NSTrackingActiveInKeyWindow|NSTrackingInVisibleRect owner:self userInfo:nil];
    [self addTrackingArea:tracking];
    [super updateTrackingAreas];
}
- (void)mouseMoved:(NSEvent *)event {
    if (event.timestamp-lastMotion>0.12) {lastMotion=event.timestamp;input("move");}
}
- (void)drawRect:(NSRect)dirty {
    [self.openGLContext makeCurrentContext];
    NSSize size = [self convertRectToBacking:self.bounds].size;
    if (!context) {glClearColor(0,0,0,1);glClear(GL_COLOR_BUFFER_BIT);}
    else{
        mpv_opengl_fbo fbo={0,(int)size.width,(int)size.height,0};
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
uintptr_t surface_new(void *window, void (*callback)(const char *)){
    NSWindow *host=(__bridge NSWindow *)window;
    NSOpenGLPixelFormatAttribute attrs[]={NSOpenGLPFAOpenGLProfile, NSOpenGLProfileVersion3_2Core,
        NSOpenGLPFAAccelerated,NSOpenGLPFADoubleBuffer,NSOpenGLPFAColorSize,24,0};
    NSOpenGLPixelFormat *format=[[NSOpenGLPixelFormat alloc] initWithAttributes:attrs];
    VireloSurface *view=[[VireloSurface alloc] initWithFrame:NSMakeRect(0,0,1,1) pixelFormat:format];
    if (!view) return 0;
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
void surface_place(uintptr_t ptr,int x,int y,int w,int h,int radius){
    VireloSurface *view=(__bridge VireloSurface *)(void *)ptr;
    if(w<2||h<2){view.hidden=YES;return;}
    NSView *parent=view.superview;
    NSRect box=[parent convertRectFromBacking:NSMakeRect(x,y,w,h)];
    if(!parent.isFlipped) box.origin.y=NSHeight(parent.bounds)-NSMaxY(box);
    view.frame=box;
    view.layer.cornerRadius=radius/view.window.backingScaleFactor;
    view.layer.masksToBounds=radius>0;
    view.hidden=NO;
    [view.openGLContext update];
    [view setNeedsDisplay:YES];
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
