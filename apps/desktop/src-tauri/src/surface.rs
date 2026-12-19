//! The player occupies a reserved rectangle in the client area. The webview
//! handles controls. The mini overlay alone requests a bounded RGBA preview.
use crate::Result;
use std::ffi::c_void;
use tauri::WebviewWindow;

#[derive(serde::Deserialize, Clone, Copy)]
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
}
#[cfg(windows)]
pub struct Surface {
    pub id: u32,
}
// In embedded mode mpv may return HTTRANSPARENT, leaving the parent
// surface as the mouse target. Handle only messages delivered to that HWND.
#[cfg(windows)]
static INPUT: std::sync::OnceLock<WebviewWindow> = std::sync::OnceLock::new();
#[cfg(windows)]
unsafe extern "system" fn surface_input(
    hwnd: *mut c_void,
    msg: u32,
    w: usize,
    l: isize,
    _: usize,
    _: usize,
) -> isize {
    use windows_sys::Win32::UI::{Shell::DefSubclassProc, WindowsAndMessaging::*};
    let event = match msg {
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
        Ok(Self { id: handle as u32 })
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
        Ok(())
    }
    pub fn place(&self, r: Rect) {
        use windows_sys::Win32::UI::WindowsAndMessaging::*;
        let hwnd = self.id as usize as *mut c_void;
        unsafe {
            if r.width < 2 || r.height < 2 {
                ShowWindow(hwnd, SW_HIDE);
            } else {
                // CSS cannot clip the native child HWND. Windows owns the
                // region after a successful call, including on replacement.
                use windows_sys::Win32::Graphics::Gdi::{
                    CreateRoundRectRgn, DeleteObject, SetWindowRgn,
                };
                let d = (r.radius * 2).min(r.width).min(r.height);
                let region = if d > 0 {
                    CreateRoundRectRgn(0, 0, r.width + 1, r.height + 1, d, d)
                } else {
                    std::ptr::null_mut()
                };
                if SetWindowRgn(hwnd, region, 1) == 0 && !region.is_null() {
                    DeleteObject(region);
                }
                SetWindowPos(
                    hwnd,
                    HWND_TOP,
                    r.x,
                    r.y,
                    r.width,
                    r.height,
                    SWP_NOACTIVATE | SWP_SHOWWINDOW,
                );
            }
        }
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
    fn surface_new(window: *mut c_void, callback: extern "C" fn(*const std::ffi::c_char)) -> usize;
    fn surface_place(id: usize, x: i32, y: i32, w: i32, h: i32, radius: i32);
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
        extern "C" fn input(event: *const std::ffi::c_char) {
            let value = unsafe { std::ffi::CStr::from_ptr(event) }.to_string_lossy();
            if let Some(main) = MAIN.get() {
                let _ = main.emit("native-input", &*value);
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
    pub fn place(&self, r: Rect) {
        let id = self.id;
        let _ = self.win.run_on_main_thread(move || unsafe {
            surface_place(id, r.x, r.y, r.width, r.height, r.radius)
        });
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
