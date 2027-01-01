//! Keep the original HLS element in its sandbox. While watching Live TV
//! the hosting window itself becomes the floating, borderless player.
use crate::{pip, App, Result};
use serde::Deserialize;
use std::sync::Mutex;
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

#[derive(Default)]
pub struct TvPip {
    session: Mutex<Option<Session>>,
}

struct Session {
    owner: String,
    ratio: f64,
    position: Option<PhysicalPosition<i32>>,
    size: PhysicalSize<u32>,
    decorated: bool,
    resizable: bool,
    on_top: bool,
    maximized: bool,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub enum Action {
    Enter { aspect: f64 },
    Restore,
    Drag,
    Resize { width: f64 },
}

impl Session {
    fn enter(win: &WebviewWindow, aspect: f64) -> Result<Self> {
        let ratio = pip::video_ratio(aspect);
        let decorated = win.is_decorated().map_err(|_| "surface")?;
        let resizable = win.is_resizable().map_err(|_| "surface")?;
        let on_top = win.is_always_on_top().map_err(|_| "surface")?;
        let maximized = win.is_maximized().map_err(|_| "surface")?;
        if maximized {
            win.unmaximize().map_err(|_| "surface")?;
        }
        let size = win.inner_size().map_err(|_| {
            if maximized {
                let _ = win.maximize();
            }
            "surface"
        })?;
        let session = Self {
            owner: win.label().to_owned(),
            ratio,
            // Wayland compositors can reserve placement for the window manager.
            position: win.outer_position().ok(),
            size,
            decorated,
            resizable,
            on_top,
            maximized,
        };
        let (width, height) =
            pip::dimensions(win, ratio, if ratio < 1. { 400. * ratio } else { 408. });
        let enter = || -> tauri::Result<()> {
            win.set_min_size(None::<LogicalSize<f64>>)?;
            win.set_decorations(false)?;
            win.set_resizable(false)?;
            win.set_always_on_top(true)?;
            win.set_size(LogicalSize::new(width, height))?;
            if let Ok(Some(monitor)) = win.current_monitor() {
                let area = monitor.work_area();
                let scale = monitor.scale_factor();
                let _ = win.set_position(PhysicalPosition::new(
                    area.position.x
                        + (area.size.width as i32 - ((width + 32.) * scale) as i32).max(0),
                    area.position.y
                        + (area.size.height as i32 - ((height + 32.) * scale) as i32).max(0),
                ));
            }
            Ok(())
        };
        if enter().is_err() {
            let _ = session.restore(win);
            return Err("surface".into());
        }
        Ok(session)
    }

    fn restore(&self, win: &WebviewWindow) -> Result<()> {
        // Both the local shell and the connected viewer use this minimum.
        // Attempt every step even if the OS rejected an earlier change.
        let results = [
            win.set_always_on_top(self.on_top),
            win.set_resizable(self.resizable),
            win.set_decorations(self.decorated),
            win.set_min_size(Some(LogicalSize::new(760., 480.))),
            win.set_size(self.size),
        ];
        if let Some(position) = self.position {
            let _ = win.set_position(position);
        }
        if self.maximized {
            win.maximize().map_err(|_| "surface")?;
        }
        results
            .into_iter()
            .collect::<tauri::Result<()>>()
            .map_err(|_| "surface".into())
    }
}

fn change(win: &WebviewWindow, action: Action) -> Result<()> {
    let state = win.state::<TvPip>();
    let mut active = state.session.lock().map_err(|_| "busy")?;
    if active.as_ref().is_some_and(|s| s.owner != win.label()) {
        return Err("busy".into());
    }
    match action {
        Action::Enter { aspect } => {
            if active.is_none() {
                *active = Some(Session::enter(win, aspect)?);
            }
        }
        Action::Restore => {
            if let Some(session) = active.as_ref() {
                session.restore(win)?;
                *active = None;
            }
        }
        Action::Drag if active.is_some() => {
            drop(active);
            win.start_dragging().map_err(|_| "surface")?;
        }
        Action::Resize { width } if width.is_finite() => {
            let ratio = active.as_ref().ok_or("invalid-action")?.ratio;
            let (w, h) = pip::dimensions(win, ratio, width);
            pip::size_within_monitor(win, w, h)?;
        }
        _ => return Err("invalid-action".into()),
    }
    Ok(())
}

#[tauri::command]
pub async fn tv_pip(win: WebviewWindow, action: Action) -> Result<()> {
    let app = win.state::<App>();
    if win.label() == "full" {
        let url = win.url().map_err(|_| "connection")?;
        let target = app.viewer.target().ok_or("access-denied")?;
        if url.origin() != target.origin()
            || (matches!(action, Action::Enter { .. })
                && !matches!(
                    url.path().trim_end_matches('/'),
                    "/live-tv" | "/app/live-tv"
                ))
        {
            return Err("access-denied".into());
        }
    } else if win.label() != "main" {
        return Err("access-denied".into());
    }
    if matches!(action, Action::Enter { .. })
        && (!win.is_visible().unwrap_or(false) || app.viewer.playing() || app.pip.active())
    {
        return Err("busy".into());
    }
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    let target = win.clone();
    win.run_on_main_thread(move || {
        let _ = tx.try_send(change(&target, action));
    })
    .map_err(|_| "surface")?;
    rx.recv().await.ok_or("surface")?
}

pub fn restore_for_navigation(handle: &AppHandle) {
    // File handoff can arrive on a secondary instance's listener thread.
    let app = handle.clone();
    let _ = handle.run_on_main_thread(move || {
        restore_if_active(&app, "main");
        restore_if_active(&app, "full");
    });
}

pub fn restore_if_active(handle: &AppHandle, label: &str) -> bool {
    if !handle.state::<TvPip>().session.lock().is_ok_and(|active| {
        active
            .as_ref()
            .is_some_and(|session| session.owner == label)
    }) {
        return false;
    }
    let Some(win) = handle.get_webview_window(label) else {
        return false;
    };
    if change(&win, Action::Restore).is_err() {
        return false;
    }
    let _ = win.eval("window.dispatchEvent(new Event('virelo:tv-pip-restore'))");
    true
}

pub fn forget(handle: &AppHandle, label: &str) {
    if let Ok(mut active) = handle.state::<TvPip>().session.lock() {
        if active
            .as_ref()
            .is_some_and(|session| session.owner == label)
        {
            *active = None;
        }
    }
}
