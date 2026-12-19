use crate::remote::on_server;
use crate::{
    library::*,
    player::{Action, Command, Options},
    surface::Rect,
    App, Result,
};
use serde_json::json;
use std::{
    fs::File,
    path::{Path, PathBuf},
};
use tauri::{Emitter, Manager, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

pub fn confirm(win: &WebviewWindow, message: String) -> bool {
    win.dialog()
        .message(message)
        .title("Virelo")
        .parent(win)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancel)
        .blocking_show()
}
pub fn folder_dialog(win: &WebviewWindow, title: &str) -> Result<Option<PathBuf>> {
    win.dialog()
        .file()
        .set_parent(win)
        .set_title(title)
        .blocking_pick_folder()
        .map(|p| p.into_path().map_err(|_| "access-denied".into()))
        .transpose()
}
pub fn take_paths(app: &tauri::AppHandle, paths: Vec<PathBuf>) {
    let Some(state) = app.try_state::<App>() else {
        return;
    };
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
pub async fn incoming(win: WebviewWindow, app: State<'_, App>) -> Result<Vec<Video>> {
    let paths = std::mem::take(&mut *app.inbox.lock().map_err(|_| "busy")?);
    let mut files = Vec::new();
    for p in paths {
        if p.is_dir() {
            if confirm(
                &win,
                format!("{}\n\n{}", crate::language(&app, "folder"), visible(&p)),
            ) {
                let id = app.library.grant(&p)?;
                scan(win.clone(), vec![id]);
            }
        } else {
            files.push(p)
        }
    }
    if files.is_empty() {
        Ok(Vec::new())
    } else {
        app.library.temporary(&files)
    }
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
pub async fn remove_folder(app: State<'_, App>, id: i64) -> Result<()> {
    app.library.remove(id)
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
pub async fn sources(
    app: State<'_, App>,
    remote: Option<u64>,
) -> Result<(Vec<Folder>, Vec<Playlist>)> {
    if let Some(remote) = remote {
        return on_server(&app, remote, |s| s.sources()).await;
    }
    Ok((app.library.folders()?, app.library.playlists()?))
}
#[tauri::command]
pub async fn subfolders(app: State<'_, App>, id: i64, remote: Option<u64>) -> Result<Vec<Entry>> {
    if let Some(remote) = remote {
        return on_server(&app, remote, move |s| s.entries(id)).await;
    }
    app.library.entries(id)
}
#[tauri::command]
pub async fn catalog(app: State<'_, App>, filter: Filter, remote: Option<u64>) -> Result<Page> {
    if let Some(remote) = remote {
        return on_server(&app, remote, move |s| s.page(filter)).await;
    }
    app.library.page(filter)
}
#[tauri::command]
pub async fn favorite(
    app: State<'_, App>,
    id: i64,
    liked: bool,
    remote: Option<u64>,
) -> Result<()> {
    if let Some(remote) = remote {
        return on_server(&app, remote, move |s| {
            s.post(&format!("media/{id}/like"), json!({"liked":liked}))
        })
        .await;
    }
    app.library.favorite(id, liked)
}
#[tauri::command]
pub async fn playlist(
    app: State<'_, App>,
    action: String,
    id: Option<i64>,
    name: Option<String>,
    ids: Vec<i64>,
    remote: Option<u64>,
    revision: Option<i64>,
) -> Result<()> {
    if ids.len() > 10000 {
        return Err("invalid-action".into());
    }
    if let Some(remote) = remote {
        return on_server(&app, remote, move |s| {
            s.playlist(&action, id, name, &ids, revision)
        })
        .await;
    }
    app.library.playlist(&action, id, name, &ids)
}
#[tauri::command]
pub async fn progress(
    app: State<'_, App>,
    id: i64,
    position: f64,
    duration: f64,
    remote: Option<u64>,
) -> Result<()> {
    if !position.is_finite() || !duration.is_finite() || position < 0. || duration < 0. {
        return Err("invalid-action".into());
    }
    if let Some(remote) = remote {
        return on_server(&app, remote, move |s| {
            s.post(
                &format!("media/{id}/progress"),
                json!({"position":position,"duration":duration}),
            )
        })
        .await;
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
pub async fn play(
    app: State<'_, App>,
    id: i64,
    session: u64,
    options: Options,
    remote: Option<u64>,
) -> Result<()> {
    if session == 0 {
        return Err("invalid-action".into());
    }
    app.player.request(session);
    if let Some(remote) = remote {
        let (input, ext) = on_server(&app, remote, move |s| s.stream(id)).await?;
        app.connections.get(remote)?;
        return app.player.send(Action::Open(session, input, ext, options));
    }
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
pub async fn place(win: WebviewWindow, rect: Rect, cutouts: Option<Vec<Rect>>) -> Result<()> {
    // The caller reveals adjacent controls after the native bounds are applied.
    let (tx, rx) = std::sync::mpsc::channel();
    let target = win.clone();
    win.run_on_main_thread(move || {
        let app = target.state::<App>();
        let result = if app.pip.active() {
            Ok(())
        } else {
            app.player.place(&target, rect, cutouts.unwrap_or_default())
        };
        let _ = tx.send(result);
    })
    .map_err(|_| "surface")?;
    tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|_| "surface")?)
        .await
        .map_err(|_| "surface")?
}
#[tauri::command]
pub fn fullscreen(win: WebviewWindow, active: bool) -> Result<()> {
    win.set_fullscreen(active).map_err(|_| "surface".into())
}
#[tauri::command]
pub fn always_on_top(win: WebviewWindow, active: bool) -> Result<()> {
    win.set_always_on_top(active).map_err(|_| "surface".into())
}
#[tauri::command]
pub fn locale(app: State<'_, App>, code: String) {
    if let Ok(mut lang) = app.locale.lock() {
        *lang = code;
    }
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
    win.opener()
        .reveal_item_in_dir(app.library.file(id)?)
        .map_err(|_| "missing".into())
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
