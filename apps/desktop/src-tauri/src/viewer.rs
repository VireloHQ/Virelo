//! Full UI playback. The remote view has no desktop command permissions.
//! The server owns its UI. The host opens catalog IDs only and scopes native
//! controls, surface placement and peer reads to the current viewer session.
use crate::{
    library::{Video, EXTENSIONS},
    player::{Action, Options},
    remote::{self, Server},
    stream::Input,
    App, Result,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    io::{self, Read, Seek, SeekFrom},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Arc, Mutex, OnceLock,
    },
    time::Duration,
};
use tauri::{ipc::CapabilityBuilder, AppHandle, Emitter, Manager, WebviewWindow};
use url::Url;

mod inline;
mod links;
pub use inline::{before_close, listen};

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri::plugin::Builder::new("viewer")
        .invoke_handler(tauri::generate_handler![
            begin, end, block, switch_mode, inline::transport, crate::tv_pip::tv_pip,
            links::external_link
        ])
        .build()
}

#[derive(Default)]
pub struct Viewer {
    granted: Mutex<HashSet<String>>,
    pub opening: Mutex<()>,
    source: Mutex<Option<Source>>,
}
struct Source {
    origin: String,
    target: Url,
    peer: bool,
    active: Option<Playback>,
}
struct Playback {
    key: u32,
    inline: bool,
    items: HashMap<i64, (u64, String)>,
    session: Option<u64>,
    server: Option<Arc<Server>>,
    pipe: Arc<Pipe>,
}
impl Playback {
    fn cancel(&mut self, app: &App) {
        if let Some(server) = self.server.take() {
            server.revoke();
        }
        self.pipe.cancel();
        if let Some(session) = self.session.take() {
            let _ = app.player.cancel(session);
        }
    }
}
impl Viewer {
    pub fn target(&self) -> Option<Url> {
        self.source.lock().ok()?.as_ref().map(|s| s.target.clone())
    }
    pub fn playing(&self) -> bool {
        self.source
            .lock()
            .is_ok_and(|s| s.as_ref().is_some_and(|s| s.active.is_some()))
    }
    pub fn bind(&self, handle: &AppHandle, url: &Url, peer: bool) -> Result<()> {
        let origin = url.origin().ascii_serialization();
        let mut granted = self.granted.lock().map_err(|_| "busy")?;
        let grant = format!("{origin}/{peer}");
        if !granted.contains(&grant) {
            let mut acl = CapabilityBuilder::new(format!("viewer-{}", granted.len()))
                .local(false)
                .webview("full")
                .remote(format!("{origin}/*"))
                .permission("viewer:allow-begin")
                .permission("viewer:allow-transport")
                .permission("viewer:allow-switch-mode")
                .permission("viewer:allow-external-link")
                .permission("viewer:allow-tv-pip")
                .permission("viewer:allow-end");
            if peer {
                acl = acl.permission("viewer:allow-block");
            }
            handle.add_capability(acl).map_err(|_| "access-denied")?;
            granted.insert(grant);
        }
        *self.source.lock().map_err(|_| "busy")? = Some(Source {
            origin,
            target: url.clone(),
            peer,
            active: None,
        });
        Ok(())
    }
    pub fn destroy(&self, handle: &AppHandle) {
        if let Ok(mut guard) = self.source.lock() {
            if let Some(mut play) = guard.take().and_then(|s| s.active) {
                play.cancel(&handle.state::<App>());
                let _ = handle.emit_to("main", "full-ended", play.key);
            }
        }
    }
    fn with<T>(&self, key: u32, f: impl FnOnce(&mut Playback) -> Result<T>) -> Result<T> {
        let mut guard = self.source.lock().map_err(|_| "busy")?;
        let play = guard
            .as_mut()
            .and_then(|s| s.active.as_mut())
            .filter(|p| p.key == key)
            .ok_or("signed-out")?;
        f(play)
    }
}

fn parse_items(rows: &[Value], selected: i64) -> Result<(Vec<Video>, usize)> {
    if rows.is_empty() || rows.len() > 10000 {
        return Err("invalid-action".into());
    }
    let items: Vec<_> = rows.iter().map(remote::item).collect::<Result<_>>()?;
    let start = items
        .iter()
        .position(|v| v.id == selected)
        .ok_or("invalid-action")?;
    Ok((items, start))
}
#[tauri::command]
async fn begin(
    win: WebviewWindow,
    key: u32,
    selected: i64,
    rows: Vec<Value>,
    repeat: String,
    automatic: bool,
    resume_queue: bool,
    shorts: bool,
    appearance: Value,
    inline_options: Option<Options>,
) -> Result<()> {
    if win.label() != "full"
        || key == 0
        || !matches!(repeat.as_str(), "off" | "one" | "queue")
        || !win.is_visible().unwrap_or(false)
    {
        return Err("access-denied".into());
    }
    let (items, start) = parse_items(&rows, selected)?;
    let origin = win
        .url()
        .map_err(|_| "connection")?
        .origin()
        .ascii_serialization();
    let app = win.state::<App>();
    {
        let mut guard = app.viewer.source.lock().map_err(|_| "busy")?;
        let source = guard
            .as_mut()
            .filter(|s| s.origin == origin)
            .ok_or("access-denied")?;
        if source.active.is_some() {
            return Err("busy".into());
        }
        let mut entries = HashMap::new();
        for (item, row) in items.iter().zip(rows.iter()) {
            let ext = row["container"]
                .as_str()
                .unwrap_or_default()
                .to_ascii_lowercase();
            let ext = if EXTENSIONS.contains(&ext.as_str()) {
                ext
            } else {
                "bin".into()
            };
            if source.peer && !(1..=9_007_199_254_740_991).contains(&item.size) {
                return Err("stream".into());
            }
            entries.insert(item.id, (item.size as u64, ext));
        }
        source.active = Some(Playback {
            key,
            inline: inline_options.is_some(),
            items: entries,
            session: None,
            server: None,
            pipe: Arc::default(),
        });
    }
    if let Some(options) = inline_options {
        let result = inline::open(&win, key, selected, options).await;
        if result.is_err() {
            let _ = finish(win.app_handle(), key, false);
        }
        return result;
    }
    let data = json!({
        "key": key, "items": items, "start": start, "repeat": repeat,
        "automatic": automatic, "resumeQueue": resume_queue, "shorts":shorts,
        "appearance": {
            "controllerStyle": appearance["controllerStyle"].as_str().filter(|s|s.len()<24),
            "accentColor": appearance["accentColor"].as_str().filter(|s|s.len()==7)
        }
    });
    win.emit_to("main", "full-play", data)
        .map_err(|_| "connection".into())
}

pub fn switch(from: &WebviewWindow, to: &WebviewWindow) -> Result<()> {
    if let (Ok(pos), Ok(size)) = (from.outer_position(), from.inner_size()) {
        let _ = to.set_position(pos);
        let _ = to.set_size(size);
    }
    if from.is_maximized().unwrap_or(false) {
        let _ = to.maximize();
    } else {
        let _ = to.unmaximize();
    }
    to.show().map_err(|_| "surface")?;
    let _ = from.hide();
    let _ = to.set_focus();
    Ok(())
}

pub fn show_resumed_splash(win: &WebviewWindow) {
    static STANDARD_ART: OnceLock<String> = OnceLock::new();
    static RETINA_ART: OnceLock<String> = OnceLock::new();
    let image = if win.scale_factor().unwrap_or(1.) >= 1.75 {
        RETINA_ART.get_or_init(|| {
            STANDARD.encode(include_bytes!(
                "../../../server/web/public/virelo-icon.webp"
            ))
        })
    } else {
        STANDARD_ART.get_or_init(|| {
            STANDARD.encode(include_bytes!(
                "../../../server/web/public/virelo-icon-512.webp"
            ))
        })
    };
    let stylesheet = include_str!("../../../../packages/web-ui/src/components/SplashScreen.css");
    let args = json!([format!("data:image/webp;base64,{image}"), stylesheet]);
    let _ = win.eval(format!("window.__vireloShowSplash?.(...{args})"));
}

fn finish(handle: &AppHandle, key: u32, back: bool) -> Result<()> {
    let app = handle.state::<App>();
    let mut play = {
        let mut guard = app.viewer.source.lock().map_err(|_| "busy")?;
        let Some(source) = guard.as_mut() else {
            return Ok(());
        };
        if source.active.as_ref().is_none_or(|p| p.key != key) {
            return Ok(());
        }
        source.active.take().unwrap()
    };
    play.cancel(&app);
    let main = handle.get_webview_window("main").ok_or("surface")?;
    let full = handle.get_webview_window("full").ok_or("surface")?;
    if back {
        let _ = send(&full, key, &json!({"type":"back"}));
    }
    if play.inline {
        let handle = handle.clone();
        return full.run_on_main_thread(move || inline::detach(&handle)).map_err(|_| "surface".into());
    }
    if main.is_visible().unwrap_or(false) {
        let _ = main.set_fullscreen(false);
        switch(&main, &full)?;
    }
    let _ = main.emit_to("main", "full-ended", key);
    Ok(())
}

#[tauri::command]
async fn switch_mode(win: WebviewWindow) -> Result<()> {
    if win.label() != "full" || !win.is_visible().unwrap_or(false) {
        return Err("access-denied".into());
    }
    let app = win.state::<App>();
    if let Some(key) = app.viewer.inline_key() {
        finish(win.app_handle(), key, true)?;
    } else if app.viewer.playing() {
        return Err("access-denied".into());
    }
    let main = win.get_webview_window("main").ok_or("surface")?;
    let _ = main.emit_to("main", "server-parked", ());
    switch(&win, &main)
}

#[tauri::command]
async fn end(win: WebviewWindow, key: u32) -> Result<()> {
    if win.label() != "full" {
        return Err("access-denied".into());
    }
    finish(win.app_handle(), key, false)
}
#[tauri::command]
pub async fn return_full(handle: AppHandle, key: u32) -> Result<()> {
    finish(&handle, key, true)
}

fn send(win: &WebviewWindow, key: u32, event: &Value) -> Result<()> {
    win.eval(format!("window.__vireloReceive?.({key},{event})"))
        .map_err(|_| "connection".into())
}
#[derive(Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Update {
    Selected {
        id: i64,
    },
    Progress {
        id: i64,
        position: f64,
        duration: f64,
        paused: bool,
    },
    Like {
        id: i64,
        liked: bool,
    },
    Ended {
        id: i64,
    },
}
#[tauri::command]
pub fn notify_full(handle: AppHandle, key: u32, event: Update) -> Result<()> {
    let app = handle.state::<App>();
    let id = match &event {
        Update::Selected { id }
        | Update::Progress { id, .. }
        | Update::Like { id, .. }
        | Update::Ended { id } => *id,
    };
    app.viewer.with(key, |p| {
        p.items
            .contains_key(&id)
            .then_some(())
            .ok_or("access-denied".into())
    })?;
    let full = handle.get_webview_window("full").ok_or("surface")?;
    send(&full, key, &json!(event))
}

#[tauri::command]
pub async fn check_full(handle: AppHandle, key: u32, session: u64, id: i64) -> Result<()> {
    let app = handle.state::<App>();
    let server = app.viewer.with(key, |p| {
        Ok(p.server.clone().filter(|_| p.session == Some(session)))
    })?;
    let Some(server) = server else { return Ok(()) };
    tauri::async_runtime::spawn_blocking(move || server.check_media(id))
        .await
        .map_err(|_| "connection")?
}

#[tauri::command]
pub async fn play_full(
    win: WebviewWindow,
    key: u32,
    id: i64,
    session: u64,
    options: Options,
) -> Result<()> {
    let app = win.state::<App>();
    let full = win.get_webview_window("full").ok_or("signed-out")?;
    let (origin, peer, pipe, size, ext, first) = {
        let mut guard = app.viewer.source.lock().map_err(|_| "busy")?;
        let source = guard.as_mut().ok_or("signed-out")?;
        let p = source
            .active
            .as_mut()
            .filter(|p| p.key == key)
            .ok_or("signed-out")?;
        let (size, ext) = p.items.get(&id).cloned().ok_or("permission")?;
        let first = p.session.is_none() && !p.inline;
        p.cancel(&app);
        p.session = Some(session);
        p.pipe = Arc::default();
        app.player.request(session);
        (
            source.origin.clone(),
            source.peer,
            p.pipe.clone(),
            size,
            ext,
            first,
        )
    };
    if first {
        switch(&full, &win)?;
    }
    let (input, extension): (Input, String) = if peer {
        (
            Box::new(PeerReader {
                win: full,
                key,
                pipe,
                id,
                size,
                position: 0,
                buffer: Vec::new(),
                start: 0,
            }),
            ext,
        )
    } else {
        tauri::async_runtime::spawn_blocking(move || {
            let url = full.url().map_err(|_| "connection")?;
            if url.origin().ascii_serialization() != origin {
                return Err("access-denied".into());
            }
            let cookies = full.cookies_for_url(url).map_err(|_| "signed-out")?;
            let token = cookies
                .iter()
                .find(|c| c.name() == "virelo_session")
                .ok_or("signed-out")?;
            let server = Server::for_view(origin, token.value())?;
            full.state::<App>().viewer.with(key, |play| {
                if play.session != Some(session) {
                    return Err("signed-out".into());
                }
                play.server = Some(server.clone());
                Ok(())
            })?;
            server.stream(id)
        })
        .await
        .map_err(|_| "connection")??
    };
    app.viewer.with(key, |p| {
        if p.session != Some(session) {
            return Err("signed-out".into());
        }
        app.player
            .send(Action::Open(session, input, extension, options))
    })
}

const BLOCK: usize = 256 * 1024;
static REQUEST: AtomicU64 = AtomicU64::new(1);
#[derive(Default)]
struct Pipe(
    Mutex<Option<(u64, mpsc::SyncSender<Vec<u8>>)>>,
    std::sync::atomic::AtomicBool,
);
impl Pipe {
    fn cancel(&self) {
        self.1.store(true, Ordering::Release);
        self.0.lock().unwrap().take();
    }
}
#[tauri::command]
fn block(win: WebviewWindow, key: u32, request: u64, data: String) -> Result<()> {
    if win.label() != "full" || data.len() > BLOCK.div_ceil(3) * 4 {
        return Err("access-denied".into());
    }
    win.state::<App>().viewer.with(key, |p| {
        let mut pending = p.pipe.0.lock().map_err(|_| "busy")?;
        if pending.as_ref().is_none_or(|(id, _)| *id != request) {
            return Err("stream".into());
        }
        let (_, tx) = pending.take().unwrap();
        tx.send(STANDARD.decode(data).map_err(|_| "stream")?)
            .map_err(|_| "stream".into())
    })
}
struct PeerReader {
    win: WebviewWindow,
    key: u32,
    pipe: Arc<Pipe>,
    id: i64,
    size: u64,
    position: u64,
    buffer: Vec<u8>,
    start: u64,
}
impl Seek for PeerReader {
    fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
        self.position = match pos {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::Current(n) => self.position.checked_add_signed(n),
            SeekFrom::End(n) => self.size.checked_add_signed(n),
        }
        .ok_or_else(|| io::Error::other("invalid position"))?;
        Ok(self.position)
    }
}
impl Read for PeerReader {
    fn read(&mut self, dest: &mut [u8]) -> io::Result<usize> {
        if dest.is_empty() || self.position >= self.size {
            return Ok(0);
        }
        if self.pipe.1.load(Ordering::Acquire) {
            return Err(io::Error::other("closed"));
        }
        if self.position < self.start || self.position >= self.start + self.buffer.len() as u64 {
            let request = REQUEST.fetch_add(1, Ordering::Relaxed);
            let (tx, rx) = mpsc::sync_channel(1);
            {
                let mut pending = self.pipe.0.lock().unwrap();
                if self.pipe.1.load(Ordering::Acquire) {
                    return Err(io::Error::other("closed"));
                }
                *pending = Some((request, tx));
            }
            let len = (self.size - self.position).min(BLOCK as u64) as usize;
            let read = json!({
                "type":"read", "id": self.id, "request": request,
                "offset": self.position, "length": len
            });
            send(&self.win, self.key, &read).map_err(io::Error::other)?;
            let data = rx
                .recv_timeout(Duration::from_secs(27))
                .map_err(io::Error::other)?;
            if data.len() != len {
                return Err(io::Error::other("incomplete block"));
            }
            self.buffer = data;
            self.start = self.position;
        }
        let offset = (self.position - self.start) as usize;
        let n = dest.len().min(self.buffer.len() - offset);
        dest[..n].copy_from_slice(&self.buffer[offset..offset + n]);
        self.position += n as u64;
        Ok(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_queue_members_are_selectable() {
        assert!(parse_items(&[json!({"id":2})], 1).is_err());
        assert!(parse_items(&[json!({"id":-1})], -1).is_err());
        assert_eq!(
            parse_items(&[json!({"id":2}), json!({"id":3})], 3)
                .unwrap()
                .1,
            1
        );
    }
}
