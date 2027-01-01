#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod artwork;
mod commands;
mod confirmation;
mod full;
mod host;
mod integration;
mod library;
mod library_watch;
mod mpv;
mod pip;
mod player;
mod preview;
mod remote;
mod runtime;
mod stream;
mod surface;
#[cfg(test)]
mod tests;
mod tv;
mod tv_pip;
mod update;
mod viewer;

use commands::*;
use std::{
    path::PathBuf,
    sync::{atomic::AtomicBool, Mutex},
};
use tauri::{DragDropEvent, Emitter, Manager, RunEvent, WebviewEvent};

type Result<T> = std::result::Result<T, String>;
struct App {
    playback_active: AtomicBool,
    extra_window: bool,
    pip: pip::Pip,
    viewer: viewer::Viewer,
    host: Mutex<host::Host>,
    library: library::Library,
    player: player::Player,
    runtime: runtime::Runtime,
    inbox: Mutex<Vec<PathBuf>>,
    locale: Mutex<String>,
}
fn language(app: &App, key: &str) -> &'static str {
    let lang = app.locale.lock().map(|l| l.clone()).unwrap_or_default();
    match (lang.as_str(), key) {
        ("ja", "folder") => "このフォルダとサブフォルダの動画をローカルライブラリに追加",
        ("ko", "folder") => "이 폴더와 하위 폴더의 동영상을 로컬 라이브러리에 추가",
        ("ru", "folder") => "Добавить видео из этой папки и вложенных папок в локальную медиатеку",
        ("zh-CN", "folder") => "将此文件夹和子文件夹中的视频添加到本地媒体库",
        _ => "Add videos from this folder and subfolders to your local library",
    }
}
fn arguments(args: impl Iterator<Item = String>, cwd: PathBuf) -> Vec<PathBuf> {
    args.filter(|s| !s.starts_with('-') && !s.contains("://"))
        .map(|s| cwd.join(s))
        .take(1000)
        .collect()
}

fn main_only(
    handler: impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static,
) -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    move |invoke| {
        let label = invoke.message.webview_ref().label();
        let pip_command = label == "pip"
            && matches!(
                invoke.message.command(),
                "pip_action" | "pip_controls" | "pip_resize" | "pip_pointer_inside"
            );
        if label != "main" && !pip_command {
            invoke.resolver.reject("access-denied");
            return true;
        }
        handler(invoke)
    }
}

const EXTRA_WINDOW: &str = "--virelo-player-window";

fn main() {
    // Each player owns a native surface, mpv instance and PiP window. Only the
    // original process receives subsequent OS file associations.
    let extra_window = std::env::args_os().nth(1).as_deref() == Some(EXTRA_WINDOW.as_ref());
    let builder = tauri::Builder::default();
    let builder = if extra_window {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if args.len() <= 1 {
                integration::restore(app);
            } else {
                take_paths(app, arguments(args.into_iter().skip(1), cwd.into()));
            }
        }))
    };
    #[cfg(not(windows))]
    let builder = builder.plugin(tauri_plugin_autostart::Builder::new().app_name("Virelo").build());
    let builder = builder
        .manage(integration::Tray::default())
        .manage(tv_pip::TvPip::default())
        .on_page_load(|view, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                tv_pip::restore_if_active(view.app_handle(), view.label());
                if view.label() == "full" {
                    viewer::before_close(view.app_handle());
                }
            }
        })
        .on_menu_event(integration::menu_event)
        .on_tray_icon_event(integration::tray_event)
        .manage(confirmation::Confirmations::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(viewer::plugin())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("local-navigation")
                .on_navigation(|webview, url| {
                    if webview.label() == "full" {
                        // The full view has its own per-origin navigation guard.
                        return matches!(url.scheme(), "http" | "https");
                    }
                    let trusted = if cfg!(windows) {
                        url.scheme() == "http" && url.host_str() == Some("tauri.localhost")
                    } else {
                        url.scheme() == "tauri" && url.host_str() == Some("localhost")
                    };
                    (trusted
                        && url.port().is_none()
                        && url.username().is_empty()
                        && url.password().is_none())
                        || (cfg!(all(debug_assertions, not(feature = "custom-protocol")))
                            && url.origin().ascii_serialization() == "http://127.0.0.1:1420")
                })
                .build(),
        )
        .register_asynchronous_uri_scheme_protocol("preview", |context, request, reply| {
            if context.webview_label() != "main" || request.method() != "GET" {
                reply.respond(
                    tauri::http::Response::builder()
                        .status(403)
                        .body(Vec::<u8>::new())
                        .unwrap(),
                );
                return;
            }
            let handle = context.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let result = preview::serve(&handle.state::<App>(), request);
                reply.respond(result.unwrap_or_else(|_| {
                    tauri::http::Response::builder()
                        .status(404)
                        .body(Vec::new())
                        .unwrap()
                }));
            });
        })
        .register_uri_scheme_protocol("virelotv", |context, request| {
            tv::asset(context.app_handle(), context.webview_label(), &request)
        })
        .register_asynchronous_uri_scheme_protocol("thumbnail", |context, request, reply| {
            if context.webview_label() == "main" && request.method() == "GET" {
                if let Some(service) = context.app_handle().try_state::<artwork::Artwork>() {
                    return service.request(request.uri().path(), reply);
                }
            }
            reply.respond(
                tauri::http::Response::builder()
                    .status(403)
                    .body(Vec::<u8>::new())
                    .unwrap(),
            );
        })
        .setup(move |app| {
            let win = app
                .get_webview_window("main")
                .ok_or("main window missing")?;
            let runtime = runtime::Runtime::resolve(app)?;
            let library = library::Library::open(&runtime.profile)?;
            let paths = arguments(std::env::args().skip(1), std::env::current_dir()?);
            let player = player::Player::new(
                win.clone(),
                runtime.mpv(),
                paths
                    .iter()
                    .any(|p| library::allowed(p, library::EXTENSIONS)),
            )?;
            app.manage(App {
                playback_active: AtomicBool::new(false),
                extra_window,
                pip: pip::Pip::default(),
                viewer: viewer::Viewer::default(),
                host: Mutex::default(),
                library,
                player,
                runtime,
                inbox: Mutex::new(paths),
                locale: Mutex::new("en".into()),
            });
            app.manage(artwork::Artwork::new(app.handle().clone()));
            viewer::listen(app.handle());
            app.manage(library_watch::LibraryWatch::new(win.clone()));
            if !extra_window {
                library_watch::LibraryWatch::start_existing(win.clone());
            }
            win.show()?;
            Ok(())
        })
        .invoke_handler(main_only(tauri::generate_handler![
            full::full_ui,
            viewer::play_full,
            viewer::check_full,
            viewer::notify_full,
            viewer::return_full,
            incoming,
            playback_active,
            multiple_windows,
            confirmation::pending_confirmations,
            confirmation::answer_confirmation,
            pick_files,
            pick_library,
            rescan,
            remove_folder,
            rename_folder,
            reveal_folder,
            catalog,
            set_visibility,
            sources,
            subfolders,
            artwork::thumbnail,
            warm_player,
            favorite,
            playlist,
            progress,
            clear_history,
            play,
            pick_subtitle,
            control,
            stop,
            place,
            video_pointer,
            compact_frame,
            pip::picture_in_picture,
            pip::pip_action,
            pip::pip_state,
            pip::pip_controls,
            pip::pip_resize,
            pip::pip_pointer_inside,
            tv_pip::tv_pip,
            fullscreen,
            always_on_top,
            locale,
            integration::setup_language,
            integration::login_startup,
            integration::configure_tray,
            host::manage_server,
            open_defaults,
            open_about_link,
            update::check_desktop_update,
            update::install_desktop_update,
            update::open_desktop_release,
            reveal,
            full::close_server,
        ]));
    let context = tauri::generate_context!();
    #[cfg(target_os = "macos")]
    let context = {
        let mut context = context;
        let window = &mut context.config_mut().app.windows[0];
        window.decorations = true;
        window.title_bar_style = tauri::TitleBarStyle::Overlay;
        window.hidden_title = true;
        context
    };
    #[cfg(all(windows, debug_assertions))]
    let context = {
        let mut context = context;
        if std::env::var_os("VIRELO_TEST_PROFILE").is_some() {
            context.config_mut().app.windows[0].additional_browser_args =
                Some("--remote-debugging-port=0 --mute-audio --lang=en-US".into());
        }
        context
    };
    builder
        .build(context)
        .expect("start Virelo")
        .run(|app, event| match event {
            RunEvent::WebviewEvent {
                label,
                event: WebviewEvent::DragDrop(DragDropEvent::Drop { paths, .. }),
                ..
            } if label == "main" => take_paths(app, paths),
            RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::Resized(_),
                ..
            } if label == "pip" => {
                if let Some(win) = app.get_webview_window("pip") {
                    pip::resize(&win)
                }
            }
            RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } if label == "pip" => {
                api.prevent_close();
                pip::restore(app);
            }
            RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } if tv_pip::restore_if_active(app, &label) => {
                api.prevent_close();
            }
            RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } if (label == "main" || label == "full") && integration::hide_on_close(app, &label) => {
                api.prevent_close();
            }
            RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::CloseRequested { .. },
                ..
            } if label == "full" => viewer::before_close(app),
            RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::Destroyed,
                ..
            } if label == "main" => {
                app.state::<confirmation::Confirmations>().cancel_all();
                if let Some(server) = app.get_webview_window("full") {
                    let _ = server.destroy();
                }
                if let Some(win) = app.get_webview_window("pip") {
                    let _ = win.destroy();
                }
            }
            RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } if label == "main" && app.state::<App>().viewer.playing() => {
                api.prevent_close();
                let _ = app.emit_to("main", "close-video", ());
            }
            RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::Destroyed,
                ..
            } if label == "full" => {
                tv_pip::forget(app, &label);
                app.state::<App>().viewer.destroy(app);
                if let Some(main) = app.get_webview_window("main") {
                    let _ = main.emit_to("main", "server-closed", ());
                    if !integration::hidden(app) && !main.is_visible().unwrap_or(true) {
                        let _ = main.show();
                        let _ = main.set_focus();
                    }
                }
            }
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } if integration::hidden(app) => integration::restore(app),
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => take_paths(
                app,
                urls.iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .collect(),
            ),
            RunEvent::Exit => {
                app.state::<library_watch::LibraryWatch>().shutdown();
                app.state::<confirmation::Confirmations>().cancel_all();
                let _ = app.state::<App>().player.send(player::Action::Shutdown);
                if let Ok(mut host) = app.state::<App>().host.lock() {
                    host.shutdown();
                }
            }
            _ => {}
        });
}
