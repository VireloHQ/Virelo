//! Full Virelo runs in a separate, origin-locked view with no desktop commands.
use crate::{App, Result};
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

#[tauri::command]
pub async fn full_ui(
    win: WebviewWindow,
    remote: Option<u64>,
    share: Option<String>,
    identity: Option<String>,
) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = win.state::<App>();
        let url = match (remote, share, identity) {
            (None, Some(link), None) => invitation(&link)?,
            (Some(id), None, None) => {
                let server = app.connections.get(id)?;
                server.status()?;
                Url::parse(server.address()).map_err(|_| "server-url")?
            }
            (None, None, Some(id)) => crate::host::full_address(&app, &id)?,
            _ => return Err("invalid-action".into()),
        };
        let origin = url.origin();
        if !matches!(url.scheme(), "http" | "https")
            || matches!(
                url.host_str(),
                Some("tauri.localhost" | "ipc.localhost" | "thumbnail.localhost")
            )
        {
            return Err("server-url".into());
        }
        let handle = win.app_handle().clone();
        let back = handle.clone();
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
            .visible(false)
            .on_new_window(|_, _| NewWindowResponse::Deny)
            .on_navigation(move |next| {
                if next.origin() == origin && next.path() == "/__virelo_return_player__" {
                    let app = back.clone();
                    tauri::async_runtime::spawn_blocking(move || {
                        if let Some(view) = app.get_webview_window("full") {
                            let _ = view.close();
                        }
                    });
                    return false;
                }
                next.origin() == origin
                    && matches!(next.scheme(), "http" | "https")
                    && next.username().is_empty()
                    && next.password().is_none()
            })
            .initialization_script(include_str!("return-player.js"))
            .build()
            .map_err(|_| "connection")?;
        if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
            let _ = view.set_position(pos);
            let _ = view.set_size(size);
        }
        if win.is_maximized().unwrap_or(false) {
            let _ = view.maximize();
        }
        view.show().map_err(|_| "connection")?;
        let _ = win.hide();
        let _ = view.set_focus();
        Ok(())
    })
    .await
    .map_err(|_| "connection")?
}

#[cfg(test)]
mod tests {
    use super::*;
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
