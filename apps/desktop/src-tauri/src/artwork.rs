//! Lazy, bounded thumbnail work. A folder scan never waits for a decoder.
//! Only the selected media ID can be requested. No filesystem URL is exposed.
use crate::{
    library::{visible, Library},
    runtime::{child, Runtime},
    App, Result,
};
use std::{
    io::Read,
    path::Path,
    process::Stdio,
    sync::{mpsc, Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{http::Response, AppHandle, Emitter, Manager, UriSchemeResponder};

pub struct Artwork(mpsc::SyncSender<Job>);
struct Job {
    id: i64,
    animated: bool,
    reply: Box<dyn FnOnce(Option<Vec<u8>>) + Send>,
}
fn respond(reply: UriSchemeResponder, data: Option<Vec<u8>>) {
    let kind = data.as_ref().and_then(|data| {
        if data.starts_with(&[0xff, 0xd8, 0xff]) {
            Some("image/jpeg")
        } else if data.starts_with(b"\x89PNG\r\n\x1a\n") {
            Some("image/png")
        } else if data.get(8..12) == Some(b"WEBP") {
            Some("image/webp")
        } else {
            None
        }
    });
    let status = if kind.is_some() { 200 } else { 404 };
    reply.respond(
        Response::builder()
            .status(status)
            .header("Content-Type", kind.unwrap_or("text/plain"))
            .header("X-Content-Type-Options", "nosniff")
            .header("Cache-Control", "no-store")
            .body(if status == 200 { data.unwrap() } else { vec![] })
            .unwrap(),
    );
}
impl Artwork {
    pub fn new(app: AppHandle) -> Self {
        let (tx, rx) = mpsc::sync_channel::<Job>(100);
        let rx = Arc::new(Mutex::new(rx));
        for _ in 0..3 {
            let (rx, app) = (rx.clone(), app.clone());
            std::thread::spawn(move || loop {
                let job = { rx.lock().unwrap().recv() };
                let Ok(Job {
                    id,
                    reply,
                    animated,
                }) = job
                else {
                    break;
                };
                let Some(state) = app.try_state::<App>() else {
                    reply(None);
                    continue;
                };
                let data = if animated {
                    animated_preview(&state.library, &state.runtime, id).ok()
                } else {
                    local(&state.library, &state.runtime, id, &app).ok()
                };
                reply(data);
            });
        }
        Self(tx)
    }
    pub fn request(&self, raw: &str, reply: UriSchemeResponder) {
        let mut parts = raw.trim_start_matches('/').split('_');
        let (Some(source), Some(id)) = (
            parts.next().and_then(|s| s.parse::<u64>().ok()),
            parts.next().and_then(|s| s.parse::<i64>().ok()),
        ) else {
            return respond(reply, None);
        };
        if source != 0 || id == 0 {
            return respond(reply, None);
        }
        let animated = parts.next() == Some("preview");
        self.enqueue(Job {
            id,
            animated,
            reply: Box::new(move |data| respond(reply, data)),
        });
    }
    fn enqueue(&self, job: Job) {
        if let Err(e) = self.0.try_send(job) {
            let job = match e {
                mpsc::TrySendError::Full(j) | mpsc::TrySendError::Disconnected(j) => j,
            };
            (job.reply)(None);
        }
    }
}

#[tauri::command]
pub async fn thumbnail(
    service: tauri::State<'_, Artwork>,
    id: i64,
) -> Result<tauri::ipc::Response> {
    let (tx, rx) = mpsc::sync_channel(1);
    service.enqueue(Job {
        id,
        animated: false,
        reply: Box::new(move |data| {
            let _ = tx.send(data);
        }),
    });
    let data = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten())
        .await
        .map_err(|_| "thumbnail")?
        .ok_or("thumbnail")?;
    Ok(tauri::ipc::Response::new(data))
}

// A short in-memory fallback for containers the OS webview cannot decode.
// It uses the thumbnail worker limit and never starts the main player.
fn animated_preview(library: &Library, runtime: &Runtime, id: i64) -> Result<Vec<u8>> {
    let file = library.file(id)?;
    let data = run(
        &runtime.tool("ffmpeg"),
        &[
            "-nostdin",
            "-loglevel",
            "error",
            "-threads",
            "2",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            FORMATS,
            "-i",
            &visible(&file),
            "-map",
            "0:v:0",
            "-an",
            "-sn",
            "-t",
            "6",
            "-vf",
            "fps=8,scale=320:240:force_original_aspect_ratio=decrease:force_divisible_by=2",
            "-c:v",
            "libwebp_anim",
            "-compression_level",
            "1",
            "-q:v",
            "60",
            "-loop",
            "0",
            "-f",
            "webp",
            "pipe:1",
        ],
        4 * 1024 * 1024,
    )?;
    if library.file(id)? != file {
        return Err("missing".into());
    }
    Ok(data)
}

fn local(library: &Library, runtime: &Runtime, id: i64, app: &AppHandle) -> Result<Vec<u8>> {
    let file = library.file(id)?;
    if let Some(data) = library.thumbnail(id)? {
        return Ok(data);
    }
    let path = visible(&file);
    let probe = run(
        &runtime.tool("ffprobe"),
        &[
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            FORMATS,
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height:format=duration",
            "-of",
            "json",
            "-i",
            &path,
        ],
        32768,
    )?;
    let info: serde_json::Value = serde_json::from_slice(&probe).map_err(|_| "probe")?;
    let size = &info["streams"][0];
    let duration = info["format"]["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|n| n.is_finite() && *n > 0.)
        .unwrap_or(0.);
    let (w, h) = (
        size["width"].as_i64().unwrap_or_default(),
        size["height"].as_i64().unwrap_or_default(),
    );
    library.metadata(id, duration, w, h)?;
    let _ = app.emit("metadata", (id, duration, w, h));
    let frame = |at: f64| {
        run(
            &runtime.tool("ffmpeg"),
            &[
                "-nostdin",
                "-loglevel",
                "error",
                "-threads",
                "2",
                "-protocol_whitelist",
                "file",
                "-format_whitelist",
                FORMATS,
                "-ss",
                &format!("{at:.3}"),
                "-i",
                &path,
                "-map",
                "0:v:0",
                "-an",
                "-sn",
                "-frames:v",
                "1",
                "-vf",
                "scale=640:400:force_original_aspect_ratio=decrease:force_divisible_by=2",
                "-threads",
                "1",
                "-q:v",
                "4",
                "-c:v",
                "mjpeg",
                "-f",
                "image2pipe",
                "pipe:1",
            ],
            2_000_000,
        )
    };
    let data = frame((duration * 0.12).min(50.)).or_else(|_| frame(0.))?;
    if library.file(id)? != file {
        return Err("missing".into());
    }
    library.cache(id, &data)?;
    Ok(data)
}

const FORMATS:&str="mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,asf,flv,mpeg,mpegts,ogg,rm,mxf,h264,hevc,av1,mpegvideo";
fn run(program: &Path, args: &[&str], limit: u64) -> Result<Vec<u8>> {
    let mut process = child(program)
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "tools-missing")?;
    let mut out = process.stdout.take().unwrap().take(limit + 1);
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        out.read_to_end(&mut bytes).map(|_| bytes)
    });
    let start = Instant::now();
    let ok = loop {
        match process.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) if start.elapsed() < Duration::from_secs(12) => {
                std::thread::sleep(Duration::from_millis(15))
            }
            _ => {
                let _ = process.kill();
                let _ = process.wait();
                break false;
            }
        }
    };
    let bytes = reader.join().ok().and_then(|r| r.ok()).ok_or("thumbnail")?;
    if !ok || bytes.is_empty() || bytes.len() as u64 > limit {
        return Err("thumbnail".into());
    }
    Ok(bytes)
}
