//! Full Virelo runs in a separate, origin-locked view with only the viewer plugin.
use crate::{remote, viewer, App, Result};
use std::time::{Duration, Instant};
use tauri::{webview::NewWindowResponse, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use url::Url;

fn invitation(input: &str) -> Result<Url> {
    let url = Url::parse(input).map_err(|_| "server-url")?;
    if !matches!(
        url.origin().ascii_serialization().as_str(),
        "https://app.virelo.dev" | "https://virelo.riyo.me"
    ) || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || !matches!(url.path(), "/" | "/app")
    {
        return Err("server-url".into());
    }
    let code = url
        .fragment()
        .and_then(|s| s.strip_prefix("share="))
        .ok_or("server-url")?;
    let (room, video) = code
        .split_once('/')
        .map_or((code, None), |(a, b)| (a, Some(b)));
    if room.len() != 32
        || !room.bytes().all(|b| b.is_ascii_hexdigit())
        || video.is_some_and(|v| {
            v.is_empty() || v.starts_with('0') || !v.bytes().all(|b| b.is_ascii_digit())
        })
    {
        return Err("server-url".into());
    }
    Ok(url)
}

fn same_view(current: &Url, requested: &Url) -> bool {
    if current == requested {
        return true;
    }
    // Saving a video invitation records its host. Reopening that host
    // should keep the active peer session and its place in the library.
    let Some(room) = requested
        .fragment()
        .filter(|value| value.starts_with("share=") && !value.contains('/'))
    else {
        return false;
    };
    current.origin() == requested.origin()
        && current.path() == requested.path()
        && current
            .fragment()
            .and_then(|value| value.split_once('/'))
            .is_some_and(|(host, _)| host == room)
}

// Retain one origin-locked server window. Returning to the local player hides
// it so a second click on the same destination keeps its route and session.
fn close_view(win: &WebviewWindow, app: &App) -> Result<()> {
    if app.viewer.playing() {
        return Err("busy".into());
    }
    if let Some(view) = win.get_webview_window("full") {
        view.destroy().map_err(|_| "surface")?;
        let start = Instant::now();
        while app.viewer.target().is_some() || win.get_webview_window("full").is_some() {
            if start.elapsed() > Duration::from_secs(5) {
                return Err("busy".into());
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn close_server(win: WebviewWindow) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = win.state::<App>();
        let _guard = app.viewer.opening.try_lock().map_err(|_| "busy")?;
        close_view(&win, &app)
    })
    .await
    .map_err(|_| "surface")?
}

#[tauri::command]
pub async fn full_ui(
    win: WebviewWindow,
    address: Option<String>,
    share: Option<String>,
    identity: Option<String>,
    accept_insecure: Option<bool>,
) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = win.state::<App>();
        let _guard = app.viewer.opening.try_lock().map_err(|_| "busy")?;
        let peer = share.is_some();
        let direct = address.is_some();
        let url = match (address, share, identity) {
            (None, Some(link), None) => invitation(&link)?,
            (Some(input), None, None) => {
                Url::parse(&remote::origin(&input)?).map_err(|_| "server-url")?
            }
            (None, None, Some(id)) => crate::host::full_address(&app, &id)?,
            _ => return Err("invalid-action".into()),
        };
        let origin = url.origin();
        if !matches!(url.scheme(), "http" | "https")
            || matches!(
                url.host_str(),
                Some(
                    "tauri.localhost"
                        | "ipc.localhost"
                        | "thumbnail.localhost"
                        | "preview.localhost"
                        | "virelotv.localhost"
                )
            )
        {
            return Err("server-url".into());
        }
        let handle = win.app_handle().clone();
        let destination = if peer {
            url.to_string()
        } else {
            origin.ascii_serialization()
        };
        if app.viewer.playing() {
            return Err("busy".into());
        }
        if let Some(existing) = handle.get_webview_window("full") {
            if app
                .viewer
                .target()
                .is_some_and(|current| same_view(&current, &url))
            {
                if !existing.is_visible().unwrap_or(false) {
                    viewer::show_resumed_splash(&existing);
                }
                viewer::switch(&win, &existing)?;
                return Ok(destination);
            }
        }
        if direct {
            remote::verify_server(&destination, accept_insecure.unwrap_or(false))?;
        }
        close_view(&win, &app)?;
        app.viewer.bind(&handle, &url, peer)?;
        let builder = WebviewWindowBuilder::new(&handle, "full", WebviewUrl::External(url));
        #[cfg(all(windows, debug_assertions))]
        let builder = if std::env::var_os("VIRELO_TEST_PROFILE").is_some() {
            builder.additional_browser_args("--remote-debugging-port=0 --mute-audio --lang=en-US")
        } else {
            builder
        };
        let view = builder
            .title("Virelo")
            .inner_size(1220., 790.)
            .min_inner_size(760., 480.)
            .background_color(tauri::window::Color(13, 13, 15, 255))
            .visible(false)
            .on_new_window(|_, _| NewWindowResponse::Deny)
            .on_navigation(move |next| {
                next.origin() == origin
                    && matches!(next.scheme(), "http" | "https")
                    && next.username().is_empty()
                    && next.password().is_none()
            })
            .initialization_script(include_str!("full-view.js"))
            .build()
            .map_err(|_| {
                app.viewer.destroy(&handle);
                "connection"
            })?;
        if let Err(error) = viewer::switch(&win, &view) {
            let _ = view.destroy();
            return Err(error);
        }
        Ok(destination)
    })
    .await
    .map_err(|_| "connection")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resume_only_the_requested_origin_or_host() {
        let active = Url::parse("http://127.0.0.1:57993/").unwrap();
        assert!(same_view(
            &active,
            &Url::parse("http://127.0.0.1:57993").unwrap()
        ));
        assert!(!same_view(
            &active,
            &Url::parse("http://127.0.0.1:57994/").unwrap()
        ));
        let host = "https://app.virelo.dev/#share=0123456789abcdef0123456789abcdef";
        let video = invitation(&format!("{host}/1")).unwrap();
        assert!(same_view(&video, &invitation(host).unwrap()));
        assert!(!same_view(
            &video,
            &invitation(&format!("{host}/2")).unwrap()
        ));
        assert!(!same_view(
            &video,
            &invitation(&host.replace('1', "2")).unwrap()
        ));
        assert!(!same_view(
            &video,
            &invitation(&host.replace("app.virelo.dev/", "virelo.riyo.me/app")).unwrap()
        ));
    }
    #[test]
    fn restrict_invitations() {
        let key = "0123456789abcdef0123456789abcdef";
        for base in ["https://app.virelo.dev/", "https://virelo.riyo.me/app"] {
            assert!(invitation(&format!("{base}#share={key}/12")).is_ok());
        }
        for base in [
            "http://app.virelo.dev/",
            "https://app.virelo.dev.evil.example/",
            "https://user@app.virelo.dev/",
            "https://app.virelo.dev/other",
            "https://app.virelo.dev:444/",
        ] {
            assert!(invitation(&format!("{base}#share={key}")).is_err());
        }
        for suffix in ["/0", "/2/3", "?a", "x", "/"] {
            assert!(invitation(&format!("https://app.virelo.dev/#share={key}{suffix}")).is_err());
        }
    }
}
