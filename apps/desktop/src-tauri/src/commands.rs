use crate::{
    library::*,
    player::{Action, Command, Options},
    surface::Rect,
    App, Result,
};
use std::{
    fs::File,
    path::{Path, PathBuf},
};
use tauri::{Emitter, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

pub fn folder_dialog(win: &WebviewWindow, title: &str) -> Result<Option<PathBuf>> {
    win.dialog()
        .file()
        .set_parent(win)
        .set_title(title)
        .blocking_pick_folder()
        .map(|p| p.into_path().map_err(|_| "access-denied".into()))
        .transpose()
}
#[tauri::command]
pub fn playback_active(app: State<'_, App>, active: bool) {
    app.playback_active.store(active, std::sync::atomic::Ordering::Relaxed);
}

#[tauri::command]
pub async fn multiple_windows(app: State<'_, App>, enabled: Option<bool>) -> Result<bool> {
    app.library.multiple_windows(enabled)
}

fn open_separately(app: &App, paths: &[PathBuf]) -> Result<bool> {
    if !(app.playback_active.load(std::sync::atomic::Ordering::Relaxed) || app.viewer.playing())
        || !paths.iter().any(|path| allowed(path, EXTENSIONS))
        || !app.library.multiple_windows(None)?
    {
        return Ok(false);
    }
    let videos: Vec<_> = paths
        .iter()
        .take(1000)
        .filter(|path| video_file(path, None).is_ok())
        .collect();
    if videos.is_empty() {
        return Ok(false);
    }
    let exe = std::env::current_exe().map_err(|_| "missing")?;
    let mut child = std::process::Command::new(exe)
        .arg(crate::EXTRA_WINDOW)
        .args(videos)
        .spawn()
        .map_err(|_| "access-denied")?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(true)
}

pub fn take_paths(app: &tauri::AppHandle, mut paths: Vec<PathBuf>) {
    let Some(state) = app.try_state::<App>() else {
        return;
    };
    match open_separately(&state, &paths) {
        Ok(true) => {
            paths.retain(|path| path.is_dir());
            if paths.is_empty() {
                return;
            }
        }
        Err(error) => {
            let _ = app.emit_to("main", "open-error", error);
            return;
        }
        Ok(false) => {}
    }
    crate::integration::forget_hidden(app);
    crate::tv_pip::restore_for_navigation(app);
    crate::viewer::before_close(app);
    if let Some(full) = app.get_webview_window("full") {
        let _ = full.close();
    }
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
    if let Ok(mut inbox) = state.inbox.lock() {
        for path in paths.into_iter().take(1000) {
            if inbox.len() < 1000 && path.is_absolute() {
                inbox.push(path);
            }
        }
    }
    let _ = app.emit("open-request", ());
}
pub fn scan(win: WebviewWindow, ids: Vec<i64>) {
    let handle = win.app_handle().clone();
    std::thread::spawn(move || {
        let state = handle.state::<App>();
        let Ok(_guard) = state.library.scan.lock() else {
            return;
        };
        for id in ids {
            if let Err(issue) =
                win.state::<crate::library_watch::LibraryWatch>()
                    .watch(&state.library, id, true)
            {
                if issue == "watch-missed" {
                    let _ = win.emit("library-watch-missed", ());
                }
            }
            let report = |count: usize| {
                let _ = win.emit("scan-progress", (id, count));
            };
            report(0);
            let result = state.library.scan(id, report);
            let _ = win.emit("scan-finished", (id, result.err()));
        }
    });
}

#[tauri::command]
pub async fn incoming(win: WebviewWindow) -> Result<Vec<Video>> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = win.state::<App>();
        let paths = std::mem::take(&mut *app.inbox.lock().map_err(|_| "busy")?);
        let mut files = Vec::new();
        for path in paths {
            if path.is_dir() {
                let path = canonical(&path)?;
                if crate::confirmation::ask(
                    &win,
                    "import",
                    crate::language(&app, "folder"),
                    vec![visible(&path)],
                )
                .is_ok()
                {
                    let id = app.library.grant(&path)?;
                    scan(win.clone(), vec![id]);
                }
            } else {
                files.push(path);
            }
        }
        if files.is_empty() {
            Ok(Vec::new())
        } else {
            app.library.temporary(&files)
        }
    })
    .await
    .map_err(|_| "library-error")?
}
#[tauri::command]
pub async fn pick_files(win: WebviewWindow, app: State<'_, App>) -> Result<Vec<Video>> {
    let Some(files) = win
        .dialog()
        .file()
        .set_parent(&win)
        .add_filter("Video", EXTENSIONS)
        .blocking_pick_files()
    else {
        return Ok(vec![]);
    };
    let paths: Vec<_> = files
        .into_iter()
        .filter_map(|p| p.into_path().ok())
        .collect();
    if open_separately(&app, &paths)? {
        return Ok(vec![]);
    }
    app.library.temporary(&paths)
}
#[tauri::command]
pub async fn pick_library(win: WebviewWindow, app: State<'_, App>) -> Result<Option<i64>> {
    let Some(path) = folder_dialog(&win, crate::language(&app, "folder"))? else {
        return Ok(None);
    };
    let id = app.library.grant(&path)?;
    scan(win, vec![id]);
    Ok(Some(id))
}
#[tauri::command]
pub async fn remove_folder(win: WebviewWindow, app: State<'_, App>, id: i64) -> Result<()> {
    win.state::<crate::library_watch::LibraryWatch>()
        .remove_folder(&app.library, id)
}
#[tauri::command]
pub async fn rename_folder(
    app: State<'_, App>,
    id: i64,
    directory: Option<String>,
    name: String,
) -> Result<()> {
    app.library.rename_folder(id, directory.as_deref(), &name)
}

#[tauri::command]
pub fn reveal_folder(
    win: WebviewWindow,
    app: State<'_, App>,
    id: i64,
    directory: Option<String>,
) -> Result<()> {
    use tauri_plugin_opener::OpenerExt;
    let path = app.library.folder_path(id, directory.as_deref())?;
    win.opener()
        .open_path(visible(&path), None::<&str>)
        .map_err(|_| "missing".into())
}
#[tauri::command]
pub async fn rescan(win: WebviewWindow, app: State<'_, App>) -> Result<()> {
    scan(
        win,
        app.library.folders()?.into_iter().map(|f| f.id).collect(),
    );
    Ok(())
}
#[tauri::command]
pub async fn sources(app: State<'_, App>) -> Result<(Vec<Folder>, Vec<Playlist>)> {
    Ok((app.library.folders()?, app.library.playlists()?))
}
#[tauri::command]
pub async fn subfolders(app: State<'_, App>, id: Option<i64>) -> Result<Vec<Entry>> {
    app.library.entries(id)
}
#[tauri::command]
pub async fn catalog(app: State<'_, App>, filter: Filter) -> Result<Page> {
    app.library.page(filter)
}

#[tauri::command]
pub async fn set_visibility(
    app: State<'_, App>,
    id: i64,
    surface: VisibilitySurface,
    hidden: bool,
) -> Result<()> {
    app.library.set_visibility(id, surface, hidden)
}
#[tauri::command]
pub async fn favorite(app: State<'_, App>, id: i64, liked: bool) -> Result<()> {
    app.library.favorite(id, liked)
}
#[tauri::command]
pub async fn playlist(
    app: State<'_, App>,
    action: String,
    id: Option<i64>,
    name: Option<String>,
    ids: Vec<i64>,
) -> Result<()> {
    if ids.len() > 10000 {
        return Err("invalid-action".into());
    }
    app.library.playlist(&action, id, name, &ids)
}
#[tauri::command]
pub async fn progress(app: State<'_, App>, id: i64, position: f64, duration: f64) -> Result<()> {
    if !position.is_finite() || !duration.is_finite() || position < 0. || duration < 0. {
        return Err("invalid-action".into());
    }
    app.library.progress(id, position, duration)
}
#[tauri::command]
pub async fn clear_history(app: State<'_, App>) -> Result<()> {
    app.library.clear_history()
}
fn extension(path: &Path) -> Result<String> {
    path.extension()
        .and_then(|s| s.to_str())
        .map(str::to_ascii_lowercase)
        .ok_or("unsupported-path".into())
}
#[tauri::command]
pub fn warm_player(app: State<'_, App>) -> Result<()> {
    app.player.send(Action::Warm)
}
#[tauri::command]
pub async fn play(app: State<'_, App>, id: i64, session: u64, options: Options) -> Result<()> {
    if session == 0 {
        return Err("invalid-action".into());
    }
    app.player.request(session);
    let path = app.library.file(id)?;
    let source = File::open(&path).map_err(|_| "access-denied")?;
    app.player.send(Action::Open(
        session,
        Box::new(source),
        extension(&path)?,
        options,
    ))
}
#[tauri::command]
pub async fn pick_subtitle(win: WebviewWindow, app: State<'_, App>, session: u64) -> Result<()> {
    let Some(file) = win
        .dialog()
        .file()
        .set_parent(&win)
        .add_filter("Subtitles", SUBTITLES)
        .blocking_pick_file()
    else {
        return Ok(());
    };
    let path = canonical(&file.into_path().map_err(|_| "access-denied")?)?;
    if !path.is_file() || !allowed(&path, SUBTITLES) {
        return Err("access-denied".into());
    }
    let source = File::open(&path).map_err(|_| "access-denied")?;
    app.player.send(Action::Caption(
        session,
        Box::new(source),
        extension(&path)?,
    ))
}
#[tauri::command]
pub fn control(app: State<'_, App>, session: u64, action: Command) -> Result<()> {
    app.player.send(Action::Control(session, action))
}
#[tauri::command]
pub fn stop(app: State<'_, App>, session: u64) -> Result<()> {
    app.player.cancel(session)
}
#[tauri::command]
pub async fn compact_frame(app: State<'_, App>, session: u64) -> Result<tauri::ipc::Response> {
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    app.player.send(Action::Compact(session, tx))?;
    let data = tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(std::time::Duration::from_millis(500))
    })
    .await
    .map_err(|_| "surface")?
    .map_err(|_| "surface")??;
    Ok(tauri::ipc::Response::new(data))
}
#[tauri::command]
pub fn video_pointer(win: WebviewWindow) -> Option<(f64, f64)> {
    let pos = win.cursor_position().ok()?;
    let origin = win.inner_position().ok()?;
    Some((pos.x - origin.x as f64, pos.y - origin.y as f64))
}
#[tauri::command]
pub async fn place(
    win: WebviewWindow,
    rect: Rect,
    cutouts: Option<Vec<Rect>>,
    cursor_hidden: Option<bool>,
) -> Result<()> {
    // The caller reveals adjacent controls after the native bounds are applied.
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    let target = win.clone();
    win.run_on_main_thread(move || {
        let app = target.state::<App>();
        let result = if app.pip.active() {
            app.player.set_cursor_hidden(&target, false)
        } else {
            app.player.place(
                &target,
                rect,
                cutouts.unwrap_or_default(),
                cursor_hidden.unwrap_or(false),
            )
        };
        let _ = tx.try_send(result);
    })
    .map_err(|_| "surface")?;
    rx.recv().await.ok_or("surface")?
}
#[tauri::command]
pub fn fullscreen(win: WebviewWindow, active: bool) -> Result<()> {
    if !active {
        let _ = win.state::<App>().player.set_cursor_hidden(&win, false);
    }
    win.set_fullscreen(active).map_err(|_| "surface".into())
}
#[tauri::command]
pub fn always_on_top(win: WebviewWindow, active: bool) -> Result<()> {
    win.set_always_on_top(active).map_err(|_| "surface".into())
}
#[tauri::command]
pub fn locale(app: State<'_, App>, code: String) -> Result<()> {
    if !matches!(code.as_str(), "en" | "ja" | "zh-CN" | "ko" | "ru") {
        return Err("invalid-action".into());
    }
    *app.locale.lock().map_err(|_| "busy")? = code.clone();
    #[cfg(windows)]
    crate::integration::sync_language(&code)?;
    Ok(())
}

#[tauri::command]
pub fn open_about_link(win: WebviewWindow, app: State<'_, App>, link: String) -> Result<()> {
    use tauri_plugin_opener::OpenerExt;
    if win.label() != "main" {
        return Err("access-denied".into());
    }
    let url = match link.as_str() {
        "source" => "https://github.com/VireloHQ/Virelo",
        "support" => "https://buymeacoffee.com/riyoway",
        "license" => {
            let mut path = app.runtime.dir.clone();
            if cfg!(debug_assertions) {
                path.push("bundle");
            }
            path.push("licenses/Virelo-AGPL-3.0.txt");
            return win
                .opener()
                .open_path(path.to_string_lossy(), None::<&str>)
                .map_err(|_| "invalid-action".into());
        }
        _ => return Err("invalid-action".into()),
    };
    win.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| "invalid-action".into())
}
#[tauri::command]
pub fn reveal(win: WebviewWindow, app: State<'_, App>, id: i64) -> Result<()> {
    use tauri_plugin_opener::OpenerExt;
    let file = app.library.file(id)?;
    let opener = win.opener();
    let result = opener.reveal_item_in_dir(&file);
    #[cfg(target_os = "linux")]
    let result = result.or_else(|error| match file.parent() {
        // Some desktop environments can open folders but don't provide a file-selection service.
        Some(parent) => opener.open_path(visible(parent), None::<&str>),
        None => Err(error),
    });
    result.map_err(|_| "file-location-unavailable".into())
}
#[tauri::command]
pub async fn open_defaults(win: WebviewWindow, app: State<'_, App>) -> Result<()> {
    #[cfg(windows)]
    {
        use tauri_plugin_opener::OpenerExt;
        let _ = app;
        win.opener()
            .open_url(
                "ms-settings:defaultapps?registeredAppUser=Virelo",
                None::<&str>,
            )
            .or_else(|_| {
                win.opener()
                    .open_url("ms-settings:defaultapps", None::<&str>)
            })
            .map_err(|_| "defaults-unavailable".into())
    }
    #[cfg(target_os = "macos")]
    {
        use tauri_plugin_opener::OpenerExt;
        let _ = app;
        let Some(file) = win
            .dialog()
            .file()
            .set_parent(&win)
            .add_filter("Video", EXTENSIONS)
            .blocking_pick_file()
        else {
            return Ok(());
        };
        let path = video_file(&file.into_path().map_err(|_| "missing")?, None)?;
        win.opener()
            .reveal_item_in_dir(path)
            .map_err(|_| "defaults-unavailable".into())
    }
    #[cfg(target_os = "linux")]
    {
        let _ = (app, win);
        for (program, arg) in [
            ("/usr/bin/gnome-control-center", "default-apps"),
            ("/usr/bin/kcmshell6", "componentchooser"),
            ("/usr/bin/kcmshell5", "componentchooser"),
            ("/usr/bin/exo-preferred-applications", ""),
        ] {
            if Path::new(program).is_file() {
                let mut command = crate::runtime::child(Path::new(program));
                if !arg.is_empty() {
                    command.arg(arg);
                }
                if let Ok(mut child) = command.spawn() {
                    std::thread::spawn(move || {
                        let _ = child.wait();
                    });
                    return Ok(());
                }
            }
        }
        Err("defaults-unavailable".into())
    }
}
