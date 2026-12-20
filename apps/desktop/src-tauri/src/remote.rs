//! An untrusted server only supplies typed data. No remote document, cookies
//! or redirect target are passed to the privileged desktop WebView or libmpv.
use crate::{
    library::{Filter, Folder, Page, Playlist, Video, EXTENSIONS},
    App, Result,
};
use reqwest::{
    blocking::{Client, RequestBuilder, Response},
    header::{CONTENT_RANGE, COOKIE, RANGE, SET_COOKIE},
    redirect::Policy,
};
use serde_json::{json, Value};
use std::{
    io::{Read, Seek, SeekFrom},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{Manager, WebviewWindow};
use url::{Host, Url};

#[derive(Default)]
pub struct Connections {
    active: Mutex<Option<Arc<Server>>>,
    next: AtomicU64,
}
pub struct Server {
    id: u64,
    origin: String,
    client: Client,
    cookie: String,
    play: bool,
    closed: AtomicBool,
    local_manager: bool,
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
    })
}

impl Connections {
    pub fn get(&self, id: u64) -> Result<Arc<Server>> {
        self.active
            .lock()
            .map_err(|_| "busy")?
            .as_ref()
            .filter(|s| s.id == id && !s.closed.load(Ordering::Acquire))
            .cloned()
            .ok_or("signed-out".into())
    }
    fn connect(
        &self,
        address: &str,
        username: &str,
        password: &str,
        setup: bool,
        notice: u64,
    ) -> Result<Value> {
        if username.len() > 256
            || password.len() > 4096
            || username.trim().is_empty()
            || password.is_empty()
        {
            return Err("credentials".into());
        }
        let base = origin(address)?;
        if setup && !loopback(&base) {
            return Err("local-first".into());
        }
        let agent = client()?;
        let endpoint = if setup { "setup" } else { "login" };
        let response = check(
            agent
                .post(format!("{base}/api/auth/{endpoint}"))
                .header("X-Virelo-Request", "1")
                .json(
                    &json!({"username":username.trim(),"password":password,"noticeVersion":notice}),
                )
                .send(),
        )
        .map_err(|e| {
            if e == "signed-out" {
                "credentials".into()
            } else {
                e
            }
        })?;
        let cookie = response
            .headers()
            .get_all(SET_COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .find_map(|s| s.split(';').next()?.strip_prefix("virelo_session="))
            .filter(|s| {
                s.len() == 43
                    && s.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            })
            .ok_or("not-virelo")?
            .to_string();
        let data = json_body(response)?;
        let user = &data["user"];
        if !user.is_object() {
            return Err("not-virelo".into());
        }
        let play = user["permissions"]["play"] == true;
        let id = self.next.fetch_add(1, Ordering::SeqCst) + 1;
        let local_manager = loopback(&base)
            && data["localAccess"] == true
            && user["permissions"]["manageLibraries"] == true;
        let server = Arc::new(Server {
            id,
            client: agent,
            origin: base.clone(),
            cookie: format!("virelo_session={cookie}"),
            play,
            local_manager,
            closed: AtomicBool::new(false),
        });
        let old = self.active.lock().map_err(|_| "busy")?.replace(server);
        if let Some(old) = old {
            old.sign_out()
        }
        Ok(
            json!({"id":id,"address":base,"name":string(user,"displayName"),"play":play,"admin":user["isAdmin"]==true,"canAdd":local_manager,
            "monitoring":data["monitoring"]["enabled"]==true,"canScan":user["permissions"]["scanLibraries"]==true}),
        )
    }
    pub fn disconnect(&self, id: u64) -> Result<()> {
        let mut current = self.active.lock().map_err(|_| "busy")?;
        if current.as_ref().is_some_and(|s| s.id == id) {
            let server = current.take().unwrap();
            drop(current);
            server.sign_out();
        }
        Ok(())
    }
}
impl Server {
    // This session belongs to the full UI. Never replace or sign out the
    // separate account selected in the lightweight library.
    pub fn for_view(origin: String, token: &str) -> Result<Arc<Self>> {
        if token.len() != 43
            || !token
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Err("signed-out".into());
        }
        let server = Arc::new(Self {
            id: 0,
            origin,
            client: client()?,
            cookie: format!("virelo_session={token}"),
            play: true,
            local_manager: false,
            closed: AtomicBool::new(false),
        });
        server.status()?;
        Ok(server)
    }
    pub fn revoke(&self) {
        self.closed.store(true, Ordering::Release);
    }
    pub fn address(&self) -> &str {
        &self.origin
    }
    pub fn can_add(&self, url: &str) -> bool {
        self.origin == url && self.local_manager && !self.closed.load(Ordering::Acquire)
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
    fn sign_out(&self) {
        let request = self.request("POST", "auth/logout");
        self.closed.store(true, Ordering::Release);
        if let Ok(r) = request {
            let _ = r.timeout(Duration::from_secs(3)).send();
        }
    }
    fn get(&self, route: &str) -> Result<Value> {
        json_body(check(self.request("GET", route)?.send())?)
    }
    pub fn post(&self, route: &str, value: Value) -> Result<()> {
        check(self.request("POST", route)?.json(&value).send())?;
        Ok(())
    }
    pub fn status(&self) -> Result<()> {
        let reply = self.get("auth/status")?;
        if reply["user"].is_null() || (self.play && reply["user"]["permissions"]["play"] != true) {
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
    pub fn cover(&self, id: i64) -> Result<Vec<u8>> {
        let r = check(
            self.request("GET", &format!("media/{id}/artwork/thumbnail"))?
                .send(),
        )?;
        let data = bytes(r, 4 * 1024 * 1024)?;
        if self.closed.load(Ordering::Acquire) {
            return Err("signed-out".into());
        }
        Ok(data)
    }
    pub fn sources(&self) -> Result<(Vec<Folder>, Vec<Playlist>)> {
        let folders = self
            .get("libraries")?
            .as_array()
            .ok_or("not-virelo")?
            .iter()
            .map(|v| Folder {
                id: number(v, "id"),
                name: string(v, "label"),
                path: String::new(),
                count: -1,
                missing: false,
            })
            .collect();
        let lists = self
            .get("playlists")?
            .as_array()
            .ok_or("not-virelo")?
            .iter()
            .map(|v| Playlist {
                id: number(v, "id"),
                name: string(v, "name"),
                count: number(v, "itemCount"),
                revision: number(v, "revision"),
            })
            .collect();
        Ok((folders, lists))
    }
    pub fn entries(&self, id: i64) -> Result<Vec<crate::library::Entry>> {
        let rows: Vec<crate::library::Entry> =
            serde_json::from_value(self.get("folders")?).map_err(|_| "not-virelo")?;
        Ok(rows.into_iter().filter(|e| e.library_id == id).collect())
    }
    pub fn page(&self, f: Filter) -> Result<Page> {
        let mut offset = f.offset.unwrap_or_default() as usize;
        let limit = f.limit.unwrap_or(100).clamp(1, 200) as usize;
        let (data, more) = if let Some(id) = f.playlist {
            (self.get(&format!("playlists/{id}"))?["items"].take(), false)
        } else if f.kind.as_deref() == Some("shorts") {
            let data = self.get(&format!(
                "shorts?limit={}&offset={offset}&seed=1",
                limit.min(50)
            ))?;
            let rows = data["items"].as_array().ok_or("not-virelo")?;
            return Ok(Page {
                items: rows.iter().map(item).collect::<Result<_>>()?,
                total: number(&data, "total").max(0) as usize,
            });
        } else if matches!(f.kind.as_deref(), Some("history" | "resume")) {
            (self.get("home")?["continueWatching"].take(), false)
        } else {
            let mut query = url::form_urlencoded::Serializer::new(String::new());
            if let Some(id) = f.folder {
                query.append_pair("libraryId", &id.to_string());
            }
            if let Some(path) = &f.directory {
                query.append_pair("folder", path);
            }
            if let Some(s) = &f.search {
                query.append_pair("search", s);
            }
            if f.kind.as_deref() == Some("favorites") {
                query.append_pair("liked", "1");
            }
            query
                .append_pair(
                    "sort",
                    match f.sort.as_deref() {
                        Some("name") => "title",
                        Some(sort) => sort,
                        None => "newest",
                    },
                )
                .append_pair("offset", &offset.to_string())
                .append_pair("limit", &(limit + 1).to_string());
            (self.get(&format!("media?{}", query.finish()))?, true)
        };
        let rows = data.as_array().ok_or("not-virelo")?;
        let total = if more {
            let n = offset + rows.len();
            offset = 0;
            n
        } else {
            rows.len()
        };
        let items = rows
            .iter()
            .skip(offset)
            .take(limit)
            .map(item)
            .collect::<Result<_>>()?;
        Ok(Page { items, total })
    }
    pub fn playlist(
        &self,
        action: &str,
        id: Option<i64>,
        name: Option<String>,
        ids: &[i64],
        revision: Option<i64>,
    ) -> Result<()> {
        if action == "create" {
            return self.post("playlists", json!({"name":name,"mediaIds":ids}));
        }
        let route = format!("playlists/{}", id.ok_or("missing")?);
        let revision = revision.ok_or("conflict")?;
        let request = match action {
            "rename" => self
                .request("PATCH", &route)?
                .json(&json!({"revision":revision,"name":name})),
            "delete" => self
                .request("DELETE", &route)?
                .json(&json!({"revision":revision})),
            "add" | "replace" => self
                .request("PATCH", &route)?
                .json(&json!({"revision":revision,"mediaIds":ids,"append":action=="add"})),
            "remove" => {
                let data = self.get(&route)?;
                if data["unavailableCount"].as_i64() != Some(0) {
                    return Err("conflict".into());
                }
                let remaining: Vec<_> = data["items"]
                    .as_array()
                    .ok_or("missing")?
                    .iter()
                    .map(|v| number(v, "id"))
                    .filter(|id| !ids.contains(id))
                    .collect();
                self.request("PATCH", &route)?
                    .json(&json!({"revision":revision,"mediaIds":remaining}))
            }
            _ => return Err("invalid-action".into()),
        };
        check(request.send())?;
        Ok(())
    }
    pub fn stream(self: Arc<Self>, id: i64) -> Result<(crate::stream::Input, String)> {
        if !self.play || id < 1 {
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

#[tauri::command]
pub async fn probe(address: String) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move||{
        let base=origin(&address)?;
        let data=json_body(check(client()?.get(format!("{base}/api/auth/status")).send())?)?;
        let setup=data["setupRequired"].as_bool().ok_or("not-virelo")?;
        if !data["localAccess"].is_boolean()||!data["user"].is_null(){return Err("not-virelo".into())}
        Ok(json!({"address":base,"setup":setup,"local":loopback(&base)&&data["localAccess"]==true,
          "insecure":base.starts_with("http:")&&!loopback(&base),
          "monitoring":data["monitoring"]["enabled"]==true,"notice":number(&data["monitoring"],"revision")}))
    }).await.map_err(|_|"connection")?
}
#[tauri::command]
pub async fn connect(
    win: WebviewWindow,
    address: String,
    username: String,
    password: String,
    setup: bool,
    notice: u64,
    accept_insecure: bool,
) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let base = origin(&address)?;
        if base.starts_with("http:") && !loopback(&base) && !accept_insecure {
            return Err("permission-required".into());
        }
        win.state::<App>()
            .connections
            .connect(&base, &username, &password, setup, notice)
    })
    .await
    .map_err(|_| "connection")?
}
#[tauri::command]
pub async fn disconnect(win: WebviewWindow, remote: u64) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || win.state::<App>().connections.disconnect(remote))
        .await
        .map_err(|_| "connection")?
}
pub async fn on_server<T: Send + 'static>(
    app: &App,
    id: u64,
    work: impl FnOnce(Arc<Server>) -> Result<T> + Send + 'static,
) -> Result<T> {
    let server = app.connections.get(id)?;
    tauri::async_runtime::spawn_blocking(move || work(server))
        .await
        .map_err(|_| "connection")?
}
#[tauri::command]
pub async fn check_session(app: tauri::State<'_, App>, remote: u64) -> Result<()> {
    on_server(&app, remote, |s| s.status()).await
}

#[tauri::command]
pub async fn remote_scan_running(app: tauri::State<'_, App>, remote: u64) -> Result<bool> {
    on_server(&app, remote, |s| {
        s.get("scan/status")?["running"]
            .as_bool()
            .ok_or_else(|| "not-virelo".into())
    })
    .await
}
