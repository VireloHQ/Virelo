//! An untrusted server only supplies typed data. No remote document, cookies
//! or redirect target are passed to the privileged desktop WebView or libmpv.
use crate::{
    library::{Video, EXTENSIONS},
    Result,
};
use reqwest::{
    blocking::{Client, RequestBuilder, Response},
    header::{CONTENT_RANGE, COOKIE, RANGE},
    redirect::Policy,
};
use serde_json::Value;
use std::{
    io::{Read, Seek, SeekFrom},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::Duration,
};
use url::{Host, Url};

pub struct Server {
    origin: String,
    client: Client,
    cookie: String,
    closed: AtomicBool,
}
pub fn origin(address: &str) -> Result<String> {
    let raw = address.trim();
    if raw.is_empty()
        || raw.len() > 1024
        || raw.contains(['@', '\\', '?', '#'])
        || raw.chars().any(char::is_control)
    {
        return Err("server-url".into());
    }
    let input = if !raw.contains("://") {
        format!("http://{raw}")
    } else {
        raw.into()
    };
    let mut parsed = Url::parse(&input).map_err(|_| "server-url")?;
    let local = match parsed.host() {
        Some(Host::Ipv4(ip)) => ip.is_private() || ip.is_loopback(),
        Some(Host::Ipv6(ip)) => ip.is_loopback() || ip.is_unique_local(),
        Some(Host::Domain(name)) => name == "localhost",
        None => false,
    };
    if !matches!(parsed.scheme(), "http" | "https")
        || parsed.path() != "/"
        || parsed.port() == Some(0)
        || parsed.host().is_none()
    {
        return Err("server-url".into());
    }
    if parsed.scheme() == "http" && !local {
        if raw.contains("://") {
            return Err("https-required".into());
        }
        parsed.set_scheme("https").map_err(|_| "server-url")?;
    }
    Ok(parsed.origin().ascii_serialization())
}
fn loopback(origin: &str) -> bool {
    let Ok(url) = Url::parse(origin) else {
        return false;
    };
    match url.host() {
        Some(Host::Ipv4(v)) => v.is_loopback(),
        Some(Host::Ipv6(v)) => v.is_loopback(),
        Some(Host::Domain(v)) => v == "localhost",
        _ => false,
    }
}
fn client() -> Result<Client> {
    Client::builder()
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(15))
        .redirect(Policy::none())
        .no_proxy()
        .build()
        .map_err(|_| "connection".into())
}
fn check(r: reqwest::Result<Response>) -> Result<Response> {
    let r = r.map_err(|_| "connection")?;
    match r.status().as_u16() {
        200..=299 => Ok(r),
        401 => Err("signed-out".into()),
        403 => Err("permission".into()),
        404 => Err("missing".into()),
        409 => Err("conflict".into()),
        429 => Err("try-later".into()),
        _ => Err("connection".into()),
    }
}
fn bytes(r: Response, max: u64) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    r.take(max + 1)
        .read_to_end(&mut out)
        .map_err(|_| "connection")?;
    if out.len() as u64 > max {
        return Err("response-too-large".into());
    }
    Ok(out)
}
fn json_body(r: Response) -> Result<Value> {
    serde_json::from_slice(&bytes(r, 16 * 1024 * 1024)?).map_err(|_| "not-virelo".into())
}
fn string(value: &Value, key: &str) -> String {
    value[key]
        .as_str()
        .unwrap_or_default()
        .chars()
        .take(500)
        .collect()
}
fn number(value: &Value, key: &str) -> i64 {
    value[key].as_i64().unwrap_or_default()
}
pub(crate) fn item(v: &Value) -> Result<Video> {
    let id = number(v, "id");
    if !(1..=9_007_199_254_740_991).contains(&id) {
        return Err("not-virelo".into());
    }
    Ok(Video {
        filename: string(v, "filename"),
        id,
        title: string(v, "title"),
        folder: string(v, "folder"),
        library_id: number(v, "library_id"),
        size: number(v, "size"),
        modified: v["mtime"].as_f64().unwrap_or(0.) as i64,
        duration: v["duration"].as_f64().unwrap_or(0.),
        position: v["progress_position"].as_f64().unwrap_or(0.),
        played: number(v, "progress_updated_at"),
        liked: number(v, "liked") == 1 || v["liked"] == true,
        width: number(v, "width"),
        height: number(v, "height"),
        visibility: Default::default(),
    })
}

// Sign-in belongs to the origin-locked Virelo view. The native player only
// receives a session scoped to the selected server when opening a stream.
pub fn verify_server(base: &str, accept_insecure: bool) -> Result<()> {
    if base.starts_with("http://") && !loopback(base) && !accept_insecure {
        return Err("permission-required".into());
    }
    let data = json_body(check(
        client()?.get(format!("{base}/api/auth/status")).send(),
    )?)?;
    if !data["setupRequired"].is_boolean()
        || !data["localAccess"].is_boolean()
        || !data["user"].is_null()
    {
        return Err("not-virelo".into());
    }
    Ok(())
}

impl Server {
    pub fn for_view(origin: String, token: &str) -> Result<Arc<Self>> {
        if token.len() != 43
            || !token
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Err("signed-out".into());
        }
        let server = Arc::new(Self {
            origin,
            client: client()?,
            cookie: format!("virelo_session={token}"),
            closed: AtomicBool::new(false),
        });
        server.status()?;
        Ok(server)
    }
    pub fn revoke(&self) {
        self.closed.store(true, Ordering::Release);
    }
    fn request(&self, method: &str, route: &str) -> Result<RequestBuilder> {
        if self.closed.load(Ordering::Acquire) {
            return Err("signed-out".into());
        }
        Ok(self
            .client
            .request(
                method.parse().map_err(|_| "invalid-action")?,
                format!("{}/api/{route}", self.origin),
            )
            .header(COOKIE, &self.cookie)
            .header("X-Virelo-Request", "1"))
    }
    fn get(&self, route: &str) -> Result<Value> {
        json_body(check(self.request("GET", route)?.send())?)
    }
    pub fn status(&self) -> Result<()> {
        let reply = self.get("auth/status")?;
        if reply["user"].is_null() || reply["user"]["permissions"]["play"] != true {
            self.closed.store(true, Ordering::Release);
            return Err("signed-out".into());
        }
        Ok(())
    }
    // Even a fully buffered clip must stop after an account or a library grant is revoked.
    pub fn check_media(&self, id: i64) -> Result<()> {
        check(self.request("HEAD", &format!("media/{id}/stream"))?.send())?;
        Ok(())
    }
    pub fn stream(self: Arc<Self>, id: i64) -> Result<(crate::stream::Input, String)> {
        if id < 1 {
            return Err("permission".into());
        }
        let media = self.get(&format!("media/{id}"))?;
        let file = string(&media, "filename");
        let ext = file.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
        let extension = if EXTENSIONS.contains(&ext.as_str()) {
            ext
        } else {
            "bin".into()
        };
        let mut reader = RangeReader {
            server: self,
            id,
            position: 0,
            size: 0,
            buffer: Vec::new(),
            start: 0,
        };
        reader.fill(262144)?;
        Ok((Box::new(reader), extension))
    }
}

// A seek discards only the bounded read buffer. The server checks the
// account and library permission on every request, including every new range.
struct RangeReader {
    server: Arc<Server>,
    id: i64,
    position: u64,
    size: u64,
    buffer: Vec<u8>,
    start: u64,
}
impl RangeReader {
    fn fill(&mut self, limit: u64) -> Result<()> {
        let start = self.position;
        let end = start.checked_add(limit - 1).ok_or("stream")?;
        let r = check(
            self.server
                .request("GET", &format!("media/{}/stream", self.id))?
                .header(RANGE, format!("bytes={start}-{end}"))
                .send(),
        )?;
        if r.status() != 206 {
            return Err("stream".into());
        }
        let range = r
            .headers()
            .get(CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.strip_prefix("bytes "))
            .ok_or("stream")?;
        let (span, total) = range.split_once('/').ok_or("stream")?;
        let total = total.parse::<u64>().map_err(|_| "stream")?;
        if total <= start || total > i64::MAX as u64 || self.size != 0 && self.size != total {
            return Err("stream".into());
        }
        let last = end.min(total - 1);
        if span != format!("{start}-{last}") {
            return Err("stream".into());
        }
        let data = bytes(r, limit)?;
        if data.len() as u64 != last - start + 1 {
            return Err("stream".into());
        }
        self.buffer = data;
        self.start = start;
        self.size = total;
        Ok(())
    }
}
impl Seek for RangeReader {
    fn seek(&mut self, pos: SeekFrom) -> std::io::Result<u64> {
        self.position = match pos {
            SeekFrom::Start(n) => Some(n),
            SeekFrom::Current(n) => self.position.checked_add_signed(n),
            SeekFrom::End(n) => self.size.checked_add_signed(n),
        }
        .ok_or_else(|| std::io::Error::other("invalid position"))?;
        Ok(self.position)
    }
}
impl Read for RangeReader {
    fn read(&mut self, dest: &mut [u8]) -> std::io::Result<usize> {
        if self.position >= self.size || dest.is_empty() {
            return Ok(0);
        }
        if self.server.closed.load(Ordering::Acquire) {
            return Err(std::io::Error::other("disconnected"));
        }
        if self.position < self.start || self.position >= self.start + self.buffer.len() as u64 {
            self.fill(2 * 1024 * 1024).map_err(std::io::Error::other)?;
        }
        let pos = (self.position - self.start) as usize;
        let count = dest.len().min(self.buffer.len() - pos);
        dest[..count].copy_from_slice(&self.buffer[pos..pos + count]);
        self.position += count as u64;
        Ok(count)
    }
}
