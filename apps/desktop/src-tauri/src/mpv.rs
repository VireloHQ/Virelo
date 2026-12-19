//! Minimal bindings to the libmpv 2 client ABI. A single worker owns this
//! handle. No script, arbitrary property, filesystem or URL command is exposed.
use crate::{stream, Result};
use libloading::Library;
use serde::Serialize;
use std::{
    ffi::{c_char, c_void, CStr, CString},
    path::Path,
    ptr,
    sync::Arc,
};

type Handle = *mut c_void;
type Str = *const c_char;
type Open = unsafe extern "C" fn(Handle, Str, *mut stream::Info) -> i32;

#[repr(C)]
struct Event {
    kind: i32,
    error: i32,
    request: u64,
    data: Handle,
}
#[repr(C)]
struct Message {
    count: i32,
    args: *const Str,
}
#[repr(C)]
struct End {
    reason: i32,
    error: i32,
}

macro_rules! bindings {
    ($($name:ident($($arg:ty),*) -> $ret:ty;)+) => {
        struct Api { $($name:unsafe extern "C" fn($($arg),*) -> $ret,)+ _lib:Library }
        impl Api {
            fn load(path:&Path)->Result<Self> {
                // In installed builds the path is app-owned on Windows and macOS.
                let lib=unsafe{Library::new(path)}.map_err(|error| { if cfg!(debug_assertions){ eprintln!("Cannot load libmpv: {error}"); } "engine-missing" })?;
                Ok(Self{$($name:unsafe{*lib.get(concat!(stringify!($name),"\0").as_bytes()).map_err(|_|"engine-version")?},)+ _lib:lib})
            }
        }
    }
}
bindings! {
    mpv_create()->Handle;
    mpv_initialize(Handle)->i32;
    mpv_terminate_destroy(Handle)->();
    mpv_client_api_version()->std::ffi::c_ulong;
    mpv_set_option_string(Handle,Str,Str)->i32;
    mpv_command(Handle,*const Str)->i32;
    mpv_set_property_string(Handle,Str,Str)->i32;
    mpv_get_property_string(Handle,Str)->*mut c_char;
    mpv_free(Handle)->();
    mpv_wait_event(Handle,f64)->*const Event;
    mpv_stream_cb_add_ro(Handle,Str,Handle,Open)->i32;
}
pub enum Notice {
    Ready,
    Loaded,
    Ended,
    Failed,
    Input(String),
}
#[derive(Serialize)]
pub struct Track {
    id: i64,
    name: String,
    lang: String,
    codec: String,
    kind: String,
}
#[derive(Serialize)]
pub struct Chapter {
    title: String,
    time: f64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Details {
    tracks: Vec<Track>,
    chapters: Vec<Chapter>,
    pub width: i64,
    pub height: i64,
    video_codec: String,
    audio_codec: String,
    fps: f64,
    hwdec: String,
    container: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Time {
    pub position: f64,
    pub duration: f64,
    pub paused: bool,
    pub buffering: bool,
    pub audio: i64,
    pub subtitle: i64,
    pub dropped: i64,
    pub speed: f64,
    pub volume: f64,
    pub muted: bool,
}

pub struct Engine {
    api: Api,
    handle: Handle,
    tickets: Box<stream::Tickets>,
    serial: u64,
    _keep: Arc<crate::surface::Surface>,
}
impl Engine {
    pub fn new(path: &Path, surface: Arc<crate::surface::Surface>) -> Result<Self> {
        let api = Api::load(path)?;
        let version = unsafe { (api.mpv_client_api_version)() };
        if version >> 16 != 2 {
            return Err("engine-version".into());
        }
        let handle = unsafe { (api.mpv_create)() };
        if handle.is_null() {
            return Err("engine-init".into());
        }
        let this = Self {
            api,
            handle,
            tickets: Box::default(),
            serial: 0,
            _keep: surface,
        };
        for (k, v) in [
            ("config", "no"),
            ("load-scripts", "no"),
            ("ytdl", "no"),
            ("osc", "no"),
            ("input-default-bindings", "no"),
            ("input-terminal", "no"),
            ("terminal", "no"),
            ("access-references", "no"),
            ("autoload-files", "no"),
            ("sub-auto", "no"),
            ("audio-file-auto", "no"),
            ("save-position-on-quit", "no"),
            ("resume-playback", "no"),
            ("keep-open", "yes"),
            ("idle", "yes"),
            ("osd-level", "0"),
            ("hwdec", hardware(true)),
            ("volume-max", "100"),
            ("demuxer-max-bytes", "96MiB"),
            ("demuxer-max-back-bytes", "32MiB"),
        ] {
            this.option(k, v)?;
        }
        #[cfg(windows)]
        {
            this.option("wid", &this._keep.id.to_string())?;
            // Reuse the embedded swapchain across playlist items. The parent
            // stays hidden until the UI has supplied a viewport.
            this.option("force-window", "immediate")?;
            this.option("vo", "gpu-next,gpu")?;
            this.option("window-dragging", "no")?;
            this.option("input-vo-keyboard", "yes")?;
        }
        #[cfg(not(windows))]
        {
            this.option("vo", "libmpv")?;
        }
        #[cfg(debug_assertions)]
        if std::env::var_os("VIRELO_TEST_PROFILE").is_some() {
            this.option("ao", "null")?;
        }
        if unsafe { (this.api.mpv_initialize)(handle) } < 0 {
            return Err("engine-init".into());
        }
        let cb = unsafe {
            (this.api.mpv_stream_cb_add_ro)(
                handle,
                c"virelomedia".as_ptr(),
                (&*this.tickets as *const stream::Tickets).cast_mut().cast(),
                stream::open,
            )
        };
        if cb < 0 {
            return Err("engine-version".into());
        }
        this._keep.attach(handle, &this.api._lib)?;
        #[cfg(windows)]
        {
            this.command(&["define-section","virelo","MBTN_LEFT script-message toggle\nMBTN_LEFT_DBL script-message fullscreen\nMBTN_RIGHT script-message settings\nMOUSE_MOVE script-message move\nWHEEL_UP script-message louder\nWHEEL_DOWN script-message quieter\nSPACE script-message toggle\nf script-message fullscreen\nESC script-message back\nRIGHT script-message forward\nLEFT script-message rewind","force"])?;
            this.command(&["enable-section", "virelo"])?;
        }
        Ok(this)
    }
    fn option(&self, k: &str, v: &str) -> Result<()> {
        let key = CString::new(k).unwrap();
        let value = CString::new(v).unwrap();
        let status =
            unsafe { (self.api.mpv_set_option_string)(self.handle, key.as_ptr(), value.as_ptr()) };
        // The macOS binary omits scripting entirely. Ignore only missing
        // switches for those compiled-out features, never a rejected value.
        const OPTION_NOT_FOUND: i32 = -5;
        if cfg!(target_os = "macos")
            && status == OPTION_NOT_FOUND
            && v == "no"
            && matches!(k, "load-scripts" | "ytdl" | "osc")
        {
            return Ok(());
        }
        if status < 0 {
            eprintln!("Virelo cannot configure the video engine option {k}");
            return Err("engine-version".into());
        }
        Ok(())
    }
    pub fn command(&self, args: &[&str]) -> Result<()> {
        let parts: Vec<_> = args
            .iter()
            .map(|s| CString::new(*s))
            .collect::<std::result::Result<_, _>>()
            .map_err(|_| "invalid-action")?;
        let mut raw: Vec<_> = parts.iter().map(|s| s.as_ptr()).collect();
        raw.push(ptr::null());
        if unsafe { (self.api.mpv_command)(self.handle, raw.as_ptr()) } < 0 {
            return Err("playback-error".into());
        }
        Ok(())
    }
    pub fn set(&self, key: &str, value: &str) -> Result<()> {
        let k = CString::new(key).map_err(|_| "invalid-action")?;
        let v = CString::new(value).map_err(|_| "invalid-action")?;
        if unsafe { (self.api.mpv_set_property_string)(self.handle, k.as_ptr(), v.as_ptr()) } < 0 {
            return Err("invalid-action".into());
        }
        Ok(())
    }
    pub fn get(&self, key: &str) -> String {
        let k = CString::new(key).unwrap();
        let p = unsafe { (self.api.mpv_get_property_string)(self.handle, k.as_ptr()) };
        if p.is_null() {
            return String::new();
        }
        let value = unsafe { CStr::from_ptr(p) }
            .to_string_lossy()
            .chars()
            .take(256)
            .collect();
        unsafe { (self.api.mpv_free)(p.cast()) };
        value
    }
    fn seconds(&self, key: &str) -> f64 {
        self.get(key)
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite())
            .unwrap_or_default()
    }
    fn integer(&self, key: &str) -> i64 {
        self.get(key).parse().unwrap_or_default()
    }
    pub fn time(&self) -> Time {
        Time {
            position: self.seconds("time-pos"),
            duration: self.seconds("duration"),
            paused: self.get("pause") == "yes",
            buffering: self.get("paused-for-cache") == "yes",
            audio: self.integer("aid"),
            subtitle: self.integer("sid"),
            dropped: self.integer("frame-drop-count") + self.integer("decoder-frame-drop-count"),
            speed: self.seconds("speed"),
            volume: self.seconds("volume"),
            muted: self.get("mute") == "yes",
        }
    }
    pub fn details(&self) -> Details {
        let tracks = (0..self.integer("track-list/count").min(256))
            .map(|i| {
                let k = |key: &str| format!("track-list/{i}/{key}");
                Track {
                    id: self.integer(&k("id")),
                    name: self.get(&k("title")),
                    lang: self.get(&k("lang")),
                    codec: self.get(&k("codec")),
                    kind: self.get(&k("type")),
                }
            })
            .collect();
        let chapters = (0..self.integer("chapter-list/count").min(2000))
            .map(|i| Chapter {
                title: self.get(&format!("chapter-list/{i}/title")),
                time: self.seconds(&format!("chapter-list/{i}/time")),
            })
            .collect();
        Details {
            tracks,
            chapters,
            width: self.integer("width"),
            height: self.integer("height"),
            video_codec: self.get("video-format"),
            audio_codec: self.get("audio-codec-name"),
            fps: self.seconds("container-fps"),
            hwdec: self.get("hwdec-current"),
            container: self.get("file-format"),
        }
    }
    pub fn play(&mut self, input: stream::Input, extension: &str, position: f64) -> Result<()> {
        self.serial += 1;
        let url = self.tickets.put(self.serial, input, extension);
        self.set("pause", "no")?;
        self.set("start", &format!("{position:.3}"))?;
        self.command(&["loadfile", &url, "replace"])
    }
    pub fn subtitle(&mut self, input: stream::Input, extension: &str) -> Result<()> {
        self.serial += 1;
        let url = self.tickets.put(self.serial, input, extension);
        self.command(&["sub-add", &url, "select"])
    }
    pub fn stop(&self) {
        self.tickets.clear();
        let _ = self.command(&["stop"]);
    }
    pub fn notice(&self) -> Option<Notice> {
        loop {
            let ev = unsafe { &*(self.api.mpv_wait_event)(self.handle, 0.0) };
            match ev.kind {
                0 => return None,
                7 if !ev.data.is_null() => {
                    let end = unsafe { &*ev.data.cast::<End>() };
                    if end.reason == 4 {
                        return Some(Notice::Failed);
                    }
                    if end.reason == 0 {
                        return Some(Notice::Ended);
                    }
                }
                8 => return Some(Notice::Loaded),
                16 if !ev.data.is_null() => {
                    let msg = unsafe { &*ev.data.cast::<Message>() };
                    if msg.count > 0 {
                        return Some(Notice::Input(
                            unsafe { CStr::from_ptr(*msg.args) }
                                .to_string_lossy()
                                .to_string(),
                        ));
                    }
                }
                21 => return Some(Notice::Ready),
                _ => {}
            }
        }
    }
}
impl Drop for Engine {
    fn drop(&mut self) {
        self._keep.detach();
        unsafe { (self.api.mpv_terminate_destroy)(self.handle) }
    }
}

pub fn hardware(requested: bool) -> &'static str {
    let software = cfg!(target_os = "linux")
        && (std::env::var_os("LIBGL_ALWAYS_SOFTWARE").is_some_and(|v| v == "1")
            || std::env::var_os("VIRELO_VIDEO_OUTPUT").is_some_and(|v| v == "software")
            || std::env::var_os("WSL_DISTRO_NAME").is_some());
    if !requested || software {
        "no"
    } else {
        "auto-safe"
    }
}
