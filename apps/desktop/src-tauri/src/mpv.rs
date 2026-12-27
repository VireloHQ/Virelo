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

// The WebView applies linear gain. mpv cubes its percentage in player/audio.c.
pub fn mpv_volume(percent: f64) -> f64 {
    (percent / 100.).cbrt() * 100.
}

fn player_volume(mpv_percent: f64) -> f64 {
    ((mpv_percent / 100.).powi(3) * 100.).clamp(0., 100.)
}

#[test]
fn volume_matches_the_live_tv_gain() {
    for percent in [0., 1., 20., 50., 100.] {
        let mpv = mpv_volume(percent);
        assert!((player_volume(mpv) - percent).abs() < 1e-8);
        assert!(((mpv / 100.).powi(3) - percent / 100.).abs() < 1e-8);
    }
}

type Handle = *mut c_void;
type Str = *const c_char;
type Open = unsafe extern "C" fn(Handle, Str, *mut stream::Info) -> i32;

// mpv/client.h: the node union occupies eight bytes on our 64-bit targets.
#[repr(C)]
struct Node {
    value: u64,
    format: i32,
}
#[repr(C)]
struct NodeList {
    count: i32,
    values: *const Node,
    keys: *const Str,
}
#[repr(C)]
struct ByteArray {
    data: *const u8,
    len: usize,
}

// Safety: root is an owned, successful screenshot-raw result. All borrowed
// fields must be consumed before mpv_free_node_contents is called.
unsafe fn compact_pixels(root: &Node) -> Option<Vec<u8>> {
    if root.format != 8 {
        return None;
    }
    let map = (root.value as *const NodeList).as_ref()?;
    if !(1..=32).contains(&map.count) || map.values.is_null() || map.keys.is_null() {
        return None;
    }
    let field = |name: &[u8], format| {
        for i in 0..map.count as usize {
            let node = &*map.values.add(i);
            let key = *map.keys.add(i);
            if node.format == format && !key.is_null() && CStr::from_ptr(key).to_bytes() == name {
                return Some(node.value);
            }
        }
        None
    };
    let w = usize::try_from(field(b"w", 4)?).ok()?;
    let h = usize::try_from(field(b"h", 4)?).ok()?;
    let stride = usize::try_from(field(b"stride", 4)?).ok()?;
    let data = (field(b"data", 9)? as *const ByteArray).as_ref()?;
    if !(1..=32768).contains(&w)
        || !(1..=32768).contains(&h)
        || stride < w * 4
        || stride.checked_mul(h)? > data.len
        || data.data.is_null()
    {
        return None;
    }
    let name = field(b"format", 1)? as Str;
    if name.is_null() {
        return None;
    }
    let format = CStr::from_ptr(name).to_bytes();
    let red = match format {
        b"bgr0" | b"bgra" => 2,
        b"rgb0" | b"rgba" => 0,
        _ => return None,
    };
    let scale = (480. / w as f64).min(270. / h as f64).min(1.);
    let width = ((w as f64 * scale).round() as usize).max(1);
    let height = ((h as f64 * scale).round() as usize).max(1);
    let mut out = Vec::with_capacity(4 + width * height * 4);
    out.extend((width as u16).to_le_bytes());
    out.extend((height as u16).to_le_bytes());
    for y in 0..height {
        let row = data.data.add((y * h / height) * stride);
        for x in 0..width {
            let p = row.add((x * w / width) * 4);
            out.extend([*p.add(red), *p.add(1), *p.add(2 - red), 255]);
        }
    }
    Some(out)
}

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
    mpv_command_ret(Handle,*const Str,*mut Node)->i32;
    mpv_free_node_contents(*mut Node)->();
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
#[serde(rename_all = "camelCase")]
pub struct Track {
    id: i64,
    name: String,
    lang: String,
    codec: String,
    kind: String,
    is_default: bool,
    forced: bool,
    external: bool,
    channels: Option<i64>,
    channel_layout: String,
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
    display_aspect: f64,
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
            this.option("input-cursor", "yes")?;
            this.option("cursor-autohide", "no")?;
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
    // The small in-app dock needs DOM controls *over* the picture. Read only
    // from the current decoder. No screenshot file or second decoder.
    pub fn compact(&self) -> Result<Vec<u8>> {
        let args = [
            c"screenshot-raw".as_ptr(),
            c"subtitles".as_ptr(),
            ptr::null(),
        ];
        let mut node = Node {
            value: 0,
            format: 0,
        };
        unsafe {
            if (self.api.mpv_command_ret)(self.handle, args.as_ptr(), &mut node) < 0 {
                return Err("surface".into());
            }
            let result = compact_pixels(&node);
            (self.api.mpv_free_node_contents)(&mut node);
            result.ok_or_else(|| "surface".into())
        }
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
            volume: player_volume(self.seconds("volume")),
            muted: self.get("mute") == "yes",
        }
    }
    pub fn details(&self) -> Details {
        let tracks = (0..self.integer("track-list/count").min(256))
            .map(|i| {
                let k = |key: &str| format!("track-list/{i}/{key}");
                let kind = self.get(&k("type"));
                let channels = if kind == "audio" {
                    self.integer(&k("demux-channel-count"))
                } else {
                    0
                };
                let channel_layout = if kind == "audio" {
                    self.get(&k("demux-channels"))
                } else {
                    String::new()
                };
                Track {
                    id: self.integer(&k("id")),
                    name: self.get(&k("title")),
                    lang: self.get(&k("lang")),
                    codec: self.get(&k("codec")),
                    kind,
                    is_default: self.get(&k("default")) == "yes",
                    forced: self.get(&k("forced")) == "yes",
                    external: self.get(&k("external")) == "yes",
                    channels: (channels > 0).then_some(channels),
                    channel_layout,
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
            display_aspect: {
                let height = self.integer("dheight");
                if height > 0 {
                    self.integer("dwidth") as f64 / height as f64
                } else {
                    0.
                }
            },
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
        self.set("aid", "auto")?;
        self.set("sid", "no")?;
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

    pub fn pip_overlay(&self, overlay: Option<&(i32, i32, String)>) {
        if let Some((width, height, drawing)) = overlay {
            let _ = self.command(&[
                "osd-overlay",
                "1",
                "ass-events",
                drawing,
                &width.to_string(),
                &height.to_string(),
            ]);
        } else {
            let _ = self.command(&["osd-overlay", "1", "none", ""]);
        }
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
