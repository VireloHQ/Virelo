#ifndef VIRELO_SURFACE_H
#define VIRELO_SURFACE_H

// Matches the repr(C) Rect in surface.rs. Cutouts are local to the video.
typedef struct {
    int x, y, width, height, radius;
} SurfaceRect;

#endif
