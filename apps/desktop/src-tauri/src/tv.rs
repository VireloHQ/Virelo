//! The bundled TV document has a separate origin. Only it can fetch HTTPS
//! playlists and media. No network URL is ever resolved as a desktop asset.
use tauri::{
    http::{Request, Response},
    AppHandle,
};

fn allowed(path: &str) -> bool {
    if path == "/tv.html" {
        return true;
    }
    let Some(name) = path.strip_prefix("/assets/") else {
        return false;
    };
    name.bytes()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
        && [".js", ".css", ".svg", ".woff2", ".png"]
            .iter()
            .any(|ext| name.ends_with(ext))
}

pub fn asset(handle: &AppHandle, label: &str, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = request.uri().path();
    if label == "main" && request.method() == "GET" && allowed(path) {
        if let Some(asset) = handle
            .asset_resolver()
            .get(path.trim_start_matches('/').to_owned())
        {
            if path == "/tv.html" || !asset.mime_type().starts_with("text/html") {
                return Response::builder()
                    .header("Content-Type",asset.mime_type())
                    .header("X-Content-Type-Options","nosniff")
                    .header("Referrer-Policy","no-referrer")
                    .header("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https:; media-src 'self' https: blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-src 'none'")
                    .body(asset.bytes().to_vec()).unwrap();
            }
        }
    }
    Response::builder().status(404).body(Vec::new()).unwrap()
}

#[cfg(test)]
mod tests {
    #[test]
    fn tv_only_serves_the_bundled_page_and_assets() {
        for path in [
            "/index.html",
            "/assets/../index.html",
            "/assets/%2e%2e/script.js",
            "/runtime/desktop/manager.mjs",
        ] {
            assert!(!super::allowed(path));
        }
        assert!(super::allowed("/tv.html"));
        assert!(super::allowed("/assets/tv-a_b4.js"));
    }
}
