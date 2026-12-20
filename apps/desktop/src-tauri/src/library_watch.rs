use crate::{
    library::{visible, Library},
    App, Result,
};
use notify::{
    event::{AccessKind, AccessMode, MetadataKind, ModifyKind},
    Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher,
};
use std::{
    collections::{BTreeMap, HashMap},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager, WebviewWindow};

struct Watches {
    watcher: RecommendedWatcher,
    roots: HashMap<i64, PathBuf>,
}
pub struct LibraryWatch(Mutex<Option<Watches>>);

impl LibraryWatch {
    pub fn new(win: WebviewWindow) -> Self {
        let (send, receive) = mpsc::sync_channel(1024);
        let overflow = Arc::new(AtomicBool::new(false));
        let overflowed = overflow.clone();
        let watcher = RecommendedWatcher::new(
            move |event: notify::Result<Event>| {
                if !matches!(&event, Ok(event) if !event.need_rescan() && !relevant(event.kind))
                    && send.try_send(event).is_err()
                {
                    overflowed.store(true, Ordering::Relaxed);
                }
            },
            Config::default().with_follow_symlinks(false),
        )
        .ok();
        if watcher.is_some() {
            std::thread::spawn(move || {
                while let Ok(event) = receive.recv() {
                    let end = Instant::now() + Duration::from_secs(1);
                    let mut events = vec![event];
                    while events.len() < 1024 && Instant::now() < end {
                        let pause = end
                            .saturating_duration_since(Instant::now())
                            .min(Duration::from_millis(200));
                        match receive.recv_timeout(pause) {
                            Ok(event) => events.push(event),
                            Err(_) => break,
                        }
                    }
                    update_library(&win, events, overflow.swap(false, Ordering::Relaxed));
                }
            });
        }
        Self(Mutex::new(watcher.map(|watcher| Watches {
            watcher,
            roots: HashMap::new(),
        })))
    }

    pub fn start_existing(win: WebviewWindow) {
        std::thread::spawn(move || {
            let app = win.state::<App>();
            let watcher = win.state::<Self>();
            if let Ok(roots) = app.library.watch_roots() {
                for (id, _) in roots {
                    if let Err(issue) = watcher.watch(&app.library, id, false) {
                        if issue == "watch-missed" {
                            let _ = win.emit("library-watch-missed", ());
                        }
                    }
                }
            }
        });
    }

    pub fn watch(&self, library: &Library, id: i64, rearm: bool) -> Result<()> {
        let mut inner = self.0.lock().map_err(|_| "watch-missed")?;
        let root = library.folder_path(id, None)?;
        let watches = inner.as_mut().ok_or("watch-missed")?;
        if watches.roots.get(&id) == Some(&root) && !rearm {
            return Ok(());
        }
        if let Some(previous) = watches.roots.remove(&id) {
            let _ = watches.watcher.unwatch(&previous);
        }
        watches
            .watcher
            .watch(&root, RecursiveMode::Recursive)
            .map_err(|_| "watch-missed")?;
        watches.roots.insert(id, root);
        Ok(())
    }

    pub fn remove_folder(&self, library: &Library, id: i64) -> Result<()> {
        let mut inner = self.0.lock().map_err(|_| "library-error")?;
        library.remove(id)?;
        if let Some(watches) = inner.as_mut() {
            if let Some(root) = watches.roots.remove(&id) {
                let _ = watches.watcher.unwatch(&root);
            }
        }
        Ok(())
    }

    pub fn shutdown(&self) {
        if let Ok(mut inner) = self.0.lock() {
            inner.take();
        }
    }
}

fn relevant(kind: EventKind) -> bool {
    match kind {
        EventKind::Access(kind) => kind == AccessKind::Close(AccessMode::Write),
        EventKind::Modify(ModifyKind::Metadata(MetadataKind::AccessTime)) => false,
        _ => true,
    }
}

fn relative_path(path: &Path, root: &Path) -> Option<PathBuf> {
    path.strip_prefix(root).map(PathBuf::from).ok().or_else(|| {
        // Windows may report a DOS/UNC path for an extended-length watch root.
        cfg!(windows)
            .then(|| {
                Path::new(&visible(path))
                    .strip_prefix(Path::new(&visible(root)))
                    .ok()
                    .map(PathBuf::from)
            })
            .flatten()
    })
}

fn update_library(win: &WebviewWindow, events: Vec<notify::Result<Event>>, mut missed: bool) {
    let app = win.state::<App>();
    let Ok(roots) = app.library.watch_roots() else {
        return;
    };
    let mut changes = HashMap::<i64, BTreeMap<PathBuf, bool>>::new();
    let mut changed = false;
    for event in events {
        let Ok(event) = event else {
            missed = true;
            continue;
        };
        missed |= event.need_rescan();
        let include_children = matches!(
            event.kind,
            EventKind::Create(_) | EventKind::Modify(ModifyKind::Name(_))
        );
        for path in event.paths {
            if let Some((id, root, relative)) = roots.iter().find_map(|(id, root)| {
                relative_path(&path, root).map(|relative| (*id, root, relative))
            }) {
                if relative.as_os_str().is_empty() {
                    changed |= include_children || matches!(event.kind, EventKind::Remove(_));
                    continue;
                }
                let children = changes
                    .entry(id)
                    .or_default()
                    .entry(root.join(relative))
                    .or_default();
                *children |= include_children;
            }
        }
    }
    if !changes.is_empty() {
        // Serialize writes with initial and manual scans. Their generation-based
        // cleanup must not discard files indexed by the watcher.
        if let Ok(_scan) = app.library.scan.lock() {
            for (id, paths) in changes {
                match app.library.update_paths(id, paths) {
                    Ok(updated) => changed |= updated,
                    Err(reason) if reason == "missing" => changed = true,
                    Err(_) => missed = true,
                }
            }
        }
    }
    if changed {
        let _ = win.emit("library-changed", ());
    }
    if missed {
        let _ = win.emit("library-watch-missed", ());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn a_native_watch_reports_new_video_paths_inside_a_subfolder() {
        let temp = tempfile::tempdir().unwrap();
        let library = Library::open(&temp.path().join("profile")).unwrap();
        let root = temp.path().join("library");
        fs::create_dir_all(root.join("nested")).unwrap();
        let root = crate::library::canonical(&root).unwrap();
        let id = library.grant(&root).unwrap();
        let (send, receive) = mpsc::channel();
        let mut watcher = RecommendedWatcher::new(
            move |event: notify::Result<Event>| {
                let _ = send.send(event);
            },
            Config::default().with_follow_symlinks(false),
        )
        .unwrap();
        watcher.watch(&root, RecursiveMode::Recursive).unwrap();

        let relative = Path::new("nested").join("New clip.mp4");
        let file = root.join(&relative);
        let mut observed = false;
        for attempt in 0_u8..8 {
            fs::write(&file, [attempt]).unwrap();
            let until = Instant::now() + Duration::from_millis(650);
            while let Ok(event) =
                receive.recv_timeout(until.saturating_duration_since(Instant::now()))
            {
                if let Ok(event) = event {
                    if relevant(event.kind)
                        && event
                            .paths
                            .iter()
                            .any(|path| relative_path(path, &root).as_ref() == Some(&relative))
                    {
                        observed = true;
                        break;
                    }
                }
                if Instant::now() >= until {
                    break;
                }
            }
            if observed {
                break;
            }
        }
        assert!(
            observed,
            "the native watcher did not report the changed file"
        );
        assert!(library
            .update_paths(id, BTreeMap::from([(file, false)]))
            .unwrap());
        let page = library.page(crate::library::Filter::default()).unwrap();
        assert_eq!(page.total, 1);
        assert_eq!(page.items[0].title, "New clip");
    }
}
