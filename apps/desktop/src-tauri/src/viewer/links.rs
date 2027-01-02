use crate::{App, Result};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;
use url::Url;

// The connected document can be hosted by another user. Validate every IPC
// request here, including calls that bypass the click handler.
fn destination(source: &Url, href: &str) -> Option<String> {
    if href.len() > 8192 || href.chars().any(char::is_control) {
        return None;
    }
    let url = Url::parse(href).ok()?;
    if url.scheme() == "mailto" {
        if !matches!(
            source.origin().ascii_serialization().as_str(),
            "https://app.virelo.dev" | "https://virelo.riyo.me"
        ) || url.path() != "abuse@virelo.dev"
            || url.has_host()
            || url.fragment().is_some()
        {
            return None;
        }
        // Rebuild only the two fields in the report form. Never pass through
        // additional recipients, attachments or mail headers.
        let mut fields = url.query_pairs();
        let (subject_key, subject) = fields.next()?;
        let (body_key, body) = fields.next()?;
        if subject_key != "subject"
            || body_key != "body"
            || fields.next().is_some()
            || subject.chars().any(char::is_control)
            || body
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\r' | '\n'))
        {
            return None;
        }
        let query = url::form_urlencoded::Serializer::new(String::new())
            .append_pair("subject", &subject)
            .append_pair("body", &body)
            .finish();
        return Some(format!(
            "mailto:abuse@virelo.dev?{}",
            query.replace('+', "%20")
        ));
    }
    if url.query().is_some() || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    if url.origin() == source.origin() && url.path() == "/LICENSE.txt" && url.fragment().is_none() {
        return Some("https://github.com/VireloHQ/Virelo/blob/main/LICENSE".into());
    }
    match url.as_str() {
        "https://github.com/VireloHQ/Virelo"
        | "https://buymeacoffee.com/riyoway"
        | "https://www.themoviedb.org/" => Some(url.into()),
        _ if url.origin().ascii_serialization() == "https://virelo.dev" => {
            let mut parts = url.path_segments()?;
            let page = match parts.next()? {
                "ja" | "zh-CN" | "ko" | "ru" => parts.next()?,
                page => page,
            };
            if parts.next().is_some() {
                return None;
            }
            match (page, url.fragment()) {
                ("terms" | "privacy" | "setup", None) | ("setup", Some("network")) => {
                    Some(url.into())
                }
                _ => None,
            }
        }
        _ => None,
    }
}

#[tauri::command]
pub async fn external_link(win: WebviewWindow, href: String) -> Result<()> {
    if win.label() != "full" || !win.is_visible().unwrap_or(false) {
        return Err("access-denied".into());
    }
    let source = win.state::<App>().viewer.target().ok_or("access-denied")?;
    if win.url().map_err(|_| "connection")?.origin() != source.origin() {
        return Err("access-denied".into());
    }
    let target = destination(&source, &href).ok_or("access-denied")?;
    win.opener()
        .open_url(target, None::<&str>)
        .map_err(|_| "invalid-action".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_destinations_leave_the_viewer() {
        let source = Url::parse("http://localhost:41777").unwrap();
        for locale in ["", "/ja", "/zh-CN", "/ko", "/ru"] {
            for route in ["terms", "privacy", "setup", "setup#network"] {
                let href = format!("https://virelo.dev{locale}/{route}");
                assert_eq!(destination(&source, &href), Some(href));
            }
        }
        for href in [
            "https://virelo.dev.example/terms",
            "https://user@virelo.dev/privacy",
            "https://virelo.dev:8443/setup",
            "https://virelo.dev/terms?to=x",
            "https://virelo.dev/ja/terms/extra",
            "file:///LICENSE.txt",
            "javascript:void(0)",
            "mailto:abuse@virelo.dev?subject=test&body=message",
        ] {
            assert!(destination(&source, href).is_none());
        }
    }

    #[test]
    fn report_preserves_text_without_accepting_other_headers() {
        let web = Url::parse("https://app.virelo.dev/").unwrap();
        let report =
            "mailto:abuse@virelo.dev?subject=Report%20share&body=URL%3A%20%23share%3D123%0D%0A";
        assert_eq!(destination(&web, report).as_deref(), Some(report));
        for invalid in [
            report.replace("abuse@", "other@"),
            format!("{report}&bcc=other"),
            report.replace("Report", "Report%0D%0ABcc%3Aother"),
            format!("{report}&attach=file"),
        ] {
            assert!(destination(&web, &invalid).is_none());
        }
    }
}
