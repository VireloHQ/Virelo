//! Reuse the existing decoder and move its native view to the PiP window.
//! Only this local window can send the four fixed PiP button actions.
use crate::{surface::Rect, App, Result};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

#[derive(Default)]
pub struct Pip {
    active: AtomicBool,
}
impl Pip {
    pub fn active(&self) -> bool {
        self.active.load(Ordering::Acquire)
    }
}

pub fn resize(win: &WebviewWindow) {
    let app = win.state::<App>();
    if !app.pip.active() {
        return;
    }
    if let (Ok(size), Ok(scale)) = (win.inner_size(), win.scale_factor()) {
        let inset = (4. * scale).round() as i32;
        let bar = (38. * scale).round() as i32;
        let _ = app.player.surface.place(
            Rect {
                x: inset,
                y: bar,
                width: size.width as i32 - inset * 2,
                height: size.height as i32 - bar - inset,
                radius: (9. * scale) as i32,
            },
            Vec::new(),
        );
    }
}

// Must run on the GUI thread for GTK, AppKit and Win32.
fn attach(handle: &AppHandle, active: bool) -> Result<()> {
    let app = handle.state::<App>();
    if app.pip.active() == active {
        return Ok(());
    }
    let main = handle.get_webview_window("main").ok_or("surface")?;
    let pip = handle.get_webview_window("pip").ok_or("surface")?;
    if active {
        pip.show().map_err(|_| "surface")?;
        if let Err(e) = app.player.surface.reparent(&pip) {
            let _ = pip.hide();
            return Err(e);
        }
        app.pip.active.store(true, Ordering::Release);
        resize(&pip);
    } else {
        app.player.surface.reparent(&main)?;
        app.pip.active.store(false, Ordering::Release);
        let _ = pip.hide();
        if !app.viewer.playing() || main.is_visible().unwrap_or(false) {
            let _ = main.unminimize();
            let _ = main.set_focus();
        }
        let _ = main.emit_to("main", "pip-restored", ());
    }
    Ok(())
}

pub fn restore(handle: &AppHandle) {
    let _ = attach(handle, false);
}

#[tauri::command]
pub async fn picture_in_picture(win: WebviewWindow, active: bool, portrait: bool) -> Result<()> {
    let app = win.app_handle().clone();
    if active && app.get_webview_window("pip").is_none() {
        let (w, h) = if portrait { (284., 532.) } else { (408., 267.) };
        let builder = WebviewWindowBuilder::new(&app, "pip", WebviewUrl::App("pip.html".into()))
            .title("Virelo · PiP")
            .inner_size(w, h)
            .min_inner_size(236., 165.)
            .decorations(false)
            .always_on_top(true)
            .visible(false)
            .skip_taskbar(true)
            .on_navigation(|url| url.path() == "/pip.html");
        #[cfg(all(windows, debug_assertions))]
        let builder = if std::env::var_os("VIRELO_TEST_PROFILE").is_some() {
            builder.additional_browser_args("--remote-debugging-port=0 --mute-audio --lang=en-US")
        } else {
            builder
        };
        let pip = builder.build().map_err(|_| "surface")?;
        if let Ok(Some(monitor)) = win.current_monitor() {
            let area = monitor.work_area();
            let scale = monitor.scale_factor();
            let _ = pip.set_position(tauri::PhysicalPosition::new(
                area.position.x + (area.size.width as i32 - ((w + 24.) * scale) as i32).max(0),
                area.position.y + (area.size.height as i32 - ((h + 24.) * scale) as i32).max(0),
            ));
        }
    }
    let (tx, rx) = std::sync::mpsc::channel();
    win.run_on_main_thread(move || {
        let _ = tx.send(attach(&app, active));
    })
    .map_err(|_| "surface")?;
    tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|_| "surface")?)
        .await
        .map_err(|_| "surface")?
}
#[tauri::command]
pub fn pip_action(win: tauri::Window, action: String) -> Result<()> {
    if win.label() != "pip" {
        return Err("access-denied".into());
    }
    match action.as_str() {
        "drag" => win.start_dragging().map_err(|_| "surface".into()),
        "resize" => win
            .start_resize_dragging(tauri_runtime::ResizeDirection::SouthEast)
            .map_err(|_| "surface".into()),
        "restore" | "toggle" | "close" | "mute" => win
            .emit_to("main", "pip-action", action)
            .map_err(|_| "surface".into()),
        _ => Err("invalid-action".into()),
    }
}
#[tauri::command]
pub fn pip_state(win: WebviewWindow, paused: bool, muted: bool) -> Result<()> {
    if let Some(pip) = win.get_webview_window("pip") {
        pip.eval(format!("window.renderPip?.({paused},{muted})"))
            .map_err(|_| "surface")?;
    }
    Ok(())
}
