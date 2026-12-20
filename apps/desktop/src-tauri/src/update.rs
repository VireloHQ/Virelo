use crate::Result;
use reqwest::{blocking::Client, redirect::Policy};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::{io::Read, time::Duration};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

const RELEASE_API: &str = "https://api.github.com/repos/VireloHQ/Virelo/releases";
const RELEASE_PAGE: &str = "https://github.com/VireloHQ/Virelo/releases/tag/";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
}

#[derive(Serialize)]
pub struct Update {
    tag: String,
    version: String,
}

fn desktop_version(tag: &str) -> Option<Version> {
    Version::parse(tag.strip_prefix("desktop-v")?).ok()
}

fn newest(releases: Vec<Release>, installed: &Version) -> Option<Update> {
    releases
        .into_iter()
        .filter_map(|release| {
            let version = desktop_version(&release.tag_name)?;
            if release.draft
                || (installed.pre.is_empty() && (release.prerelease || !version.pre.is_empty()))
                || version.cmp_precedence(installed).is_le()
            {
                return None;
            }
            Some((version, release.tag_name))
        })
        .max_by(|(left, _), (right, _)| left.cmp_precedence(right))
        .map(|(version, tag)| Update {
            tag,
            version: version.to_string(),
        })
}

#[tauri::command]
pub async fn check_desktop_update(win: WebviewWindow) -> Result<Option<Update>> {
    let installed = win.package_info().version.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let response = Client::builder()
            .user_agent("Virelo Desktop")
            .timeout(Duration::from_secs(8))
            .redirect(Policy::none())
            .build()
            .and_then(|client| client.get(RELEASE_API).query(&[("per_page", 100)]).send())
            .and_then(reqwest::blocking::Response::error_for_status)
            .map_err(|_| "update-check-failed")?;
        let mut bytes = Vec::new();
        const MAX_BYTES: u64 = 4 * 1024 * 1024;
        response
            .take(MAX_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "update-check-failed")?;
        if bytes.len() > MAX_BYTES as usize {
            return Err("update-check-failed".into());
        }
        let releases = serde_json::from_slice(&bytes).map_err(|_| "update-check-failed")?;
        Ok(newest(releases, &installed))
    })
    .await
    .map_err(|_| "update-check-failed")?
}

#[tauri::command]
pub fn open_desktop_release(win: WebviewWindow, tag: String) -> Result<()> {
    desktop_version(&tag).ok_or("update-check-failed")?;
    win.opener()
        .open_url(format!("{RELEASE_PAGE}{tag}"), None::<&str>)
        .map_err(|_| "update-check-failed".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn desktop_checks_select_eligible_published_release_tags() {
        let candidates = vec![
            Release {
                tag_name: "v99.0.0".into(),
                draft: false,
                prerelease: false,
            },
            Release {
                tag_name: "desktop-v2.0.0".into(),
                draft: true,
                prerelease: false,
            },
            Release {
                tag_name: "desktop-v1.2.0-rc.3".into(),
                draft: false,
                prerelease: true,
            },
            Release {
                tag_name: "desktop-v1.1.0".into(),
                draft: false,
                prerelease: false,
            },
        ];
        assert_eq!(
            newest(candidates, &Version::new(1, 0, 0)).unwrap().tag,
            "desktop-v1.1.0"
        );
        assert!(desktop_version("desktop-v1.0.0/elsewhere").is_none());
    }
}
