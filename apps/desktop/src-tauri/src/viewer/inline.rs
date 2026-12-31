//! Native video for the connected window. Only the video surface changes
//! parents. Catalog, queue, controls and navigation stay in the signed-in page.
use super::*;
use crate::{pip, player::Command, surface::Rect};
use tauri::Listener;

static NEXT_SESSION: AtomicU64 = AtomicU64::new(1 << 32);

impl Viewer {
    fn inline(&self) -> Option<(u32, Option<u64>)> {
        let guard = self.source.lock().ok()?;
        let play = guard.as_ref()?.active.as_ref()?;
        play.inline.then_some((play.key, play.session))
    }
    pub fn inline_key(&self) -> Option<u32> {
        self.inline().map(|(key, _)| key)
    }
}

pub fn before_close(handle: &AppHandle) {
    // The OS destroys child surfaces along with their owner.
    if let Some(key) = handle.state::<App>().viewer.inline_key() {
        let _ = finish(handle, key, false);
    }
}

// GUI thread only. A newer owner must never lose its surface to a late end.
pub(super) fn detach(handle: &AppHandle) {
    let app = handle.state::<App>();
    if app.viewer.inline_key().is_some() {
        return;
    }
    if let Some(full) = handle.get_webview_window("full") {
        let _ = app.player.set_cursor_hidden(&full, false);
    }
    if app.pip.active() {
        pip::restore(handle);
    } else if let Some(main) = handle.get_webview_window("main") {
        let _ = app.player.surface.reparent(&main);
    }
}

async fn on_surface(
    win: &WebviewWindow,
    key: u32,
    change: impl FnOnce(&App, &WebviewWindow) -> Result<()> + Send + 'static,
) -> Result<()> {
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    let target = win.clone();
    win.run_on_main_thread(move || {
        let app = target.state::<App>();
        let result = if app.viewer.inline_key() == Some(key) && !app.pip.active() {
            change(&app, &target)
        } else {
            Err("busy".into())
        };
        let _ = tx.try_send(result);
    })
    .map_err(|_| "surface")?;
    rx.recv().await.ok_or("surface")?
}

pub(super) async fn open(win: &WebviewWindow, key: u32, id: i64, options: Options) -> Result<()> {
    let main = win.get_webview_window("main").ok_or("surface")?;
    on_surface(win, key, |app, target| app.player.surface.reparent(target)).await?;
    let session = NEXT_SESSION.fetch_add(1, Ordering::Relaxed);
    let full = win.clone();
    // Keep end and the next begin responsive while an HTTP read is pending.
    tauri::async_runtime::spawn(async move {
        if play_full(main, key, id, session, options).await.is_err() {
            let _ = send(&full, key, &json!({"type":"error"}));
            let _ = finish(full.app_handle(), key, false);
            return;
        }
        let server = full
            .state::<App>()
            .viewer
            .with(key, |p| Ok(p.server.clone()));
        if let Ok(Some(server)) = server {
            monitor(full, key, id, session, server);
        }
    });
    Ok(())
}

fn monitor(win: WebviewWindow, key: u32, id: i64, session: u64, server: Arc<Server>) {
    // Check the HTTP session even while paused or buffered. Peer access
    // remains controlled by the authenticated viewer serving each block.
    std::thread::spawn(move || {
        let mut misses = 0;
        loop {
            std::thread::sleep(Duration::from_millis(2500));
            if win.state::<App>().viewer.inline() != Some((key, Some(session))) {
                return;
            }
            match server.check_media(id) {
                Ok(()) => misses = 0,
                Err(e) if e == "connection" && misses < 2 => misses += 1,
                Err(_) => {
                    let _ = finish(win.app_handle(), key, true);
                    return;
                }
            }
        }
    });
}

#[derive(Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    Control {
        action: Command,
    },
    Place {
        rect: Rect,
        cutouts: Vec<Rect>,
        cursor_hidden: bool,
    },
    Pip {
        active: bool,
        aspect: f64,
    },
    PipState {
        paused: bool,
        aspect: f64,
    },
}

#[tauri::command]
pub async fn transport(win: WebviewWindow, key: u32, request: Request) -> Result<()> {
    let app = win.state::<App>();
    // The viewer window is origin-locked on navigation. Validate its current
    // binding too, since ACL grants can outlive a previous server connection.
    if win.label() != "full"
        || app.viewer.inline_key() != Some(key)
        || app.viewer.target().ok_or("access-denied")?.origin()
            != win.url().map_err(|_| "connection")?.origin()
    {
        return Err("access-denied".into());
    }
    match request {
        Request::Control { action } => app.viewer.with(key, |play| {
            app.player
                .send(Action::Control(play.session.ok_or("busy")?, action))
        }),
        Request::Place {
            rect,
            cutouts,
            cursor_hidden,
        } => {
            on_surface(&win, key, move |app, target| {
                // Keep the picture's size while scrolling. The parent clips
                // partially visible edges instead of shrinking the video.
                let size = target.inner_size().map_err(|_| "surface")?;
                let mut bounds = Rect { x: 0, y: 0, ..rect }.constrain(size.width, size.height);
                bounds.x = rect.x.clamp(-bounds.width, size.width as i32);
                bounds.y = rect.y.clamp(-bounds.height, size.height as i32);
                app.player.surface.place(bounds, bounds.cutouts(cutouts))?;
                app.player.set_cursor_hidden(
                    target,
                    cursor_hidden && bounds.width > 0 && bounds.height > 0,
                )
            })
            .await
        }
        Request::Pip { active, aspect } => {
            if active && !win.is_visible().unwrap_or(false) {
                return Err("access-denied".into());
            }
            let main = win.get_webview_window("main").ok_or("surface")?;
            pip::open(main, active, Some(aspect), Some(key)).await
        }
        Request::PipState { paused, aspect } => {
            if !app.pip.active() {
                return Err("busy".into());
            }
            let main = win.get_webview_window("main").ok_or("surface")?;
            pip::pip_state(main, paused, aspect)
        }
    }
}

// Use the same libmpv notifications and platform input handlers as local
// playback. Never relay details or progress from a different decoder session.
fn payload(name: &str, data: Value, session: u64) -> Option<Value> {
    match name {
        "native-input" | "surface-context" | "pip-action" | "pip-restored" => Some(data),
        "player-ended" => (data.as_u64() == Some(session)).then_some(Value::Null),
        _ => (data["session"].as_u64() == Some(session)).then(|| data["value"].clone()),
    }
}

pub fn listen(handle: &AppHandle) {
    for name in [
        "player-ready",
        "player-details",
        "player-time",
        "player-ended",
        "player-error",
        "native-input",
        "surface-context",
        "pip-action",
        "pip-restored",
    ] {
        let app = handle.clone();
        handle.listen_any(name, move |event| {
            let Some((key, Some(session))) = app.state::<App>().viewer.inline() else {
                return;
            };
            let Ok(data) = serde_json::from_str(event.payload()) else {
                return;
            };
            if let (Some(value), Some(full)) =
                (payload(name, data, session), app.get_webview_window("full"))
            {
                let _ = send(&full, key, &json!({"type":name,"value":value}));
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_current_decoder_reaches_connected_ui() {
        let event = json!({"session":42,"value":{"position":5}});
        assert_eq!(
            payload("player-time", event.clone(), 42),
            Some(json!({"position":5}))
        );
        assert!(payload("player-details", event, 43).is_none());
        assert!(payload("player-ended", json!(42), 43).is_none());
        assert!(payload("player-ended", json!(43), 43).is_some());
    }
}
