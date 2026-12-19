//! The player occupies a reserved rectangle in the client area. The webview
//! handles controls. Decoded frames never cross the JS bridge.
use crate::Result;
use std::ffi::c_void;
use tauri::WebviewWindow;

#[derive(serde::Deserialize, Clone, Copy)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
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
        }
    }
}
#[cfg(windows)]
pub struct Surface {
    pub id: u32,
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
        // libmpv wid expects the unsigned low 32 bits of the HWND.
        Ok(Self { id: handle as u32 })
    }
    pub fn place(&self, r: Rect) {
        use windows_sys::Win32::UI::WindowsAndMessaging::*;
        let hwnd = self.id as usize as *mut c_void;
        unsafe {
            if r.width < 2 || r.height < 2 {
                ShowWindow(hwnd, SW_HIDE);
            } else {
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
    fn surface_place(id: usize, x: i32, y: i32, w: i32, h: i32);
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
        let _ = self
            .win
            .run_on_main_thread(move || unsafe { surface_place(id, r.x, r.y, r.width, r.height) });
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
