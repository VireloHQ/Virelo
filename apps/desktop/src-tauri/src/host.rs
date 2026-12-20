//! Local server administration. Only trusted drop/picker paths and a fixed
//! Node program can reach the bundled CLI. Network access never grants IPC.
use crate::{
    commands::{confirm, folder_dialog},
    library::{canonical, visible},
    runtime::{child, Runtime},
    App, Result,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, Stdio},
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

#[derive(Default)]
pub struct Host {
    profile: Option<PathBuf>,
    attached: Option<Child>,
}
impl Host {
    pub fn shutdown(&mut self) {
        if let Some(mut proc) = self.attached.take() {
            let _ = proc.kill();
            let _ = proc.wait();
        }
    }
}
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    action: String,
    identity: Option<String>,
    host: Option<String>,
    port: Option<u16>,
    username: Option<String>,
    attached: Option<bool>,
}
// Node's entry point resolver fails on Windows verbatim paths returned by
// Tauri for packaged resources and by canonical() for selected profiles.
fn node_path(path: &Path) -> PathBuf {
    #[cfg(windows)]
    return PathBuf::from(visible(path));
    #[cfg(not(windows))]
    path.to_owned()
}

fn runner(runtime: &Runtime, entry: &str) -> std::process::Command {
    let node = node_path(&runtime.tool("node"));
    let script = if cfg!(all(debug_assertions, not(test))) {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../")
            .join(entry)
    } else {
        runtime.dir.join(entry)
    };
    let mut cmd = child(&node);
    let tools = node_path(&runtime.dir.join("bin"));
    let old = std::env::var_os("PATH").unwrap_or_default();
    if let Ok(paths) = std::env::join_paths(
        std::iter::once(tools).chain(std::env::split_paths(&old).filter(|s| s.is_absolute())),
    ) {
        cmd.env("PATH", paths);
    }
    for key in [
        "NODE_OPTIONS",
        "NODE_PATH",
        "ELECTRON_RUN_AS_NODE",
        "VIRELO_TRUSTED_HOSTS",
        "VIRELO_SECURE_COOKIES",
        "VIRELO_LOG_LEVEL",
    ] {
        cmd.env_remove(key);
    }
    cmd.env("FFMPEG_PATH", node_path(&runtime.tool("ffmpeg")))
        .env("FFPROBE_PATH", node_path(&runtime.tool("ffprobe")));
    cmd.current_dir(&runtime.profile).arg(node_path(&script));
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd
}
fn call(runtime: &Runtime, data: &Path, message: Value) -> Result<Value> {
    let mut proc = runner(runtime, "desktop/manager.mjs")
        .arg(node_path(data))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| "server-runtime")?;
    let send = proc
        .stdin
        .take()
        .unwrap()
        .write_all(message.to_string().as_bytes());
    if send.is_err() {
        let _ = proc.kill();
        let _ = proc.wait();
        return Err("server-action-failed".into());
    }
    let pipe = proc.stdout.take().unwrap();
    let read = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        pipe.take(2 * 1024 * 1024)
            .read_to_end(&mut bytes)
            .map(|_| bytes)
    });
    let start = Instant::now();
    loop {
        match proc.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(_)) => return Err("server-runtime".into()),
            Ok(None) if start.elapsed() < Duration::from_secs(65) => {
                std::thread::sleep(Duration::from_millis(20))
            }
            _ => {
                let _ = proc.kill();
                let _ = proc.wait();
                return Err("server-action-failed".into());
            }
        }
    }
    let bytes = read
        .join()
        .ok()
        .and_then(|r| r.ok())
        .ok_or("server-action-failed")?;
    let mut output: Value = serde_json::from_slice(&bytes).map_err(|_| "server-runtime")?;
    if output["ok"] != true {
        return Err(output["code"]
            .as_str()
            .unwrap_or("server-action-failed")
            .to_owned());
    }
    Ok(output["result"].take())
}

#[cfg(all(test, windows))]
#[test]
#[ignore = "requires the runtime extracted by verify-windows.ps1"]
fn packaged_server_status() {
    let temp = tempfile::tempdir().unwrap();
    let runtime = Runtime {
        dir: PathBuf::from(std::env::var_os("VIRELO_TEST_RUNTIME").unwrap())
            .canonicalize()
            .unwrap(),
        profile: temp.path().to_owned(),
    };
    let data = temp.path().join("Server");
    let status = call(&runtime, &data, json!({"action":"status"})).unwrap();
    assert!(status["version"].is_string());
    assert_eq!(status["current"], Value::Null);
    std::fs::create_dir(&data).unwrap();
    let data = data.canonicalize().unwrap();
    let logs = call(&runtime, &data, json!({"action":"logs"})).unwrap();
    assert_eq!(logs["entries"], json!([]));
    std::fs::create_dir_all(data.join(".control")).unwrap();
    std::fs::write(data.join(".control/server.log"), "test entry\n").unwrap();
    let logs = call(&runtime, &data, json!({"action":"logs"})).unwrap();
    assert_eq!(logs["entries"][0]["text"], "test entry");
}

fn message(app: &App, key: &str) -> &'static str {
    let lang = app.locale.lock().map(|l| l.clone()).unwrap_or_default();
    let all=match key{
        "interface"=>[
            "Restart and share this server at the selected network address? Other devices on that network can attempt to sign in. Use a trusted network.",
            "再起動して下記のアドレスで共有しますか？ このネットワーク上の他の端末からログインを試せます。信頼できるネットワークでのみ許可してください。",
            "要重启并通过所选网络地址共享服务器吗？网络内其他设备可以尝试登录。仅在可信网络启用。",
            "다시 시작하고 선택한 네트워크 주소에서 서버를 공유할까요? 다른 기기에서 로그인을 시도할 수 있습니다. 신뢰하는 네트워크만 사용하세요.",
            "Перезапустить сервер и открыть доступ по выбранному адресу? Другие устройства в сети смогут пытаться войти. Используйте только доверенную сеть."
        ],
        "save"=>["Save this folder in the server library? Authorized accounts may see its contents on future runs.","このフォルダをサーバーのライブラリに保存しますか？ 次回以降も権限のあるアカウントから視聴できます。","要将此文件夹保存到服务器媒体库吗？以后运行时获准账号仍能查看。","서버 라이브러리에 이 폴더를 저장할까요? 이후에도 권한이 있는 계정이 볼 수 있습니다.","Сохранить папку в медиатеке сервера? Пользователи с доступом увидят её и при следующих запусках."],
        "share"=>["Share this server on all network interfaces? Anyone who can reach this PC can attempt to sign in. Use a trusted network. Playback will stop during restart.","このサーバーをすべてのネットワークで共有しますか？ このPCに接続できる人がログインを試せます。信頼できるネットワークでのみ許可してください。再起動中は再生が止まります。","要在所有网络接口共享服务器吗？其他设备可尝试登录。请仅在可信网络上启用。重启将中断播放。","모든 네트워크에서 서버를 공유하시겠습니까? 다른 기기에서 로그인을 시도할 수 있습니다. 신뢰하는 네트워크만 사용하세요. 다시 시작하면 재생이 멈춥니다.","Открыть сервер на всех сетевых интерфейсах? Устройства в сети смогут пытаться войти. Используйте только доверенную сеть. При перезапуске воспроизведение прервётся."],
        "stop"=>["Stop the server and interrupt playback?","サーバーを停止しますか？ 視聴中の再生も止まります。","要停止服务器并中断播放吗？","서버를 중지하고 재생을 종료하시겠습니까?","Остановить сервер и прервать воспроизведение?"],
        "restart"=>["Restart the server? Playback will be interrupted.","サーバーを再起動しますか？ 視聴中の再生も止まります。","要重启服务器吗？播放将中断。","서버를 다시 시작하시겠습니까? 재생이 멈춥니다.","Перезапустить сервер? Воспроизведение прервётся."],
        "reset"=>["Replace the administrator password and revoke their sessions?","管理者パスワードを再発行し、この管理者のセッションを無効にしますか？","要重置管理员密码并撤销会话吗？","관리자 암호를 변경하고 세션을 취소하시겠습니까?","Сбросить пароль администратора и завершить его сеансы?"],
        "profile"=>["Use this folder for server data? Select only a trusted private profile. Starting the server can update its database.","このフォルダをサーバーデータに使用しますか？ 起動時にデータベースが更新されることがあります。自分が管理するフォルダのみ選択してください。","将此文件夹用于服务器数据吗？请仅选择可信的私有目录。启动时可能更新数据库。","이 폴더를 서버 데이터에 사용할까요? 신뢰하는 개인 폴더만 선택하세요. 시작 시 데이터베이스가 업데이트될 수 있습니다.","Использовать эту личную папку для данных сервера? При запуске база может обновиться. Выбирайте только доверенные профили."],
        _=>["Add this folder to the running server until it stops? Authorized viewers may see these videos.","今回の起動中だけ、このフォルダをサーバーに追加しますか？ 権限のあるユーザーが視聴できるようになります。","将文件夹添加到本次运行的服务器吗？获准用户将能观看。","서버가 종료될 때까지 폴더를 추가할까요? 허용된 사용자가 시청할 수 있습니다.","Добавить папку до остановки сервера? Видео будут доступны пользователям с правами просмотра."],
    };
    all[match lang.as_str() {
        "ja" => 1,
        "zh-CN" => 2,
        "ko" => 3,
        "ru" => 4,
        _ => 0,
    }]
}
fn operation(win: WebviewWindow, app: &App, request: Request) -> Result<Value> {
    let mut host = app.host.try_lock().map_err(|_| "busy")?;
    if host
        .attached
        .as_mut()
        .is_some_and(|p| p.try_wait().ok().flatten().is_some())
    {
        host.attached = None;
    }
    let runtime = &app.runtime;
    let default = runtime.profile.join("Server");
    let action = request.action.as_str();
    if matches!(action, "default" | "choose" | "cli") {
        if host.attached.is_some() {
            return Err("stop-first".into());
        }
        let path = match action {
            "choose" => folder_dialog(&win, message(app, "profile"))?.ok_or("cancelled")?,
            "cli" => win
                .path()
                .home_dir()
                .map_err(|_| "profile")?
                .join(".virelo"),
            _ => default.clone(),
        };
        let path = if path.exists() {
            canonical(&path)?
        } else {
            path
        };
        if action != "default"
            && !confirm(
                &win,
                format!("{}\n\n{}", message(app, "profile"), visible(&path)),
            )
        {
            return Err("cancelled".into());
        }
        if path.parent().is_none() || path.is_file() {
            return Err("choose-subfolder".into());
        }
        host.profile = if action == "default" {
            None
        } else {
            Some(path)
        };
    }
    let data = host.profile.clone().unwrap_or(default);
    let invoke = |msg| call(runtime, &data, msg);
    let status = || invoke(json!({"action":"status"}));
    let id = request.identity.unwrap_or_default();
    let bind = request.host.unwrap_or_else(|| "127.0.0.1".into());
    if bind.parse::<std::net::IpAddr>().is_err() {
        return Err("invalid-action".into());
    }
    let network = !matches!(bind.as_str(), "127.0.0.1" | "::1");
    let port = request.port.unwrap_or(0);
    let mut request_data = json!({"action":action,"identity":id,"host":bind,"port":port});
    let prompt = |key, extra: &str| {
        let title = message(app, key);
        if confirm(&win, format!("{title}\n\n{}\n{extra}", visible(&data))) {
            Ok(())
        } else {
            Err("cancelled".to_string())
        }
    };
    match action {
        "stop" => {
            prompt("stop", "")?;
            request_data["owned"] = json!(host
                .attached
                .as_ref()
                .is_some_and(|p| id.starts_with(&format!("{}-", p.id()))));
        }
        "start" | "restart" | "configure" => {
            if network {
                if action != "restart" || id.is_empty() {
                    return Err("local-first".into());
                }
                let key = if matches!(bind.as_str(), "0.0.0.0" | "::") {
                    "share"
                } else {
                    "interface"
                };
                prompt(key, &bind)?;
                request_data["allowNetwork"] = json!(true);
            } else if action == "restart" {
                prompt("restart", &bind)?;
            }
        }
        "reset" => {
            let username = request.username.ok_or("invalid-name")?;
            if username.chars().any(char::is_control) || username.trim().is_empty() {
                return Err("invalid-name".into());
            }
            prompt("reset", &username)?;
            request_data["username"] = json!(username);
        }
        "addMedia" => {
            let picked = folder_dialog(&win, message(app, "add"))?.ok_or("cancelled")?;
            let path = canonical(&picked)?;
            if path.parent().is_none() {
                return Err("choose-subfolder".into());
            }
            prompt("add", &visible(&path))?;
            request_data["path"] = json!(visible(&path));
        }
        "logs" | "status" | "scan" | "choose" | "default" | "cli" | "browser" => {}
        _ => return Err("invalid-action".into()),
    }
    let mut state = match action {
        "status" | "choose" | "default" | "cli" => status()?,
        "browser" => {
            let s = status()?;
            if s["current"]["identity"] != id {
                return Err("server-changed".into());
            }
            let url = s["current"]["url"].as_str().ok_or("not-running")?;
            win.opener()
                .open_url(url, None::<&str>)
                .map_err(|_| "browser")?;
            s
        }
        "start" if request.attached == Some(true) => {
            if !status()?["current"].is_null() {
                return Err("already-running".into());
            }
            std::fs::create_dir_all(data.join(".control")).map_err(|_| "profile")?;
            let log = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(data.join(".control/server.log"))
                .map_err(|_| "profile")?;
            let proc = runner(runtime, "server/dist/cli.js")
                .args(["--foreground", "--no-open", "--no-tui", "--data"])
                .arg(node_path(&data))
                .arg(format!("--host={bind}"))
                .arg(format!("--port={port}"))
                .stderr(log.try_clone().map_err(|_| "profile")?)
                .stdout(log)
                .spawn()
                .map_err(|_| "server-runtime")?;
            let pid = proc.id();
            host.attached = Some(proc);
            let begin = Instant::now();
            loop {
                if let Ok(s) = status() {
                    if s["current"]["pid"] == pid {
                        break s;
                    }
                }
                if begin.elapsed() > Duration::from_secs(22)
                    || host
                        .attached
                        .as_mut()
                        .unwrap()
                        .try_wait()
                        .ok()
                        .flatten()
                        .is_some()
                {
                    host.shutdown();
                    return Err("server-action-failed".into());
                }
                std::thread::sleep(Duration::from_millis(180));
            }
        }
        _ => invoke(request_data)?,
    };
    if action == "stop" {
        host.shutdown();
    }
    state["profile"] = json!(visible(&data));
    state["attached"] = json!(host
        .attached
        .as_ref()
        .is_some_and(|p| state["current"]["pid"] == p.id()));
    Ok(state)
}
pub fn full_address(app: &App, identity: &str) -> Result<url::Url> {
    let host = app.host.try_lock().map_err(|_| "busy")?;
    let data = host
        .profile
        .clone()
        .unwrap_or_else(|| app.runtime.profile.join("Server"));
    let status = call(&app.runtime, &data, json!({"action":"status"}))?;
    let current = &status["current"];
    if identity.is_empty() || current["identity"] != identity {
        return Err("server-changed".into());
    }
    url::Url::parse(current["url"].as_str().ok_or("not-running")?).map_err(|_| "server-url".into())
}

#[tauri::command]
pub async fn manage_server(win: WebviewWindow, request: Request) -> Result<Value> {
    let handle = win.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || operation(win, &handle.state::<App>(), request))
        .await
        .map_err(|_| "server-action-failed")?
}

// Recheck the authenticated socket and the remote account on both sides
// of the picker. An arbitrary URL must never be able to request a local path.
#[tauri::command]
pub async fn save_server_folder(win: WebviewWindow, remote: u64) -> Result<bool> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = win.state::<App>();
        let server = app.connections.get(remote)?;
        let host = app.host.try_lock().map_err(|_| "busy")?;
        let data = host
            .profile
            .clone()
            .unwrap_or_else(|| app.runtime.profile.join("Server"));
        let verify = || -> Result<String> {
            let status = call(&app.runtime, &data, json!({"action":"status"}))?;
            let current = &status["current"];
            let url = current["url"].as_str().ok_or("not-running")?;
            if !server.can_add(url) {
                return Err("server-changed".into());
            }
            server.status()?;
            Ok(current["identity"]
                .as_str()
                .ok_or("server-changed")?
                .to_string())
        };
        let before = verify()?;
        let Some(path) = folder_dialog(&win, message(&app, "save"))? else {
            return Ok(false);
        };
        let path = canonical(&path)?;
        if path.parent().is_none() || !path.is_dir() {
            return Err("choose-subfolder".into());
        }
        if !confirm(
            &win,
            format!(
                "{}\n\n{}\n{}",
                message(&app, "save"),
                visible(&path),
                visible(&data)
            ),
        ) {
            return Ok(false);
        }
        if verify()? != before {
            return Err("server-changed".into());
        }
        server.post("libraries", json!({"path":visible(&path)}))?;
        Ok(true)
    })
    .await
    .map_err(|_| "server-action-failed")?
}
