use crate::{
    mpv::{Engine, Notice},
    stream::Input,
    surface::{Rect, Surface},
    Result,
};
use serde::{Deserialize, Serialize};
#[cfg(not(windows))]
use std::sync::atomic::{AtomicBool, Ordering};
use std::{
    path::PathBuf,
    sync::{mpsc, Arc},
    time::{Duration, Instant},
};
use tauri::{Emitter, WebviewWindow};

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Options {
    pub start: f64,
    pub volume: Option<f64>,
    pub muted: bool,
    pub hardware: Option<bool>,
    pub speed: Option<f64>,
    pub audio_delay: f64,
    pub subtitle_delay: f64,
    pub subtitle_size: Option<f64>,
}

#[derive(Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub enum Command {
    Pause(bool),
    Seek(f64),
    Skip(f64),
    Speed(f64),
    Volume(f64),
    Mute(bool),
    Audio(i64),
    Subtitle(i64),
    SubtitleDelay(f64),
    AudioDelay(f64),
    SubtitleSize(f64),
    Fill(bool),
    Zoom(f64),
    Rotate(i64),
    Aspect(String),
    Frame(i64),
    Chapter(i64),
    Repeat(bool),
    Deinterlace(bool),
    Hardware(bool),
    Brightness(f64),
    Contrast(f64),
    Saturation(f64),
}
impl Command {
    fn run(&self, mpv: &Engine) -> Result<()> {
        use Command::*;
        let set = |key: &str, n: f64, min: f64, max: f64| {
            if n.is_finite() && n >= min && n <= max {
                mpv.set(key, &n.to_string())
            } else {
                Err("invalid-action".into())
            }
        };
        let flag = |v: bool| if v { "yes" } else { "no" };
        match *self {
            Pause(paused) => {
                if !paused && mpv.get("eof-reached") == "yes" {
                    mpv.command(&["seek", "0", "absolute+exact"])?
                }
                mpv.set("pause", flag(paused))
            }
            Seek(n) if n.is_finite() && n >= 0. => {
                mpv.command(&["seek", &n.to_string(), "absolute+exact"])
            }
            Skip(n) if n.is_finite() && n.abs() <= 3600. => {
                mpv.command(&["seek", &n.to_string(), "relative+exact"])
            }
            Speed(n) => set("speed", n, 0.1, 8.),
            Volume(n) => set("volume", crate::mpv::mpv_volume(n), 0., 100.),
            Mute(v) => mpv.set("mute", flag(v)),
            Audio(n) if n > 0 => mpv.set("aid", &n.to_string()),
            Subtitle(0) => mpv.set("sid", "no"),
            Subtitle(n) if n > 0 => mpv.set("sid", &n.to_string()),
            SubtitleDelay(n) => set("sub-delay", n, -600., 600.),
            AudioDelay(n) => set("audio-delay", n, -600., 600.),
            SubtitleSize(n) => set("sub-scale", n, 0.25, 5.),
            Fill(v) => mpv.set("panscan", if v { "1" } else { "0" }),
            Zoom(n) => set("video-zoom", n, -2., 3.),
            Rotate(n) if [0, 90, 180, 270].contains(&n) => mpv.set("video-rotate", &n.to_string()),
            Aspect(ref v) if ["-1", "16:9", "4:3", "2.35:1", "1:1"].contains(&v.as_str()) => {
                mpv.set("video-aspect-override", v)
            }
            Frame(n) => mpv.command(&[if n < 0 {
                "frame-back-step"
            } else {
                "frame-step"
            }]),
            Chapter(n) if n >= 0 => mpv.set("chapter", &n.to_string()),
            Repeat(v) => mpv.set("loop-file", if v { "inf" } else { "no" }),
            Deinterlace(v) => mpv.set("deinterlace", flag(v)),
            Hardware(v) => mpv.set("hwdec", crate::mpv::hardware(v)),
            Brightness(n) => set("brightness", n, -100., 100.),
            Contrast(n) => set("contrast", n, -100., 100.),
            Saturation(n) => set("saturation", n, -100., 100.),
            _ => Err("invalid-action".into()),
        }
    }
}

pub enum Action {
    #[cfg(windows)]
    CursorHidden(bool),
    Warm,
    Open(u64, Input, String, Options),
    Control(u64, Command),
    Caption(u64, Input, String),
    Close(u64),
    PipFill(bool),
    PipOverlay(i32, i32, Option<String>),
    Compact(u64, mpsc::SyncSender<Result<Vec<u8>>>),
    Shutdown,
}
#[derive(Serialize, Clone)]
struct Message<T> {
    session: u64,
    value: T,
}
pub struct Player {
    pub surface: Arc<Surface>,
    channel: mpsc::Sender<Action>,
    desired: Arc<std::sync::Mutex<Option<u64>>>,
    #[cfg(not(windows))]
    cursor_hidden: AtomicBool,
}
impl Player {
    pub fn new(win: WebviewWindow, path: PathBuf, preload: bool) -> Result<Self> {
        let surface = Arc::new(Surface::new(&win)?);
        let (channel, rx) = mpsc::channel();
        let view = surface.clone();
        let desired = Arc::new(std::sync::Mutex::new(None));
        let wanted = desired.clone();
        std::thread::Builder::new()
            .name("native-player".into())
            .spawn(move || {
                let mut engine = if preload && cfg!(windows) {
                    Engine::new(&path, view.clone()).ok()
                } else {
                    None
                };
                let mut session = 0;
                let mut ready = false;
                let mut ended = false;
                let mut paused = false;
                let mut video_fill = false;
                let mut pip_fill = false;
                let mut pip_overlay = None::<(i32, i32, String)>;
                let mut refreshed = Instant::now();
                let mut origin = Instant::now();
                let mut seek = None;
                let mut last_move = Instant::now();
                let fault = |session, value: String| {
                    #[cfg(debug_assertions)]
                    eprintln!("Player error {value}");
                    let _ = win.emit("player-error", Message { session, value });
                };
                loop {
                    let cmd = if session == 0 {
                        match rx.recv_timeout(Duration::from_secs(45)) {
                            Ok(m) => Some(m),
                            Err(mpsc::RecvTimeoutError::Timeout) => {
                                engine = None;
                                continue;
                            }
                            Err(_) => break,
                        }
                    } else {
                        match rx.recv_timeout(Duration::from_millis(if ready && paused {
                            100
                        } else {
                            16
                        })) {
                            Ok(m) => Some(m),
                            Err(mpsc::RecvTimeoutError::Timeout) => None,
                            _ => break,
                        }
                    };
                    let mut changed = cmd.is_some();
                    match cmd {
                        Some(Action::Shutdown) => break,
                        #[cfg(windows)]
                        Some(Action::CursorHidden(hidden)) => {
                            if let Some(mpv) = &engine {
                                let _ = mpv
                                    .set("cursor-autohide", if hidden { "always" } else { "no" });
                            }
                        }
                        Some(Action::Warm) if engine.is_none() => {
                            engine = Engine::new(&path, view.clone()).ok();
                        }
                        Some(Action::PipFill(fill)) => {
                            pip_fill = fill;
                            if let Some(e) = &engine {
                                let _ = Command::Fill(video_fill || pip_fill).run(e);
                            }
                        }
                        Some(Action::PipOverlay(width, height, data)) => {
                            pip_overlay = data.map(|data| (width, height, data));
                            if let Some(e) = &engine {
                                e.pip_overlay(pip_overlay.as_ref());
                            }
                        }
                        Some(Action::Open(id, input, ext, options)) => {
                            if *wanted.lock().unwrap() != Some(id) {
                                continue;
                            }
                            origin = Instant::now();
                            if engine.is_none() {
                                match Engine::new(&path, view.clone()) {
                                    Ok(e) => engine = Some(e),
                                    Err(e) => {
                                        fault(id, e);
                                        continue;
                                    }
                                }
                            }
                            let mpv = engine.as_mut().unwrap();
                            if *wanted.lock().unwrap() != Some(id) {
                                continue;
                            }
                            if session != 0 {
                                mpv.stop();
                            }
                            while mpv.notice().is_some() {}
                            session = id;
                            ready = false;
                            ended = false;
                            paused = false;
                            seek = None;
                            let _ = Command::Volume(options.volume.unwrap_or(80.)).run(mpv);
                            let _ = Command::Speed(options.speed.unwrap_or(1.)).run(mpv);
                            let _ = Command::AudioDelay(options.audio_delay).run(mpv);
                            let _ = Command::SubtitleDelay(options.subtitle_delay).run(mpv);
                            let _ =
                                Command::SubtitleSize(options.subtitle_size.unwrap_or(1.)).run(mpv);
                            let _ = Command::Mute(options.muted).run(mpv);
                            let _ = Command::Hardware(options.hardware.unwrap_or(true)).run(mpv);
                            let _ = Command::Repeat(false).run(mpv);
                            video_fill = false;
                            for setting in [
                                Command::Fill(pip_fill),
                                Command::Rotate(0),
                                Command::Brightness(0.),
                                Command::Contrast(0.),
                                Command::Saturation(0.),
                                Command::Zoom(0.),
                                Command::Aspect("-1".into()),
                            ] {
                                let _ = setting.run(mpv);
                            }
                            if pip_fill {
                                mpv.pip_overlay(pip_overlay.as_ref());
                            }
                            if let Err(e) = mpv.play(input, &ext, options.start.max(0.)) {
                                fault(id, e);
                                session = 0;
                            }
                        }
                        Some(Action::Compact(id, tx)) if session == id && ready => {
                            if let Some(engine) = engine.as_ref() {
                                let _ = tx.send(engine.compact());
                            }
                        }
                        Some(Action::Close(id)) if session == id => {
                            if let Some(e) = &engine {
                                e.stop();
                            }
                            session = 0;
                            ready = false;
                        }
                        Some(Action::Control(id, action)) if session == id => {
                            let action = match action {
                                Command::Fill(fill) => {
                                    video_fill = fill;
                                    Command::Fill(video_fill || pip_fill)
                                }
                                action => action,
                            };
                            if matches!(action, Command::Seek(_) | Command::Skip(_)) {
                                seek = Some(Instant::now());
                            }
                            if let Some(e) = &engine {
                                if action.run(e).is_err() {
                                    let _ = win.emit("control-unavailable", id);
                                }
                            }
                        }
                        Some(Action::Caption(id, input, ext)) if session == id => {
                            if let Some(e) = &mut engine {
                                if e.subtitle(input, &ext).is_err() {
                                    let _ = win.emit("control-unavailable", id);
                                }
                                let _ = win.emit(
                                    "player-details",
                                    Message {
                                        session,
                                        value: &e.details(),
                                    },
                                );
                            }
                        }
                        _ => {}
                    }
                    if session == 0 {
                        continue;
                    }
                    let Some(e) = engine.as_ref() else { continue };
                    while let Some(event) = e.notice() {
                        match event {
                            Notice::Failed => {
                                fault(session, "playback-error".into());
                                ready = false;
                            }
                            Notice::Loaded => {
                                let _ = win.emit(
                                    "player-details",
                                    Message {
                                        session,
                                        value: &e.details(),
                                    },
                                );
                            }
                            Notice::Ready => {
                                #[cfg(debug_assertions)]
                                if std::env::var_os("VIRELO_TEST_PROFILE").is_some() {
                                    eprintln!("Native frame ready");
                                }
                                let stamp =
                                    seek.take().unwrap_or(origin).elapsed().as_millis() as u64;
                                let _ = win.emit(
                                    "player-ready",
                                    Message {
                                        session,
                                        value: stamp,
                                    },
                                );
                                if !ready {
                                    let _ = win.emit(
                                        "player-details",
                                        Message {
                                            session,
                                            value: &e.details(),
                                        },
                                    );
                                }
                                ready = true;
                                changed = true;
                            }
                            Notice::Ended => {
                                if !ended {
                                    ended = true;
                                    let _ = win.emit("player-ended", session);
                                }
                            }
                            Notice::Input(value) => {
                                if value == "move" {
                                    if last_move.elapsed() < Duration::from_millis(120) {
                                        continue;
                                    }
                                    last_move = Instant::now();
                                }
                                if !crate::pip::surface_input(&win, &value) {
                                    let _ = win.emit("native-input", value);
                                }
                            }
                        }
                    }
                    if ready
                        && (changed
                            || refreshed.elapsed()
                                >= Duration::from_millis(if paused { 1200 } else { 150 }))
                    {
                        let time = e.time();
                        paused = time.paused;
                        if e.get("eof-reached") == "yes" {
                            if !ended {
                                ended = true;
                                let _ = win.emit("player-ended", session);
                            }
                        } else {
                            ended = false
                        }
                        let _ = win.emit(
                            "player-time",
                            Message {
                                session,
                                value: &time,
                            },
                        );
                        refreshed = Instant::now();
                    }
                }
            })
            .map_err(|_| "engine-init")?;
        Ok(Self {
            surface,
            channel,
            desired,
            #[cfg(not(windows))]
            cursor_hidden: AtomicBool::new(false),
        })
    }
    // A slow network open must never replace a newer local video, or start
    // playing after the user has already returned to the library.
    pub fn request(&self, id: u64) {
        *self.desired.lock().unwrap() = Some(id);
    }
    pub fn cancel(&self, id: u64) -> Result<()> {
        let mut desired = self.desired.lock().unwrap();
        if *desired == Some(id) {
            *desired = None;
        }
        self.send(Action::Close(id))
    }
    pub fn send(&self, action: Action) -> Result<()> {
        self.channel.send(action).map_err(|_| "engine-init".into())
    }
    #[cfg(windows)]
    pub fn set_cursor_hidden(&self, _win: &WebviewWindow, hidden: bool) -> Result<()> {
        if self.surface.set_cursor_hidden(hidden) {
            self.send(Action::CursorHidden(hidden))?;
        }
        Ok(())
    }
    #[cfg(not(windows))]
    pub fn set_cursor_hidden(&self, win: &WebviewWindow, hidden: bool) -> Result<()> {
        if self.cursor_hidden.load(Ordering::Relaxed) != hidden {
            win.set_cursor_visible(!hidden).map_err(|_| "surface")?;
            self.cursor_hidden.store(hidden, Ordering::Relaxed);
        }
        Ok(())
    }
    pub fn place(
        &self,
        win: &WebviewWindow,
        rect: Rect,
        cutouts: Vec<Rect>,
        cursor_hidden: bool,
    ) -> Result<()> {
        let size = win.inner_size().map_err(|_| "surface")?;
        let rect = rect.constrain(size.width, size.height);
        self.surface.place(rect, rect.cutouts(cutouts))?;
        self.set_cursor_hidden(win, cursor_hidden && rect.width > 0 && rect.height > 0)
    }
}
