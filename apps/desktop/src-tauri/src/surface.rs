//! The player occupies a reserved rectangle in the client area. The webview
//! handles controls. Popovers subtract their shape from the native surface.
use crate::Result;
use std::ffi::c_void;
use tauri::WebviewWindow;

#[repr(C)]
#[derive(serde::Deserialize, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    #[serde(default)]
    pub radius: i32,
}

impl Rect {
    pub fn constrain(self, w: u32, h: u32) -> Self {
        let x = self.x.clamp(0, w as i32);
        let y = self.y.clamp(0, h as i32);
        Self {
            x,
            y,
            width: self.width.clamp(0, w as i32 - x),
            height: self.height.clamp(0, h as i32 - y),
            radius: self.radius.clamp(0, 128),
        }
    }

    pub fn cutouts(self, candidates: Vec<Self>) -> Vec<Self> {
        // Keep the original corners at the video edge and bound offscreen
        // coordinates before handing them to the platform drawing APIs.
        candidates
            .into_iter()
            .take(16)
            .filter(|r| {
                r.width > 0
                    && r.height > 0
                    && r.x < self.width
                    && r.y < self.height
                    && r.x.saturating_add(r.width) > 0
                    && r.y.saturating_add(r.height) > 0
            })
            .map(|r| {
                let x = r.x.max(-4096);
                let y = r.y.max(-4096);
                Self {
                    x,
                    y,
                    width: r
                        .x
                        .saturating_add(r.width)
                        .min(self.width.saturating_add(4096))
                        - x,
                    height: r
                        .y
                        .saturating_add(r.height)
                        .min(self.height.saturating_add(4096))
                        - y,
                    radius: r.radius.clamp(0, 128),
                }
            })
            .collect()
    }
}
#[cfg(windows)]
pub struct Surface {
    pub id: u32,
    bounds: std::sync::Mutex<Option<(Rect, Vec<Rect>)>>,
}
// In embedded mode mpv may return HTTRANSPARENT, leaving the parent
// surface as the mouse target. Handle only messages delivered to that HWND.
#[cfg(windows)]
static INPUT: std::sync::OnceLock<WebviewWindow> = std::sync::OnceLock::new();
#[cfg(windows)]
static CURSOR_HIDDEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
#[cfg(windows)]
unsafe extern "system" fn surface_input(
    hwnd: *mut c_void,
    msg: u32,
    w: usize,
    l: isize,
    _: usize,
    _: usize,
) -> isize {
    use std::sync::atomic::{AtomicBool, Ordering};
    use windows_sys::Win32::UI::Controls::WM_MOUSELEAVE;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT,
    };
    use windows_sys::Win32::UI::{Shell::DefSubclassProc, WindowsAndMessaging::*};
    static TRACKING: AtomicBool = AtomicBool::new(false);
    if let Some(win) = INPUT.get() {
        if matches!(msg, WM_LBUTTONDOWN | WM_LBUTTONUP)
            && crate::pip::surface_button(
                win,
                msg == WM_LBUTTONDOWN,
                (l as i16) as f64,
                ((l >> 16) as i16) as f64,
            )
        {
            return 0;
        }
        let pip_event = match msg {
            WM_MOUSEMOVE => Some("move"),
            WM_MOUSELEAVE => {
                TRACKING.store(false, Ordering::Relaxed);
                Some("leave")
            }
            WM_RBUTTONUP => Some("settings"),
            _ => None,
        };
        if pip_event.is_some_and(|event| crate::pip::surface_input(win, event)) {
            if msg == WM_MOUSEMOVE && !TRACKING.swap(true, Ordering::Relaxed) {
                let mut request = TRACKMOUSEEVENT {
                    cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32,
                    dwFlags: TME_LEAVE,
                    hwndTrack: hwnd,
                    dwHoverTime: 0,
                };
                if TrackMouseEvent(&mut request) == 0 {
                    TRACKING.store(false, Ordering::Relaxed);
                }
            }
            return 0;
        }
    }
    let event = match msg {
        WM_SETCURSOR if CURSOR_HIDDEN.load(Ordering::Relaxed) => {
            SetCursor(std::ptr::null_mut());
            return 1;
        }
        WM_NCHITTEST => return HTCLIENT as isize,
        WM_LBUTTONUP => "toggle",
        WM_RBUTTONUP => {
            if let Some(win) = INPUT.get() {
                let _ = win.emit_to(
                    "main",
                    "surface-context",
                    [(l as i16) as i32, ((l >> 16) as i16) as i32],
                );
            }
            return 0;
        }
        WM_MOUSEWHEEL if ((w >> 16) as i16) > 0 => "louder",
        WM_MOUSEWHEEL if ((w >> 16) as i16) < 0 => "quieter",
        WM_MOUSEMOVE => {
            static LAST: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
            let now = crate::library::now();
            if now - LAST.load(std::sync::atomic::Ordering::Relaxed) < 60 {
                return 0;
            }
            LAST.store(now, std::sync::atomic::Ordering::Relaxed);
            "move"
        }
        _ => return DefSubclassProc(hwnd, msg, w, l),
    };
    use tauri::Emitter;
    if let Some(win) = INPUT.get() {
        let _ = win.emit_to("main", "native-input", event);
    }
    0
}
#[cfg(windows)]
impl Surface {
    pub fn set_cursor_hidden(&self, hidden: bool) -> bool {
        use std::sync::atomic::Ordering;
        use windows_sys::Win32::{Foundation::POINT, UI::WindowsAndMessaging::*};
        if CURSOR_HIDDEN.swap(hidden, Ordering::Relaxed) == hidden {
            return false;
        }
        unsafe {
            let hwnd = self.id as usize as *mut c_void;
            let mut point = POINT { x: 0, y: 0 };
            if GetCursorPos(&mut point) != 0 {
                let hovered = WindowFromPoint(point);
                if hovered == hwnd || IsChild(hwnd, hovered) != 0 {
                    let cursor = if hidden {
                        std::ptr::null_mut()
                    } else {
                        LoadCursorW(std::ptr::null_mut(), IDC_ARROW)
                    };
                    SetCursor(cursor);
                }
            }
        }
        true
    }
    pub fn new(win: &WebviewWindow) -> Result<Self> {
        use windows_sys::Win32::{
            System::LibraryLoader::GetModuleHandleW, UI::WindowsAndMessaging::*,
        };
        let parent = win.hwnd().map_err(|_| "surface")?.0;
        let handle = unsafe {
            CreateWindowExW(
                WS_EX_NOPARENTNOTIFY,
                windows_sys::w!("STATIC"),
                std::ptr::null(),
                WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
                0,
                0,
                1,
                1,
                parent,
                std::ptr::null_mut(),
                GetModuleHandleW(std::ptr::null()),
                std::ptr::null(),
            )
        };
        if handle.is_null() {
            return Err("surface".into());
        }
        let _ = INPUT.set(win.clone());
        if unsafe {
            windows_sys::Win32::UI::Shell::SetWindowSubclass(handle, Some(surface_input), 1, 0)
        } == 0
        {
            return Err("surface".into());
        }
        // libmpv wid expects the unsigned low 32 bits of the HWND.
        Ok(Self {
            id: handle as u32,
            bounds: std::sync::Mutex::new(None),
        })
    }
    pub fn reparent(&self, win: &WebviewWindow) -> Result<()> {
        use windows_sys::Win32::UI::WindowsAndMessaging::{SetParent, ShowWindow, SW_HIDE};
        let hwnd = self.id as usize as *mut c_void;
        let parent = win.hwnd().map_err(|_| "surface")?.0;
        unsafe {
            ShowWindow(hwnd, SW_HIDE);
            if SetParent(hwnd, parent).is_null() {
                return Err("surface".into());
            }
        }
        if let Ok(mut bounds) = self.bounds.lock() {
            *bounds = None;
        }
        Ok(())
    }
    // Called on the GUI thread, including when the PiP window is resized.
    pub fn place(&self, r: Rect, cutouts: Vec<Rect>) -> Result<()> {
        use windows_sys::Win32::UI::WindowsAndMessaging::*;
        let hwnd = self.id as usize as *mut c_void;
        let previous = self.bounds.lock().map_err(|_| "surface")?.take();
        let moved = previous.as_ref().map(|(rect, _)| *rect) != Some(r);
        let holes = previous.as_ref().map(|(_, holes)| holes.as_slice()).unwrap_or_default();
        if !moved && holes == cutouts {
            *self.bounds.lock().map_err(|_| "surface")? = previous;
            return Ok(());
        }
        unsafe {
            if r.width < 2 || r.height < 2 {
                if moved {
                    ShowWindow(hwnd, SW_HIDE);
                }
            } else {
                // CSS cannot clip the native child HWND. Windows owns the
                // region after a successful call, including on replacement.
                use windows_sys::Win32::Graphics::Gdi::{
                    CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, SetWindowRgn,
                    RGN_DIFF,
                };
                let d = (r.radius * 2).min(r.width).min(r.height);
                let region = if d > 0 {
                    CreateRoundRectRgn(0, 0, r.width + 1, r.height + 1, d, d)
                } else if !cutouts.is_empty() {
                    CreateRectRgn(0, 0, r.width, r.height)
                } else {
                    std::ptr::null_mut()
                };
                if !region.is_null() {
                    for cutout in &cutouts {
                        let diameter = (cutout.radius * 2).min(cutout.width).min(cutout.height);
                        let right = cutout.x + cutout.width;
                        let bottom = cutout.y + cutout.height;
                        let hole = if diameter > 0 {
                            CreateRoundRectRgn(
                                cutout.x, cutout.y, right, bottom, diameter, diameter,
                            )
                        } else {
                            CreateRectRgn(cutout.x, cutout.y, right, bottom)
                        };
                        if !hole.is_null() {
                            CombineRgn(region, region, hole, RGN_DIFF);
                            DeleteObject(hole);
                        }
                    }
                }
                if SetWindowRgn(hwnd, region, 1) == 0 {
                    if !region.is_null() {
                        DeleteObject(region);
                    }
                    return Err("surface".into());
                }
                // Removing a hole exposes pixels of mpv's child HWND. Invalidate
                // the child too, even when playback is paused and no resize follows.
                if !holes.is_empty() && holes != cutouts {
                    use windows_sys::Win32::Graphics::Gdi::{
                        RedrawWindow, RDW_ALLCHILDREN, RDW_INVALIDATE, RDW_NOERASE,
                    };
                    RedrawWindow(
                        hwnd,
                        std::ptr::null(),
                        std::ptr::null_mut(),
                        RDW_ALLCHILDREN | RDW_INVALIDATE | RDW_NOERASE,
                    );
                }
                if moved
                    && SetWindowPos(
                        hwnd,
                        HWND_TOP,
                        r.x,
                        r.y,
                        r.width,
                        r.height,
                        SWP_NOACTIVATE | SWP_SHOWWINDOW,
                    ) == 0
                {
                    return Err("surface".into());
                }
            }
        }
        *self.bounds.lock().map_err(|_| "surface")? = Some((r, cutouts));
        Ok(())
    }
    pub fn attach(&self, _: *mut c_void, _: &libloading::Library) -> Result<()> {
        Ok(())
    }
    pub fn detach(&self) {}
}

#[cfg(not(windows))]
pub struct Surface {
    id: usize,
    win: WebviewWindow,
}
#[cfg(not(windows))]
extern "C" {
    fn surface_new(
        window: *mut c_void,
        callback: extern "C" fn(*const std::ffi::c_char, f64, f64),
    ) -> usize;
    fn surface_place(id: usize, rect: Rect, cutouts: *const Rect, count: usize);
    fn surface_reparent(id: usize, window: *mut c_void) -> bool;
    fn surface_attach(id: usize, mpv: usize, functions: *const usize) -> bool;
    fn surface_detach(id: usize);
}
#[cfg(not(windows))]
impl Surface {
    pub fn new(win: &WebviewWindow) -> Result<Self> {
        use tauri::Emitter;
        static MAIN: std::sync::OnceLock<WebviewWindow> = std::sync::OnceLock::new();
        let _ = MAIN.set(win.clone());
        extern "C" fn input(event: *const std::ffi::c_char, x: f64, y: f64) {
            let value = unsafe { std::ffi::CStr::from_ptr(event) }.to_string_lossy();
            if let Some(main) = MAIN.get() {
                if matches!(&*value, "press" | "release") {
                    if !crate::pip::surface_button(main, value == "press", x, y) && value == "press"
                    {
                        let _ = main.emit("native-input", "toggle");
                    }
                } else if !crate::pip::surface_input(main, &value) && value != "leave" {
                    let _ = main.emit("native-input", &*value);
                }
            }
        }
        #[cfg(target_os = "linux")]
        let parent = {
            use gtk::glib::object::ObjectType;
            win.gtk_window().map_err(|_| "surface")?.as_ptr().cast()
        };
        #[cfg(target_os = "macos")]
        let parent = win.ns_window().map_err(|_| "surface")?;
        let id = unsafe { surface_new(parent, input) };
        if id == 0 {
            return Err("surface".into());
        }
        Ok(Self {
            id,
            win: win.clone(),
        })
    }
    // Called on the GUI thread, including when the PiP window is resized.
    pub fn place(&self, r: Rect, cutouts: Vec<Rect>) -> Result<()> {
        #[cfg(all(target_os = "linux", debug_assertions))]
        if !cutouts.is_empty() && std::env::var_os("VIRELO_TEST_PROFILE").is_some() {
            let bounds: Vec<_> = cutouts
                .iter()
                .map(|p| (p.x, p.y, p.width, p.height))
                .collect();
            eprintln!(
                "Native surface ({}, {}, {}, {}) exposes popovers {bounds:?}",
                r.x, r.y, r.width, r.height
            );
        }
        unsafe { surface_place(self.id, r, cutouts.as_ptr(), cutouts.len()) };
        Ok(())
    }
    pub fn reparent(&self, win: &WebviewWindow) -> Result<()> {
        #[cfg(target_os = "linux")]
        let parent = {
            use gtk::glib::object::ObjectType;
            win.gtk_window().map_err(|_| "surface")?.as_ptr().cast()
        };
        #[cfg(target_os = "macos")]
        let parent = win.ns_window().map_err(|_| "surface")?;
        if unsafe { surface_reparent(self.id, parent) } {
            Ok(())
        } else {
            Err("surface".into())
        }
    }
    pub fn attach(&self, p: *mut c_void, lib: &libloading::Library) -> Result<()> {
        // Both the render API and the client handle must use the same library.
        let mut symbols = [0usize; 5];
        for (slot, name) in symbols.iter_mut().zip([
            "mpv_render_context_create",
            "mpv_render_context_update",
            "mpv_render_context_render",
            "mpv_render_context_set_update_callback",
            "mpv_render_context_free",
        ]) {
            *slot = unsafe {
                *lib.get::<*mut c_void>(name.as_bytes())
                    .map_err(|_| "engine-version")?
            } as usize;
        }
        let (tx, rx) = std::sync::mpsc::channel();
        let id = self.id;
        let mpv = p as usize;
        self.win
            .run_on_main_thread(move || {
                let _ = tx.send(unsafe { surface_attach(id, mpv, symbols.as_ptr()) });
            })
            .map_err(|_| "surface")?;
        if rx.recv().unwrap_or(false) {
            Ok(())
        } else {
            Err("surface".into())
        }
    }
    pub fn detach(&self) {
        let (tx, rx) = std::sync::mpsc::channel();
        let id = self.id;
        if self
            .win
            .run_on_main_thread(move || {
                unsafe { surface_detach(id) };
                let _ = tx.send(());
            })
            .is_ok()
        {
            let _ = rx.recv();
        }
    }
}
