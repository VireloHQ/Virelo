//! Only OS choices (dialog, drop, file association) grant access. The renderer
//! gets IDs, never an API to open an arbitrary path.
use crate::Result;
use rusqlite::{functions::FunctionFlags, params, Connection, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
    time::UNIX_EPOCH,
};
use walkdir::WalkDir;

pub const EXTENSIONS: &[&str] = &[
    "mp4", "m4v", "mkv", "webm", "avi", "mov", "wmv", "flv", "f4v", "mpg", "mpeg", "vob", "mts",
    "m2ts", "ts", "3gp", "ogv", "asf", "divx", "mxf", "rm", "rmvb", "av1", "m2v", "hevc", "h264",
];
pub const SUBTITLES: &[&str] = &["srt", "ass", "ssa", "vtt", "sub", "sup"];
pub fn allowed(path: &Path, types: &[&str]) -> bool {
    path.extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| types.iter().any(|t| s.eq_ignore_ascii_case(t)))
}
pub fn text(path: &Path) -> Result<&str> {
    path.to_str().ok_or("unsupported-path".into())
}
fn label(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_string()
}
pub fn visible(path: &Path) -> String {
    let s = path.to_string_lossy();
    #[cfg(windows)]
    if let Some(unc) = s.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{}", unc);
    }
    s.trim_start_matches(r"\\?\").to_string()
}
pub fn canonical(path: &Path) -> Result<PathBuf> {
    if !path.is_absolute() {
        return Err("access-denied".into());
    }
    let clean = path.canonicalize().map_err(|_| "missing")?;
    text(&clean)?;
    Ok(clean)
}
pub fn video_file(path: &Path, owner: Option<&Path>) -> Result<PathBuf> {
    let clean = canonical(path)?;
    if !allowed(path, EXTENSIONS)
        || !allowed(&clean, EXTENSIONS)
        || !clean.is_file()
        || owner.is_some_and(|folder| !clean.starts_with(folder) || clean != path)
    {
        return Err("access-denied".into());
    }
    Ok(clean)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Video {
    pub filename: String,
    pub id: i64,
    pub title: String,
    pub folder: String,
    pub library_id: i64,
    pub size: i64,
    pub modified: i64,
    pub duration: f64,
    pub position: f64,
    pub played: i64,
    pub liked: bool,
    pub width: i64,
    pub height: i64,
}
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Visibility {
    pub hide_on_home: bool,
    pub hide_in_shorts: bool,
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum VisibilitySurface {
    Home,
    Shorts,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: i64,
    pub name: String,
    pub count: i64,
    pub path: String,
    pub missing: bool,
    pub folder_labels: HashMap<String, String>,
    #[serde(flatten)]
    pub visibility: Visibility,
}
#[derive(Clone, Serialize)]
pub struct Playlist {
    pub id: i64,
    pub name: String,
    pub count: i64,
    pub revision: i64,
}
#[derive(Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Filter {
    pub directory: Option<String>,
    pub search: Option<String>,
    pub folder: Option<i64>,
    pub kind: Option<String>,
    pub playlist: Option<i64>,
    pub sort: Option<String>,
    pub seed: Option<u32>,
    pub offset: Option<u32>,
    pub limit: Option<u32>,
    #[serde(default)]
    pub home: bool,
    #[serde(default)]
    pub shorts: bool,
    #[serde(default)]
    pub recursive: bool,
}
#[derive(Serialize)]
pub struct Page {
    pub items: Vec<Video>,
    pub total: usize,
}

#[derive(Serialize, serde::Deserialize)]
pub struct Entry {
    pub library_id: i64,
    pub folder: String,
    pub count: i64,
}
struct Session {
    next: i64,
    files: HashMap<i64, (PathBuf, Video)>,
}
// A position never authorizes a file open. Require an OS grant each time,
// then match the canonical path and the same file revision.
fn resume_key(file: &Path, size: i64, modified: i64) -> [u8; 32] {
    Sha256::new()
        .chain_update(file.as_os_str().as_encoded_bytes())
        .chain_update(size.to_le_bytes())
        .chain_update(modified.to_le_bytes())
        .finalize()
        .into()
}
pub struct Library {
    conn: Mutex<Connection>,
    session: Mutex<Session>,
    pub scan: Mutex<()>,
}
fn stamp(info: &fs::Metadata) -> i64 {
    info.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |t| t.as_millis() as i64)
}
fn watchable(info: &fs::Metadata) -> bool {
    if info.file_type().is_symlink() {
        return false;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if info.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    true
}
fn visible_entries(root: &Path) -> impl Iterator<Item = walkdir::Result<walkdir::DirEntry>> {
    WalkDir::new(root)
        .follow_links(false)
        .follow_root_links(false)
        .into_iter()
        .filter_entry(|entry| {
            entry.depth() == 0
                || !entry.file_name().to_string_lossy().starts_with('.')
                    && !entry.file_type().is_symlink()
                    && (!cfg!(windows) || entry.metadata().map_or(true, |info| watchable(&info)))
        })
}
pub fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
fn title(path: &Path) -> String {
    path.file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}
fn escape(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}
fn err(_: rusqlite::Error) -> String {
    "library-error".into()
}

impl Library {
    pub fn open(dir: &Path) -> Result<Self> {
        fs::create_dir_all(dir).map_err(|_| "library-error")?;
        let db = Connection::open(dir.join("desktop.sqlite")).map_err(err)?;
        db.create_scalar_function(
            "shorts_rank",
            2,
            FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
            |args| {
                let id = args.get::<i64>(0)? as u32;
                let seed = args.get::<u32>(1)?;
                // Match the seeded order used by the Web and npm Shorts feeds.
                let mut hash = id ^ seed;
                hash = (hash ^ (hash >> 16)).wrapping_mul(0x7feb352d);
                hash = (hash ^ (hash >> 15)).wrapping_mul(0x846ca68b);
                Ok(i64::from(hash ^ (hash >> 16)))
            },
        )
        .map_err(err)?;
        db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
          CREATE TABLE IF NOT EXISTS desktop_preferences(key TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS folders(id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT UNIQUE NOT NULL, label TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS videos(
            id INTEGER PRIMARY KEY AUTOINCREMENT, owner INTEGER NOT NULL REFERENCES folders ON DELETE CASCADE,
            file TEXT UNIQUE NOT NULL, title TEXT NOT NULL, folder TEXT NOT NULL, bytes INTEGER, modified INTEGER,
            duration REAL DEFAULT 0, position REAL DEFAULT 0, played INTEGER DEFAULT 0, liked INTEGER DEFAULT 0,
            width INTEGER DEFAULT 0,height INTEGER DEFAULT 0, generation INTEGER DEFAULT 0);
          CREATE INDEX IF NOT EXISTS video_owner ON videos(owner);
          CREATE INDEX IF NOT EXISTS video_title ON videos(title COLLATE NOCASE);
          CREATE INDEX IF NOT EXISTS video_played ON videos(played DESC);
          CREATE TABLE IF NOT EXISTS folder_visibility(id INTEGER PRIMARY KEY REFERENCES folders ON DELETE CASCADE, hide_home INTEGER NOT NULL DEFAULT 0, hide_shorts INTEGER NOT NULL DEFAULT 0);
          CREATE TABLE IF NOT EXISTS folder_labels(owner INTEGER REFERENCES folders ON DELETE CASCADE, folder TEXT NOT NULL, label TEXT NOT NULL, PRIMARY KEY(owner,folder));
          CREATE TABLE IF NOT EXISTS file_positions(key BLOB PRIMARY KEY,position REAL NOT NULL,duration REAL NOT NULL,played INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS covers(id INTEGER PRIMARY KEY REFERENCES videos ON DELETE CASCADE, content BLOB NOT NULL);
          CREATE TRIGGER IF NOT EXISTS invalidate_cover AFTER UPDATE OF bytes,modified ON videos
            WHEN NEW.bytes<>OLD.bytes OR NEW.modified<>OLD.modified BEGIN DELETE FROM covers WHERE id=NEW.id; END;
          CREATE TABLE IF NOT EXISTS playlists(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1);
          CREATE TABLE IF NOT EXISTS members(list_id INTEGER REFERENCES playlists ON DELETE CASCADE,video_id INTEGER REFERENCES videos ON DELETE CASCADE,PRIMARY KEY(list_id,video_id));").map_err(err)?;
        let has_liked_at: bool = db
            .query_row("SELECT EXISTS(SELECT 1 FROM pragma_table_info('videos') WHERE name='liked_at')", [], |r| r.get(0))
            .map_err(err)?;
        if !has_liked_at {
            db.execute("ALTER TABLE videos ADD COLUMN liked_at INTEGER", []).map_err(err)?;
        }
        Ok(Self {
            conn: Mutex::new(db),
            session: Mutex::new(Session {
                next: -1,
                files: HashMap::new(),
            }),
            scan: Mutex::new(()),
        })
    }

    fn db(&self) -> Result<std::sync::MutexGuard<'_, Connection>> {
        self.conn.lock().map_err(|_| "library-error".into())
    }
    pub fn multiple_windows(&self, enabled: Option<bool>) -> Result<bool> {
        let db = self.db()?;
        if let Some(value) = enabled {
            db.execute(
                "INSERT INTO desktop_preferences VALUES ('multiple_windows', ?)
                 ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled",
                [value],
            ).map_err(err)?;
            return Ok(value);
        }
        db.query_row(
            "SELECT enabled FROM desktop_preferences WHERE key='multiple_windows'",
            [],
            |row| row.get(0),
        ).optional().map(|value| value.unwrap_or(true)).map_err(err)
    }

    pub fn temporary(&self, paths: &[PathBuf]) -> Result<Vec<Video>> {
        let mut list = Vec::new();
        let mut session = self.session.lock().map_err(|_| "library-error")?;
        for path in paths.iter().take(1000) {
            let Ok(file) = video_file(path, None) else {
                continue;
            };
            let Some(meta) = fs::metadata(&file).ok() else {
                continue;
            };
            if let Some(item)=self.db()?.query_row("SELECT id,title,folder,owner,bytes,modified,duration,position,played,liked,width,height,file FROM videos WHERE file=?",[text(&file)?], row).optional().map_err(err)? {
                list.push(item);continue;
            }
            let id = session.next;
            session.next -= 1;
            let key = resume_key(&file, meta.len() as i64, stamp(&meta));
            let (position, duration, played) = self
                .db()?
                .query_row(
                    "SELECT position,duration,played FROM file_positions WHERE key=?",
                    [key.as_slice()],
                    |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                )
                .optional()
                .map_err(err)?
                .unwrap_or_default();
            let item = Video {
                filename: label(&file),
                id,
                title: title(&file),
                folder: String::new(),
                library_id: 0,
                size: meta.len() as i64,
                modified: stamp(&meta),
                duration,
                position,
                played,
                liked: false,
                width: 0,
                height: 0,
            };
            session.files.insert(id, (file, item.clone()));
            list.push(item);
        }
        let oldest = session.next + 4096;
        session.files.retain(|id, _| *id <= oldest);
        if list.is_empty() {
            return Err("no-videos".into());
        }
        Ok(list)
    }
    pub fn file(&self, id: i64) -> Result<PathBuf> {
        if id < 0 {
            let guard = self.session.lock().map_err(|_| "library-error")?;
            let (path, _) = guard.files.get(&id).ok_or("missing")?;
            if canonical(path)? != *path {
                return Err("access-denied".into());
            }
            return video_file(path, None);
        }
        let (file, root): (String, String) = self
            .db()?
            .query_row(
                "SELECT file,path FROM videos JOIN folders ON folders.id=owner WHERE videos.id=?",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| "missing")?;
        video_file(Path::new(&file), Some(Path::new(&root)))
    }
    pub fn folders(&self) -> Result<Vec<Folder>> {
        let conn = self.db()?;
        let mut labels = HashMap::<i64, HashMap<String, String>>::new();
        let mut names = conn
            .prepare("SELECT owner,folder,label FROM folder_labels")
            .map_err(err)?;
        for row in names
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .map_err(err)?
        {
            let (owner, folder, label) = row.map_err(err)?;
            labels.entry(owner).or_default().insert(folder, label);
        }
        let mut query=conn.prepare("SELECT f.id, f.label, count(v.id), f.path, coalesce(p.hide_home,0), coalesce(p.hide_shorts,0)
            FROM folders f LEFT JOIN videos v ON f.id=v.owner LEFT JOIN folder_visibility p ON p.id=f.id
            GROUP BY f.id ORDER BY f.label COLLATE NOCASE").map_err(err)?;
        let items = query
            .query_map([], |r| {
                let id = r.get(0)?;
                let raw: String = r.get(3)?;
                Ok(Folder {
                    id,
                    name: r.get(1)?,
                    count: r.get(2)?,
                    path: visible(Path::new(&raw)),
                    missing: !Path::new(&raw).is_dir(),
                    folder_labels: labels.remove(&id).unwrap_or_default(),
                    visibility: Visibility {
                        hide_on_home: r.get(4)?,
                        hide_in_shorts: r.get(5)?,
                    },
                })
            })
            .map_err(err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(err)?;
        Ok(items)
    }
    pub fn entries(&self, id: Option<i64>) -> Result<Vec<Entry>> {
        let conn = self.db()?;
        let mut stmt = conn
            .prepare("SELECT owner,folder,count(*) FROM videos WHERE (?1 IS NULL OR owner=?1) GROUP BY owner,folder")
            .map_err(err)?;
        let items = stmt
            .query_map([id], |r| {
                Ok(Entry {
                    library_id: r.get(0)?,
                    folder: r.get(1)?,
                    count: r.get(2)?,
                })
            })
            .map_err(err)?
            .collect::<rusqlite::Result<_>>()
            .map_err(err)?;
        Ok(items)
    }
    pub fn grant(&self, path: &Path) -> Result<i64> {
        let path = canonical(path)?;
        if !path.is_dir() || path.parent().is_none() {
            return Err("choose-subfolder".into());
        }
        let db = self.db()?;
        let mut list = db.prepare("SELECT id,path FROM folders").map_err(err)?;
        for r in list
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
            .map_err(err)?
        {
            let (id, other) = r.map_err(err)?;
            let other = Path::new(&other);
            if path == other {
                return Ok(id);
            }
            if path.starts_with(other) || other.starts_with(&path) {
                return Err("overlap".into());
            }
        }
        db.execute(
            "INSERT INTO folders(path,label) VALUES(?,?)",
            params![text(&path)?, label(&path)],
        )
        .map_err(err)?;
        Ok(db.last_insert_rowid())
    }
    pub fn remove(&self, id: i64) -> Result<()> {
        self.db()?
            .execute("DELETE FROM folders WHERE id=?", [id])
            .map_err(err)?;
        Ok(())
    }
    pub fn watch_roots(&self) -> Result<Vec<(i64, PathBuf)>> {
        let conn = self.db()?;
        let mut rows = conn.prepare("SELECT id,path FROM folders").map_err(err)?;
        let roots = rows
            .query_map([], |row| {
                Ok((row.get(0)?, PathBuf::from(row.get::<_, String>(1)?)))
            })
            .map_err(err)?
            .collect::<rusqlite::Result<_>>()
            .map_err(err)?;
        Ok(roots)
    }
    pub fn folder_path(&self, id: i64, directory: Option<&str>) -> Result<PathBuf> {
        let root: String = self
            .db()?
            .query_row("SELECT path FROM folders WHERE id=?", [id], |row| {
                row.get(0)
            })
            .map_err(|_| "missing")?;
        let root = PathBuf::from(root);
        if canonical(&root)? != root || !root.is_dir() {
            return Err("missing".into());
        }
        let mut folder = root;
        for part in directory.into_iter().flat_map(|value| value.split('/')) {
            let mut components = Path::new(part).components();
            if !matches!(components.next(), Some(std::path::Component::Normal(_)))
                || components.next().is_some()
            {
                return Err("access-denied".into());
            }
            folder.push(part);
        }
        if !folder.is_dir() || canonical(&folder)? != folder {
            return Err("access-denied".into());
        }
        Ok(folder)
    }

    pub fn rename_folder(&self, id: i64, directory: Option<&str>, name: &str) -> Result<()> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 200 || name.chars().any(char::is_control) {
            return Err("invalid-name".into());
        }
        let count = if let Some(directory) = directory {
            self.folder_path(id, Some(directory))?;
            self.db()?.execute(
                "INSERT INTO folder_labels(owner,folder,label) VALUES(?,?,?)
                ON CONFLICT(owner,folder) DO UPDATE SET label=excluded.label",
                params![id, directory, name],
            )
        } else {
            self.db()?
                .execute("UPDATE folders SET label=?2 WHERE id=?1", params![id, name])
        }
        .map_err(err)?;
        if count == 0 {
            Err("missing".into())
        } else {
            Ok(())
        }
    }
    pub fn scan(&self, id: i64, notify: impl Fn(usize)) -> Result<usize> {
        let root: String = self
            .db()?
            .query_row("SELECT path FROM folders WHERE id=?", [id], |r| r.get(0))
            .map_err(|_| "missing")?;
        let root = PathBuf::from(root);
        if canonical(&root)? != root || !root.is_dir() {
            return Err("missing".into());
        }
        let generation: i64 = self
            .db()?
            .query_row(
                "SELECT coalesce(max(generation),0)+1 FROM videos WHERE owner=?",
                [id],
                |r| r.get(0),
            )
            .map_err(err)?;
        let mut batch = Vec::with_capacity(256);
        let mut count = 0;
        let mut incomplete = false;
        for e in visible_entries(&root) {
            let Ok(e) = e else {
                incomplete = true;
                continue;
            };
            if !e.file_type().is_file() || !allowed(e.path(), EXTENSIONS) {
                continue;
            }
            let Ok(m) = e.metadata() else {
                incomplete = true;
                continue;
            };
            if e.path().to_str().is_none() {
                continue;
            }
            batch.push((e.into_path(), m));
            count += 1;
            // Make the first results available quickly, then batch the rest.
            if count == 24 || count % 256 == 0 {
                self.write_files(id, &root, &mut batch, Some(generation))?;
                notify(count);
            }
        }
        self.write_files(id, &root, &mut batch, Some(generation))?;
        if incomplete || canonical(&root)? != root {
            return Err("partial-scan".into());
        }
        self.db()?
            .execute(
                "DELETE FROM videos WHERE owner=? AND generation<>?",
                [id, generation],
            )
            .map_err(err)?;
        Ok(count)
    }
    fn write_files(
        &self,
        id: i64,
        root: &Path,
        batch: &mut Vec<(PathBuf, fs::Metadata)>,
        generation: Option<i64>,
    ) -> Result<bool> {
        if batch.is_empty() {
            return Ok(false);
        }
        let mut conn = self.db()?;
        let tx = conn.transaction().map_err(err)?;
        let mut changed = false;
        {
            let mut stmt = tx.prepare_cached("INSERT INTO videos(owner,file,title,folder,bytes,modified,generation)
                SELECT ?1,?2,?3,?4,?5,?6,coalesce(?7,0)
                WHERE EXISTS(SELECT 1 FROM folders WHERE id=?1 AND path=?8)
                ON CONFLICT(file) DO UPDATE SET
                generation=coalesce(?7, videos.generation),
                bytes=excluded.bytes, modified=excluded.modified,
                duration=CASE WHEN bytes=excluded.bytes AND modified=excluded.modified THEN duration ELSE 0 END,
                width=CASE WHEN bytes=excluded.bytes AND modified=excluded.modified THEN width ELSE 0 END,
                height=CASE WHEN bytes=excluded.bytes AND modified=excluded.modified THEN height ELSE 0 END
                WHERE ?7 IS NOT NULL OR bytes<>excluded.bytes OR modified<>excluded.modified").map_err(err)?;
            for (path, info) in batch.drain(..) {
                let parent = path
                    .parent()
                    .and_then(|dir| dir.strip_prefix(root).ok())
                    .ok_or("access-denied")?;
                changed |= stmt
                    .execute(params![
                        id,
                        text(&path)?,
                        title(&path),
                        text(parent)?.replace('\\', "/"),
                        info.len() as i64,
                        stamp(&info),
                        generation,
                        text(root)?
                    ])
                    .map_err(err)?
                    > 0;
            }
        }
        tx.commit().map_err(err)?;
        Ok(changed)
    }
    pub fn update_paths(&self, id: i64, paths: BTreeMap<PathBuf, bool>) -> Result<bool> {
        let root = self.folder_path(id, None)?;
        let mut changed = false;
        let mut batch = Vec::with_capacity(256);
        let mut visited = Vec::<PathBuf>::new();
        for (path, include_children) in paths {
            let Ok(relative) = path.strip_prefix(&root) else {
                continue;
            };
            if relative.as_os_str().is_empty() || relative.components().any(|component|
                !matches!(component, std::path::Component::Normal(name) if !name.to_string_lossy().starts_with('.')))
                || path.to_str().is_none() || visited.iter().any(|dir| path.starts_with(dir)) {
                continue;
            }
            match fs::symlink_metadata(&path) {
                Ok(info) if watchable(&info) => {
                    if info.is_file() && video_file(&path, Some(&root)).is_ok() {
                        batch.push((path, info));
                    } else if include_children
                        && info.is_dir()
                        && canonical(&path).ok().as_ref() == Some(&path)
                    {
                        for entry in visible_entries(&path).flatten() {
                            if entry.file_type().is_file()
                                && allowed(entry.path(), EXTENSIONS)
                                && entry.path().to_str().is_some()
                                && video_file(entry.path(), Some(&root)).is_ok()
                            {
                                if let Ok(info) = entry.metadata() {
                                    batch.push((entry.into_path(), info));
                                }
                                if batch.len() >= 256 {
                                    changed |= self.write_files(id, &root, &mut batch, None)?;
                                }
                            }
                        }
                        visited.push(path);
                    }
                }
                Ok(_) => changed |= self.remove_indexed_path(id, &path)?,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                    changed |= self.remove_indexed_path(id, &path)?;
                    visited.push(path);
                }
                Err(_) => continue,
            }
            if batch.len() >= 256 {
                changed |= self.write_files(id, &root, &mut batch, None)?;
            }
        }
        changed |= self.write_files(id, &root, &mut batch, None)?;
        Ok(changed)
    }
    fn remove_indexed_path(&self, id: i64, path: &Path) -> Result<bool> {
        let path = text(path)?;
        let separator = std::path::MAIN_SEPARATOR;
        let first = format!("{path}{separator}");
        let end = format!("{path}{}", (separator as u8 + 1) as char);
        self.db()?
            .execute(
                "DELETE FROM videos WHERE owner=?1 AND (file=?2 OR (file>=?3 AND file<?4))",
                params![id, path, first, end],
            )
            .map(|count| count > 0)
            .map_err(err)
    }
    pub fn page(&self, filter: Filter) -> Result<Page> {
        let search = format!(
            "%{}%",
            escape(filter.search.as_deref().unwrap_or("").trim())
        );
        let order = match (filter.sort.as_deref(), filter.seed) {
            (Some("random"), Some(seed)) => format!("shorts_rank(v.id, {seed})"),
            (Some("random"), None) => "random()".into(),
            (Some("name"), _) => "v.title COLLATE NOCASE".into(),
            (Some("duration"), _) => "v.duration DESC".into(),
            (Some("played"), _) => "v.played DESC".into(),
            // IDs are assigned on the first import and survive rescans.
            (Some("added"), _) => "v.id DESC".into(),
            (Some("oldest"), _) if filter.kind.as_deref() == Some("favorites") => "v.liked_at, v.modified".into(),
            (Some("newest"), _) if filter.kind.as_deref() == Some("favorites") => "v.liked_at DESC, v.modified DESC, v.id DESC".into(),
            (Some("oldest"), _) => "v.modified".into(),
            _ => "v.modified DESC".into(),
        };
        let kind = match filter.kind.as_deref() {
            Some("favorites") => " AND v.liked=1",
            Some("resume") => {
                " AND v.played>0 AND v.position>0 AND (v.duration=0 OR v.position<v.duration*0.92)"
            }
            Some("history") => " AND v.played>0",
            Some("shorts") => " AND v.height>=v.width AND v.width>0",
            _ => "",
        };
        let (playlist_join, playlist_filter) = if filter.playlist.is_some() {
            ("JOIN members m ON m.video_id=v.id", "m.list_id=?3")
        } else {
            ("", "?3 IS NULL")
        };
        let home = if filter.home {
            " AND coalesce(fp.hide_home,0)=0"
        } else {
            ""
        };
        let shorts = if filter.shorts || filter.kind.as_deref() == Some("shorts") {
            " AND coalesce(fp.hide_shorts,0)=0"
        } else {
            ""
        };
        let order = if filter.playlist.is_some() {
            "m.rowid"
        } else {
            order.as_str()
        };
        let from = format!(
            r"videos v {playlist_join}
            LEFT JOIN folder_visibility fp ON fp.id=v.owner
            WHERE {playlist_filter} AND (?1 IS NULL OR v.owner=?1)
            AND (?2='%%' OR v.title LIKE ?2 ESCAPE '\' OR v.folder LIKE ?2 ESCAPE '\')
            AND (?4 IS NULL OR v.folder=?4 OR (?5 AND (?4='' OR substr(v.folder,1,length(?4)+1)=?4||'/'))){kind}{home}{shorts}"
        );
        let conn = self.db()?;

        let total = conn
            .query_row(
                &format!("SELECT count(*) FROM {from}"),
                params![
                    filter.folder,
                    search,
                    filter.playlist,
                    filter.directory,
                    filter.recursive
                ],
                |r| r.get::<_, i64>(0),
            )
            .map_err(err)?;
        let mut query=conn.prepare(&format!("SELECT v.id,v.title,v.folder,v.owner,v.bytes,v.modified,v.duration,v.position,v.played,v.liked,v.width,v.height,v.file FROM {from} ORDER BY {order},v.id LIMIT ?6 OFFSET ?7")).map_err(err)?;
        let items = query
            .query_map(
                params![
                    filter.folder,
                    search,
                    filter.playlist,
                    filter.directory,
                    filter.recursive,
                    filter.limit.unwrap_or(100).clamp(1, 500),
                    filter.offset.unwrap_or(0)
                ],
                row,
            )
            .map_err(err)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(err)?;
        Ok(Page {
            items,
            total: total as usize,
        })
    }
    pub fn set_visibility(&self, id: i64, surface: VisibilitySurface, hidden: bool) -> Result<()> {
        let field = match surface {
            VisibilitySurface::Home => "hide_home",
            VisibilitySurface::Shorts => "hide_shorts",
        };
        let changed = self
            .db()?
            .execute(
                &format!(
                    "INSERT INTO folder_visibility(id,{field}) SELECT id,?2 FROM folders WHERE id=?1
                ON CONFLICT(id) DO UPDATE SET {field}=excluded.{field}"
                ),
                params![id, hidden],
            )
            .map_err(err)?;
        if changed == 0 {
            return Err("missing".into());
        }
        Ok(())
    }
    pub fn metadata(&self, id: i64, duration: f64, w: i64, h: i64) -> Result<()> {
        if id > 0 {
            self.db()?
                .execute(
                    "UPDATE videos SET duration=?,width=?,height=? WHERE id=?",
                    params![duration, w, h, id],
                )
                .map_err(err)?;
        }
        Ok(())
    }
    pub fn thumbnail(&self, id: i64) -> Result<Option<Vec<u8>>> {
        self.db()?
            .query_row("SELECT content FROM covers WHERE id=?", [id], |r| r.get(0))
            .optional()
            .map_err(err)
    }
    pub fn cache(&self, id: i64, bytes: &[u8]) -> Result<()> {
        if id > 0 {
            self.db()?
                .execute(
                    "INSERT OR REPLACE INTO covers VALUES(?,?)",
                    params![id, bytes],
                )
                .map_err(err)?;
        }
        Ok(())
    }
    pub fn progress(&self, id: i64, pos: f64, duration: f64) -> Result<()> {
        if id < 0 && duration > 0. {
            let key = {
                let guard = self.session.lock().map_err(|_| "library-error")?;
                let (path, item) = guard.files.get(&id).ok_or("missing")?;
                resume_key(path, item.size, item.modified)
            };
            let db = self.db()?;
            db.execute(
                "INSERT OR REPLACE INTO file_positions VALUES(?,?,?,?)",
                params![key.as_slice(), pos, duration, now()],
            )
            .map_err(err)?;
            db.execute("DELETE FROM file_positions WHERE key IN (SELECT key FROM file_positions ORDER BY played DESC LIMIT -1 OFFSET 500)",[]).map_err(err)?;
        }
        if id > 0 {
            self.db()?.execute("UPDATE videos SET position=?,duration=CASE WHEN ?>0 THEN ? ELSE duration END,played=? WHERE id=?",params![pos,duration,duration,now(),id]).map_err(err)?;
        }
        Ok(())
    }
    pub fn favorite(&self, id: i64, liked: bool) -> Result<()> {
        if self
            .db()?
            .execute(
                "UPDATE videos SET liked=?1, liked_at=CASE WHEN NOT ?1 THEN NULL WHEN liked=1 THEN liked_at ELSE ?2 END WHERE id=?3",
                params![liked, now(), id],
            )
            .map_err(err)?
            == 0
        {
            return Err("missing".into());
        }
        Ok(())
    }
    pub fn playlists(&self) -> Result<Vec<Playlist>> {
        let conn = self.db()?;
        let mut stmt=conn.prepare("SELECT p.id,p.name,count(m.video_id),p.revision FROM playlists p LEFT JOIN members m ON m.list_id=p.id GROUP BY p.id ORDER BY p.id DESC").map_err(err)?;
        let lists = stmt
            .query_map([], |r| {
                Ok(Playlist {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    count: r.get(2)?,
                    revision: r.get(3)?,
                })
            })
            .map_err(err)?
            .collect::<rusqlite::Result<_>>()
            .map_err(err)?;
        Ok(lists)
    }
    pub fn playlist(
        &self,
        action: &str,
        id: Option<i64>,
        name: Option<String>,
        ids: &[i64],
    ) -> Result<()> {
        let mut db = self.db()?;
        let tx = db.transaction().map_err(err)?;
        let label = name.as_deref().unwrap_or("").trim();
        if matches!(action, "create" | "rename") {
            if label.is_empty()
                || label.chars().count() > 100
                || label.chars().any(char::is_control)
            {
                return Err("invalid-name".into());
            }
        }
        let target = if action == "create" {
            tx.execute("INSERT INTO playlists(name) VALUES(?)", [label])
                .map_err(err)?;
            tx.last_insert_rowid()
        } else {
            id.ok_or("missing")?
        };
        match action {
            "rename" => {
                if tx
                    .execute(
                        "UPDATE playlists SET name=? WHERE id=?",
                        params![label, target],
                    )
                    .map_err(err)?
                    == 0
                {
                    return Err("missing".into());
                }
            }
            "delete" => {
                tx.execute("DELETE FROM playlists WHERE id=?", [target])
                    .map_err(err)?;
            }
            "remove" => {
                for v in ids {
                    tx.execute(
                        "DELETE FROM members WHERE list_id=? AND video_id=?",
                        [target, *v],
                    )
                    .map_err(err)?;
                }
            }
            "create" | "add" | "replace" => {
                if action == "replace" {
                    tx.execute("DELETE FROM members WHERE list_id=?", [target])
                        .map_err(err)?;
                }
                for v in ids {
                    tx.execute("INSERT OR IGNORE INTO members VALUES(?,?)", [target, *v])
                        .map_err(err)?;
                }
            }
            _ => return Err("invalid-action".into()),
        }
        tx.execute(
            "UPDATE playlists SET revision=revision+1 WHERE id=?",
            [target],
        )
        .map_err(err)?;
        tx.commit().map_err(err)
    }
    pub fn clear_history(&self) -> Result<()> {
        let mut db = self.db()?;
        let tx = db.transaction().map_err(err)?;
        tx.execute("DELETE FROM file_positions", []).map_err(err)?;
        tx.execute("UPDATE videos SET played=0,position=0", [])
            .map_err(err)?;
        tx.commit().map_err(err)
    }
}
fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Video> {
    Ok(Video {
        id: r.get(0)?,
        title: r.get(1)?,
        folder: r.get(2)?,
        library_id: r.get(3)?,
        size: r.get(4)?,
        modified: r.get(5)?,
        duration: r.get(6)?,
        position: r.get(7)?,
        played: r.get(8)?,
        liked: r.get(9)?,
        width: r.get(10)?,
        height: r.get(11)?,
        filename: label(Path::new(&r.get::<_, String>(12)?)),
    })
}
