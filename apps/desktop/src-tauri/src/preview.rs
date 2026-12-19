//! Read-only, bounded previews. Requests carry the same catalog IDs as
//! native playback. Paths and network destinations are never accepted.
use crate::{stream::Input, App, Result};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
};
use tauri::http::{Request, Response};
const LIMIT: u64 = 1024 * 1024;

fn span(header: Option<&str>, size: u64) -> Option<(u64, u64)> {
    let (first, last) = header
        .unwrap_or("bytes=0-")
        .strip_prefix("bytes=")?
        .split_once('-')?;
    let start = if first.is_empty() {
        size.saturating_sub(last.parse().ok()?)
    } else {
        first.parse().ok()?
    };
    let end = if last.is_empty() || first.is_empty() {
        size.checked_sub(1)?
    } else {
        last.parse::<u64>().ok()?.min(size.checked_sub(1)?)
    };
    (start <= end).then(|| (start, end.min(start.saturating_add(LIMIT - 1))))
}
pub fn serve(app: &App, req: Request<Vec<u8>>) -> Result<Response<Vec<u8>>> {
    let path = req.uri().path().trim_start_matches('/');
    let (source, id) = path.split_once('_').ok_or("missing")?;
    let source = source.parse::<u64>().map_err(|_| "missing")?;
    let id = id.parse::<i64>().map_err(|_| "missing")?;
    if id <= 0 {
        return Err("missing".into());
    }
    let (mut input, ext): (Input, String) = if source == 0 {
        let file = app.library.file(id)?;
        let ext = file
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        (Box::new(File::open(file).map_err(|_| "missing")?), ext)
    } else {
        app.connections.get(source)?.stream(id)?
    };
    let mime = match ext.as_str() {
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "ogv" => "video/ogg",
        "mov" => "video/quicktime",
        _ => "video/mp4",
    };
    let size = input.seek(SeekFrom::End(0)).map_err(|_| "missing")?;
    let Some((start, end)) = span(
        req.headers().get("range").and_then(|v| v.to_str().ok()),
        size,
    ) else {
        return Ok(Response::builder()
            .status(416)
            .header("Content-Range", format!("bytes */{size}"))
            .body(Vec::new())
            .unwrap());
    };
    let mut bytes = vec![0; (end - start + 1) as usize];
    input.seek(SeekFrom::Start(start)).map_err(|_| "stream")?;
    input.read_exact(&mut bytes).map_err(|_| "stream")?;
    Ok(Response::builder()
        .status(206)
        .header("Content-Type", mime)
        .header("Cache-Control", "no-store")
        .header("Accept-Ranges", "bytes")
        .header("Content-Length", bytes.len())
        .header("Content-Range", format!("bytes {start}-{end}/{size}"))
        .header("X-Content-Type-Options", "nosniff")
        .body(bytes)
        .unwrap())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preview_ranges_are_bounded() {
        assert_eq!(span(Some("bytes=-5"), 40), Some((35, 39)));
        assert_eq!(span(Some("bytes=5-"), LIMIT * 2), Some((5, 4 + LIMIT)));
        assert_eq!(span(Some("bytes=10-1"), 40), None);
        assert_eq!(span(Some("bytes=0-1,5-6"), 40), None);
        assert_eq!(span(None, 0), None);
    }
}
