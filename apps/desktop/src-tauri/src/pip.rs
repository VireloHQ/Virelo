//! Reuse the existing decoder and move its native view to the PiP window.
//! The native video covers the window, with cutouts for controls on hover.
use crate::{player::Action, surface::Rect, App, Result};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

#[derive(Default)]
pub struct Pip {
    active: AtomicBool,
    native_hover: AtomicBool,
    controls: AtomicBool,
    paused: AtomicBool,
    ratio: Mutex<Option<f64>>,
    pressed: Mutex<Option<&'static str>>,
}
impl Pip {
    pub fn active(&self) -> bool {
        self.active.load(Ordering::Acquire)
    }
}

fn buttons(w: i32, h: i32) -> [(&'static str, i32, i32); 3] {
    [
        ("restore", 8, 8),
        ("close", w - 40, 8),
        ("toggle", (w - 32) / 2, h - 40),
    ]
}

fn overlay(win: &WebviewWindow, app: &App) {
    if !app.pip.active() || !app.pip.controls.load(Ordering::Acquire) {
        let _ = app.player.send(Action::PipOverlay(0, 0, None));
        return;
    }
    let (Ok(size), Ok(scale)) = (win.inner_size(), win.scale_factor()) else {
        return;
    };
    let w = (size.width as f64 / scale).round() as i32;
    let h = (size.height as f64 / scale).round() as i32;
    let mut drawing = Vec::with_capacity(3);
    for (name, x, y) in buttons(w, h) {
        let shape = match name {
            "restore" => "m 10 1 l 17 1 17 8 15 8 15 4 10 9 9 8 14 3 10 3 m 1 10 l 3 10 3 14 8 9 9 10 4 15 8 15 8 17 1 17",
            "close" => "m 3 2 l 9 8 15 2 16 3 10 9 16 15 15 16 9 10 3 16 2 15 8 9 2 3",
            _ if app.pip.paused.load(Ordering::Acquire) => "m 4 1 l 17 9 4 17",
            _ => "m 4 2 l 7 2 7 16 4 16 m 11 2 l 14 2 14 16 11 16",
        };
        drawing.push(format!(
            r"{{\an7\pos({},{})\p1\1c&HFFFFFF&\3c&H181818&\4c&H181818&\bord0.55\shad0.6}}{}",
            x + 7,
            y + 7,
            shape
        ));
    }
    let _ = app
        .player
        .send(Action::PipOverlay(w, h, Some(drawing.join("\n"))));
}

// Native pointer events provide client coordinates before the video view
// consumes the click. Only the three visible hit areas can run actions.
pub fn surface_button(main: &WebviewWindow, pressed: bool, x: f64, y: f64) -> bool {
    let Some(app) = main.try_state::<App>() else {
        return false;
    };
    if !app.pip.active() {
        return false;
    }
    let Some(win) = main.get_webview_window("pip") else {
        return false;
    };
    let mut button = None;
    if let (Ok(size), Ok(scale)) = (win.inner_size(), win.scale_factor()) {
        let (x, y) = if cfg!(windows) {
            (x / scale, y / scale)
        } else {
            (x, y)
        };
        if app.pip.controls.load(Ordering::Acquire) {
            let w = (size.width as f64 / scale).round() as i32;
            let h = (size.height as f64 / scale).round() as i32;
            button = buttons(w, h).into_iter().find_map(|(name, left, top)| {
                (x >= left as f64
                    && x < (left + 32) as f64
                    && y >= top as f64
                    && y < (top + 32) as f64)
                    .then_some(name)
            });
        }
    }
    if let Ok(mut down) = app.pip.pressed.lock() {
        if pressed {
            *down = button;
        } else if let Some(action) = down.take().filter(|action| Some(*action) == button) {
            let _ = main.emit_to("main", "pip-action", action);
        }
    }
    if pressed && button.is_none() {
        let _ = win.start_dragging();
    }
    true
}

pub(crate) fn video_ratio(aspect: f64) -> f64 {
    if aspect.is_finite() && (0.2..=5.).contains(&aspect) {
        aspect
    } else {
        16. / 9.
    }
}

pub(crate) fn dimensions(win: &WebviewWindow, ratio: f64, requested_width: f64) -> (f64, f64) {
    let max = win
        .current_monitor()
        .ok()
        .flatten()
        .map(|monitor| {
            let work = monitor.work_area().size;
            let scale = monitor.scale_factor();
            (work.width as f64 / scale - 24.).min((work.height as f64 / scale - 24.) * ratio)
        })
        .unwrap_or(960.)
        .clamp(110., 1600.);
    let min = 140_f64.max(110. * ratio).min(max);
    let width = requested_width.clamp(min, max).round();
    (width, (width / ratio).round())
}

pub(crate) fn size_within_monitor(win: &WebviewWindow, w: f64, h: f64) -> Result<()> {
    win.set_size(LogicalSize::new(w, h))
        .map_err(|_| "surface")?;
    if let (Ok(Some(monitor)), Ok(pos), Ok(scale)) = (
        win.current_monitor(),
        win.outer_position(),
        win.scale_factor(),
    ) {
        let work = monitor.work_area();
        let left = work.position.x;
        let top = work.position.y;
        let max_x = (left + work.size.width as i32 - (w * scale).round() as i32).max(left);
        let max_y = (top + work.size.height as i32 - (h * scale).round() as i32).max(top);
        let x = pos.x.clamp(left, max_x);
        let y = pos.y.clamp(top, max_y);
        if x != pos.x || y != pos.y {
            let _ = win.set_position(tauri::PhysicalPosition::new(x, y));
        }
    }
    Ok(())
}

pub fn surface_input(main: &WebviewWindow, event: &str) -> bool {
    let Some(app) = main.try_state::<App>() else {
        return false;
    };
    if !app.pip.active() {
        return false;
    }
    let Some(pip) = main.get_webview_window("pip") else {
        return false;
    };
    match event {
        "move" | "leave" => {
            let hovering = event == "move";
            if app.pip.native_hover.swap(hovering, Ordering::AcqRel) != hovering {
                let _ = pip.eval(format!("window.pipHover?.({hovering})"));
            }
        }
        "fullscreen" => {
            let _ = main.emit_to("main", "pip-action", "restore");
        }
        "louder" | "quieter" => return false,
        _ => {}
    }
    true
}

pub fn resize(win: &WebviewWindow) {
    let app = win.state::<App>();
    if !app.pip.active() {
        return;
    }
    if let (Ok(size), Ok(scale)) = (win.inner_size(), win.scale_factor()) {
        let px = |css: f64| (css * scale).round() as i32;
        let width = size.width as i32;
        let height = size.height as i32;
        let mut cutouts = Vec::new();
        if app.pip.controls.load(Ordering::Acquire) {
            // Only the resize hit target needs to expose the WebView.
            let corner = px(12.);
            cutouts.push(Rect {
                x: width - corner,
                y: height - corner,
                width: corner,
                height: corner,
                radius: px(3.),
            });
        }
        let _ = app.player.surface.place(
            Rect {
                x: 0,
                y: 0,
                width,
                height,
                radius: px(8.),
            },
            cutouts,
        );
        overlay(win, &app);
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
        app.pip.native_hover.store(false, Ordering::Release);
        app.pip.controls.store(false, Ordering::Release);
        if let Ok(mut pressed) = app.pip.pressed.lock() {
            *pressed = None;
        }
        pip.show().map_err(|_| "surface")?;
        if let Err(e) = app.player.surface.reparent(&pip) {
            let _ = pip.hide();
            return Err(e);
        }
        app.pip.active.store(true, Ordering::Release);
        let _ = app.player.send(Action::PipFill(true));
        resize(&pip);
    } else {
        let target = if app.viewer.inline_key().is_some() {
            handle.get_webview_window("full").ok_or("surface")?
        } else {
            main.clone()
        };
        app.player.surface.reparent(&target)?;
        app.pip.active.store(false, Ordering::Release);
        let _ = app.player.send(Action::PipFill(false));
        let _ = app.player.send(Action::PipOverlay(0, 0, None));
        let _ = pip.hide();
        let _ = pip.eval("window.pipReset?.()");
        if target.is_visible().unwrap_or(false) {
            let _ = target.unminimize();
            let _ = target.set_focus();
        }
        let _ = main.emit_to("main", "pip-restored", ());
    }
    Ok(())
}

pub fn restore(handle: &AppHandle) {
    let _ = attach(handle, false);
}

#[tauri::command]
pub async fn picture_in_picture(
    win: WebviewWindow,
    active: bool,
    aspect: Option<f64>,
) -> Result<()> {
    open(win, active, aspect, None).await
}

pub async fn open(win: WebviewWindow, active: bool, aspect: Option<f64>, viewer: Option<u32>) -> Result<()> {
    if win.label() != "main" || win.state::<App>().viewer.inline_key() != viewer {
        return Err("access-denied".into());
    }
    let app = win.app_handle().clone();
    let aspect = video_ratio(aspect.unwrap_or(16. / 9.));
    if active && app.get_webview_window("pip").is_none() {
        let (w, h) = dimensions(&win, aspect, if aspect < 1. { 400. * aspect } else { 408. });
        let builder = WebviewWindowBuilder::new(&app, "pip", WebviewUrl::App("pip.html".into()))
            .title("Virelo · PiP")
            .inner_size(w, h)
            .resizable(false)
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
                area.position.x + (area.size.width as i32 - ((w + 72.) * scale) as i32).max(0),
                area.position.y + (area.size.height as i32 - ((h + 72.) * scale) as i32).max(0),
            ));
        }
    }
    let (tx, rx) = std::sync::mpsc::channel();
    win.run_on_main_thread(move || {
        if app.state::<App>().viewer.inline_key() != viewer {
            let _ = tx.send(Err("signed-out".into()));
            return;
        }
        if active {
            if let Some(pip) = app.get_webview_window("pip") {
                let _ = set_aspect(&pip, aspect);
            }
        }
        let _ = tx.send(attach(&app, active));
    })
    .map_err(|_| "surface")?;
    tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|_| "surface")?)
        .await
        .map_err(|_| "surface")?
}

fn set_aspect(win: &WebviewWindow, aspect: f64) -> Result<()> {
    let app = win.state::<App>();
    let ratio = video_ratio(aspect);
    let mut current = app.pip.ratio.lock().map_err(|_| "surface")?;
    if current.is_some_and(|value| (value - ratio).abs() < 0.001) {
        return Ok(());
    }
    let scale = win.scale_factor().map_err(|_| "surface")?;
    let width = win.inner_size().map_err(|_| "surface")?.width as f64 / scale;
    let (w, h) = dimensions(win, ratio, width);
    size_within_monitor(win, w, h)?;
    *current = Some(ratio);
    Ok(())
}

#[tauri::command]
pub fn pip_controls(win: WebviewWindow, visible: bool) -> Result<()> {
    if win.label() != "pip" {
        return Err("access-denied".into());
    }
    let target = win.clone();
    win.run_on_main_thread(move || {
        let app = target.state::<App>();
        if app.pip.active() && app.pip.controls.swap(visible, Ordering::AcqRel) != visible {
            resize(&target);
        }
    })
    .map_err(|_| "surface".into())
}

#[tauri::command]
pub fn pip_pointer_inside(win: WebviewWindow) -> Option<bool> {
    if win.label() != "pip" {
        return None;
    }
    // Windows can send movement from mpv's embedded child without a
    // matching leave notification on the parent surface.
    #[cfg(windows)]
    {
        use windows_sys::Win32::{
            Foundation::{POINT, RECT},
            Graphics::Gdi::ScreenToClient,
            UI::WindowsAndMessaging::{GetClientRect, GetCursorPos},
        };
        let app = win.state::<App>();
        let hwnd = win.hwnd().ok()?.0;
        let mut pointer = POINT::default();
        let mut area = RECT::default();
        if unsafe {
            GetCursorPos(&mut pointer) == 0
                || ScreenToClient(hwnd, &mut pointer) == 0
                || GetClientRect(hwnd, &mut area) == 0
        } {
            return None;
        }
        let inside = app.pip.active()
            && pointer.x >= area.left
            && pointer.y >= area.top
            && pointer.x < area.right
            && pointer.y < area.bottom;
        if !inside {
            app.pip.native_hover.store(false, Ordering::Release);
        }
        Some(inside)
    }
    #[cfg(not(windows))]
    None
}

#[tauri::command]
pub fn pip_resize(win: WebviewWindow, width: f64) -> Result<()> {
    if win.label() != "pip" || !width.is_finite() {
        return Err("invalid-action".into());
    }
    let app = win.state::<App>();
    if !app.pip.active() {
        return Ok(());
    }
    let ratio = app
        .pip
        .ratio
        .lock()
        .map_err(|_| "surface")?
        .unwrap_or(16. / 9.);
    let (w, h) = dimensions(&win, ratio, width);
    size_within_monitor(&win, w, h)
}
#[tauri::command]
pub fn pip_action(win: tauri::Window, action: String) -> Result<()> {
    if win.label() != "pip" {
        return Err("access-denied".into());
    }
    match action.as_str() {
        "drag" => win.start_dragging().map_err(|_| "surface".into()),
        "restore" | "toggle" | "close" => win
            .emit_to("main", "pip-action", action)
            .map_err(|_| "surface".into()),
        _ => Err("invalid-action".into()),
    }
}
#[tauri::command]
pub fn pip_state(win: WebviewWindow, paused: bool, aspect: f64) -> Result<()> {
    if win.label() != "main" {
        return Err("access-denied".into());
    }
    if let Some(pip) = win.get_webview_window("pip") {
        set_aspect(&pip, aspect)?;
        let app = win.state::<App>();
        app.pip.paused.store(paused, Ordering::Release);
        if app.pip.active() {
            overlay(&pip, &app);
        }
        pip.eval(format!("window.renderPip?.({paused})"))
            .map_err(|_| "surface")?;
    }
    Ok(())
}
