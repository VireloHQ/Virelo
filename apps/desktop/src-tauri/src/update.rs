use crate::Result;
use reqwest::{blocking::Client, redirect::Policy};
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::{Emitter, Manager, WebviewWindow};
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
        #[cfg(windows)]
        clean_installer(&win);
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

const DOWNLOAD: &str = "https://github.com/VireloHQ/Virelo/releases/download/";
const VERIFY: &str = "update-verification";
const INSTALL: &str = "update-install";
const FETCH: &str = "update-download";
const MAX_PACKAGE: u64 = 512 * 1024 * 1024;
static INSTALLING: Mutex<()> = Mutex::new(());

fn package_name(version: &Version) -> Result<String> {
    let suffix = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("windows", "x86_64") => "windows-x64-setup.exe",
        ("macos", "aarch64") => "macos-arm64.dmg",
        ("macos", "x86_64") => "macos-x64.dmg",
        ("linux", "x86_64") => "linux-x64.deb",
        _ => return Err(INSTALL.into()),
    };
    Ok(format!("Virelo-{version}-{suffix}"))
}

// Release manifests use detached CMS with one direct RSA/SHA-256 signature.
// Never trust a key supplied by a download (including the CMS certificate bag).
fn verified_hash(manifest: &[u8], signature: &[u8], package: &str) -> Result<String> {
    use cms::{content_info::ContentInfo, signed_data::SignedData};
    use der::Decode;
    use ring::signature::{UnparsedPublicKey, RSA_PKCS1_2048_8192_SHA256};

    let info = ContentInfo::from_der(signature).map_err(|_| VERIFY)?;
    let data = info.content.decode_as::<SignedData>().map_err(|_| VERIFY)?;
    let signer = data.signer_infos.0.get(0).ok_or(VERIFY)?;
    if info.content_type.to_string() != "1.2.840.113549.1.7.2"
        || data.encap_content_info.econtent.is_some()
        || data.encap_content_info.econtent_type.to_string() != "1.2.840.113549.1.7.1"
        || data.signer_infos.0.len() != 1
        || signer.signed_attrs.is_some()
        || signer.digest_alg.oid.to_string() != "2.16.840.1.101.3.4.2.1"
        || signer.signature_algorithm.oid.to_string() != "1.2.840.113549.1.1.1"
    {
        return Err(VERIFY.into());
    }
    UnparsedPublicKey::new(
        &RSA_PKCS1_2048_8192_SHA256,
        include_bytes!("update-key.der"),
    )
    .verify(manifest, signer.signature.as_bytes())
    .map_err(|_| VERIFY)?;
    let mut matches = std::str::from_utf8(manifest)
        .map_err(|_| VERIFY)?
        .lines()
        .filter_map(|line| line.split_once("  "))
        .filter(|(_, name)| *name == package);
    let (digest, _) = matches.next().ok_or(VERIFY)?;
    if matches.next().is_some()
        || digest.len() != 64
        || !digest.bytes().all(|c| c.is_ascii_hexdigit())
    {
        return Err(VERIFY.into());
    }
    Ok(digest.to_ascii_lowercase())
}

fn asset(client: &Client, tag: &str, file: &str) -> Result<reqwest::blocking::Response> {
    let response = client
        .get(format!("{DOWNLOAD}{tag}/{file}"))
        .send()
        .map_err(|_| FETCH)?;
    if response.status() != reqwest::StatusCode::OK {
        return Err(FETCH.into());
    }
    Ok(response)
}

fn small_asset(client: &Client, tag: &str, file: &str) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    asset(client, tag, file)?
        .take(65537)
        .read_to_end(&mut bytes)
        .map_err(|_| FETCH)?;
    if bytes.len() > 65536 {
        return Err(VERIFY.into());
    }
    Ok(bytes)
}

fn copy_verified(
    mut input: impl Read,
    mut output: impl Write,
    expected: &str,
    mut progress: impl FnMut(u64),
) -> Result<()> {
    let mut hasher = Sha256::new();
    let mut total = 0;
    let mut buffer = [0u8; 65536];
    loop {
        let n = input.read(&mut buffer).map_err(|_| FETCH)?;
        if n == 0 {
            break;
        }
        total += n as u64;
        if total > MAX_PACKAGE {
            return Err(VERIFY.into());
        }
        hasher.update(&buffer[..n]);
        output.write_all(&buffer[..n]).map_err(|_| FETCH)?;
        progress(total);
    }
    let digest = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    if total == 0 || digest != expected {
        return Err(VERIFY.into());
    }
    Ok(())
}

fn download(version: &Version, directory: &Path, mut progress: impl FnMut(u64)) -> Result<PathBuf> {
    let tag = format!("desktop-v{version}");
    let name = package_name(version)?;
    let client = Client::builder()
        .user_agent("Virelo Desktop")
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(600))
        .redirect(Policy::custom(|attempt| {
            let url = attempt.url();
            if attempt.previous().len() < 4
                && url.scheme() == "https"
                && url.port().is_none()
                && matches!(
                    url.host_str(),
                    Some("release-assets.githubusercontent.com" | "objects.githubusercontent.com")
                )
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|_| FETCH)?;
    let manifest = small_asset(&client, &tag, "SHA256SUMS.txt")?;
    let signature = small_asset(&client, &tag, "SHA256SUMS.txt.p7s")?;
    let expected = verified_hash(&manifest, &signature, &name)?;
    let response = asset(&client, &tag, &name)?;
    let size = response.content_length().unwrap_or(0);
    if size > MAX_PACKAGE {
        return Err(VERIFY.into());
    }
    let path = directory.join(name);
    let mut file = std::fs::File::create_new(&path).map_err(|_| FETCH)?;
    let mut last = 0;
    copy_verified(response, &mut file, &expected, |bytes| {
        let percent = (bytes * 100 / size.max(1)).min(99);
        if size != 0 && percent > last {
            progress(percent);
            last = percent;
        }
    })?;
    file.sync_all().map_err(|_| FETCH)?;
    Ok(path)
}

#[tauri::command]
pub async fn install_desktop_update(win: WebviewWindow, tag: String) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || approved_update(&win, tag))
        .await
        .map_err(|_| INSTALL)?
}

fn approved_update(win: &WebviewWindow, tag: String) -> Result<()> {
    let _guard = INSTALLING.try_lock().map_err(|_| "busy")?;
    let version = desktop_version(&tag).ok_or(VERIFY)?;
    let installed = &win.package_info().version;
    if version.cmp_precedence(installed).is_le()
        || (installed.pre.is_empty() && !version.pre.is_empty())
    {
        return Err(VERIFY.into());
    }
    let details = vec![format!("Virelo Desktop {installed} → {version}")];
    crate::confirmation::ask(win, "update", "Download and verify the update, then restart Virelo? Playback and the built-in server will stop.", details)?;
    let report = |pct: u64| {
        let _ = win.emit("desktop-update-progress", pct);
    };
    report(0);
    #[cfg(windows)]
    let directory = {
        let cache = update_cache(win)?;
        std::fs::create_dir_all(&cache).map_err(|_| FETCH)?;
        tempfile::tempdir_in(cache).map_err(|_| FETCH)?
    };
    #[cfg(not(windows))]
    let directory = tempfile::Builder::new()
        .prefix("virelo-update-")
        .tempdir()
        .map_err(|_| FETCH)?;
    let file = download(&version, directory.path(), report)?;
    report(100);
    install(win, directory, &file)
}

#[cfg(windows)]
fn update_cache(win: &WebviewWindow) -> Result<PathBuf> {
    Ok(win
        .path()
        .app_cache_dir()
        .map_err(|_| FETCH)?
        .join("updates"))
}

// Setup can still hold its executable when it relaunches Virelo. Only clean
// completed downloads for the currently installed version on a later check.
#[cfg(windows)]
fn clean_installer(win: &WebviewWindow) {
    let Ok(name) = package_name(&win.package_info().version) else {
        return;
    };
    let Ok(entries) =
        update_cache(win).and_then(|p| std::fs::read_dir(p).map_err(|_| FETCH.into()))
    else {
        return;
    };
    for entry in entries.flatten() {
        if entry.file_type().is_ok_and(|t| t.is_dir()) {
            let path = entry.path();
            if std::fs::remove_file(path.join(&name)).is_ok() {
                let _ = std::fs::remove_dir(path);
            }
        }
    }
}

#[cfg(windows)]
fn install(win: &WebviewWindow, directory: tempfile::TempDir, file: &Path) -> Result<()> {
    use std::os::windows::process::CommandExt;
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    let command: String = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Classes\Applications\virelo-desktop.exe\shell\open\command")
        .and_then(|key| key.get_value(""))
        .map_err(|_| INSTALL)?;
    let registered = command
        .strip_prefix('"')
        .and_then(|s| s.split_once('"'))
        .ok_or(INSTALL)?
        .0;
    if std::fs::canonicalize(registered).map_err(|_| INSTALL)?
        != std::env::current_exe()
            .and_then(std::fs::canonicalize)
            .map_err(|_| INSTALL)?
    {
        return Err(INSTALL.into());
    }
    // The signed setup waits for this process to exit, reuses the registered
    // installation and the user's choices, then starts the updated player.
    std::process::Command::new(file)
        .args(["--update", &std::process::id().to_string()])
        .creation_flags(0x08000000)
        .spawn()
        .map_err(|_| INSTALL)?;
    let _ = directory.keep();
    win.app_handle().exit(0);
    Ok(())
}

#[cfg(target_os = "linux")]
fn install(win: &WebviewWindow, directory: tempfile::TempDir, file: &Path) -> Result<()> {
    // Polkit owns the administrator prompt. Only the verified local package is passed to dpkg.
    if !std::process::Command::new("/usr/bin/pkexec")
        .args(["/usr/bin/dpkg", "--install"])
        .arg(file)
        .status()
        .is_ok_and(|s| s.success())
    {
        return Err(INSTALL.into());
    }
    drop(directory);
    win.app_handle().request_restart();
    Ok(())
}

#[cfg(target_os = "macos")]
fn install(win: &WebviewWindow, directory: tempfile::TempDir, file: &Path) -> Result<()> {
    use std::process::Command;
    let exe = std::env::current_exe().map_err(|_| INSTALL)?;
    let app = exe
        .ancestors()
        .nth(3)
        .filter(|p| p.extension().is_some_and(|ext| ext == "app"))
        .ok_or(INSTALL)?;
    let staging = tempfile::tempdir_in(app.parent().ok_or(INSTALL)?).map_err(|_| INSTALL)?;
    let mount = directory.path().join("disk");
    std::fs::create_dir(&mount).map_err(|_| INSTALL)?;
    let next = staging.path().join("Virelo.app");
    let success = |command: &mut Command| command.status().is_ok_and(|s| s.success());
    if !success(
        Command::new("/usr/bin/hdiutil")
            .args([
                "attach",
                "-readonly",
                "-noautoopen",
                "-nobrowse",
                "-mountpoint",
            ])
            .arg(&mount)
            .arg(file),
    ) {
        return Err(INSTALL.into());
    }
    let copied = success(
        Command::new("/usr/bin/ditto")
            .arg(mount.join("Virelo.app"))
            .arg(&next),
    );
    if !success(Command::new("/usr/bin/hdiutil").arg("detach").arg(&mount)) {
        let _ = directory.keep();
        return Err(INSTALL.into());
    }
    if !copied
        || !success(
            Command::new("/usr/bin/codesign")
                .args(["--verify", "--deep", "--strict"])
                .arg(&next),
        )
    {
        return Err(VERIFY.into());
    }
    // Both paths are on the same volume. Swap atomically so a failed replace
    // always leaves a launchable bundle in the original location.
    use std::os::unix::ffi::OsStrExt;
    let path = |p: &Path| std::ffi::CString::new(p.as_os_str().as_bytes()).map_err(|_| INSTALL);
    let (old, new) = (path(app)?, path(&next)?);
    if unsafe { libc::renamex_np(old.as_ptr(), new.as_ptr(), libc::RENAME_SWAP) } != 0 {
        return Err(INSTALL.into());
    }
    drop(staging);
    drop(directory);
    win.app_handle().request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn signed_manifest_binds_the_exact_filename_and_bytes() {
        // Published 0.1.1 assets, stored as binary fixtures to preserve line endings.
        let manifest = include_bytes!("../../tests/fixtures/desktop-0.1.1.sums");
        let signature = include_bytes!("../../tests/fixtures/desktop-0.1.1.p7s");
        let file = "Virelo-0.1.1-windows-x64-setup.exe";
        assert_eq!(
            verified_hash(manifest, signature, file).unwrap(),
            "6d30154fb39c1d05650936d18ce8e6a8f49c98504f8aeb4ca78c16dc77fd2a06"
        );
        assert!(verified_hash(manifest, signature, "Virelo-0.1.2-windows-x64-setup.exe").is_err());
        let mut corrupt = *manifest;
        corrupt[0] ^= 1;
        assert!(verified_hash(&corrupt, signature, file).is_err());
        let mut bad_signature = *signature;
        let last = bad_signature.len() - 1;
        bad_signature[last] ^= 1;
        assert!(verified_hash(manifest, &bad_signature, file).is_err());
    }

    #[test]
    fn package_verification_rejects_untrusted_or_changed_bytes() {
        let digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert!(copy_verified(&b"abc"[..], Vec::new(), digest, |_| {}).is_ok());
        assert!(copy_verified(&b"ab"[..], Vec::new(), digest, |_| {}).is_err());
        assert!(verified_hash(b"abc", b"untrusted", "abc").is_err());
        assert!(!package_name(&Version::new(1, 2, 3)).unwrap().contains('/'));
    }

    #[test]
    #[ignore = "downloads the public 0.1.1 package without running it"]
    fn verify_published_download() {
        let directory = tempfile::tempdir().unwrap();
        let file = download(&Version::new(0, 1, 1), directory.path(), |_| {}).unwrap();
        assert!(file.metadata().unwrap().len() > 0);
    }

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
