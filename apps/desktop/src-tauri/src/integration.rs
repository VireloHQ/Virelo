use crate::Result;
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};

const TRAY: &str = "virelo-desktop";
const OPEN: &str = "virelo-restore";
const QUIT: &str = "virelo-quit";

#[derive(Default)]
pub struct Tray {
    hidden: Mutex<Option<String>>,
    actions: Mutex<Option<(MenuItem<Wry>, MenuItem<Wry>)>>,
}

pub fn hide_on_close(app: &AppHandle, label: &str) -> bool {
    if app.tray_by_id(TRAY).is_none() {
        return false;
    }
    let Some(window) = app.get_webview_window(label) else {
        return false;
    };
    if !window.is_visible().unwrap_or(false) || window.hide().is_err() {
        return false;
    }
    *app.state::<Tray>().hidden.lock().unwrap() = Some(label.to_owned());
    true
}

pub fn hidden(app: &AppHandle) -> bool {
    app.state::<Tray>().hidden.lock().unwrap().is_some()
}

pub fn restore(app: &AppHandle) {
    let label = app.state::<Tray>().hidden.lock().unwrap().take();
    let window = label
        .and_then(|name| app.get_webview_window(&name))
        .or_else(|| {
            app.get_webview_window("full")
                .filter(|w| w.is_visible().unwrap_or(false))
        })
        .or_else(|| app.get_webview_window("main"));
    if let Some(window) = window {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn forget_hidden(app: &AppHandle) {
    app.state::<Tray>().hidden.lock().unwrap().take();
}

pub fn menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    match event.id().as_ref() {
        OPEN => restore(app),
        QUIT => app.exit(0),
        _ => {}
    }
}

pub fn tray_event(app: &AppHandle, event: TrayIconEvent) {
    if let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state: MouseButtonState::Up,
        ..
    } = event
    {
        restore(app);
    }
}

#[tauri::command]
pub fn configure_tray(app: AppHandle, enabled: bool, open: String, quit: String) -> Result<()> {
    if app.state::<crate::App>().extra_window {
        return Ok(());
    }
    let state = app.state::<Tray>();
    let mut actions = state.actions.lock().map_err(|_| "busy")?;
    if !enabled {
        if hidden(&app) {
            restore(&app);
        }
        app.remove_tray_by_id(TRAY);
        *actions = None;
        return Ok(());
    }
    if let Some((show, exit)) = actions.as_ref() {
        show.set_text(open).map_err(|_| "tray-unavailable")?;
        exit.set_text(quit).map_err(|_| "tray-unavailable")?;
        return Ok(());
    }
    let show =
        MenuItem::with_id(&app, OPEN, open, true, None::<&str>).map_err(|_| "tray-unavailable")?;
    let exit =
        MenuItem::with_id(&app, QUIT, quit, true, None::<&str>).map_err(|_| "tray-unavailable")?;
    let menu = Menu::with_items(&app, &[&show, &exit]).map_err(|_| "tray-unavailable")?;
    let icon = app.default_window_icon().ok_or("tray-unavailable")?.clone();
    TrayIconBuilder::with_id(TRAY)
        .icon(icon)
        .tooltip("Virelo")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .build(&app)
        .map_err(|_| "tray-unavailable")?;
    *actions = Some((show, exit));
    Ok(())
}

#[cfg(windows)]
mod windows {
    use std::{env, io, path::Path};
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};

    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const NAME: &str = "Virelo";

    fn command(path: &Path) -> String {
        format!("\"{}\"", path.display())
    }

    pub fn startup(enabled: Option<bool>) -> io::Result<bool> {
        let user = RegKey::predef(HKEY_CURRENT_USER);
        let value = command(&env::current_exe()?);
        let existing = match user
            .open_subkey(RUN)
            .and_then(|key| key.get_value::<String, _>(NAME))
        {
            Ok(existing) => Some(existing),
            Err(e) if e.kind() == io::ErrorKind::NotFound => None,
            Err(e) => return Err(e),
        };
        let registered = existing
            .as_ref()
            .is_some_and(|s| s.eq_ignore_ascii_case(&value));
        match enabled {
            Some(true) if !registered => user.create_subkey(RUN)?.0.set_value(NAME, &value)?,
            Some(false) if registered => user.create_subkey(RUN)?.0.delete_value(NAME)?,
            _ => return Ok(registered),
        }
        Ok(!registered)
    }

    const SETTINGS: &str = r"Software\Virelo\Desktop";

    pub fn language() -> Option<String> {
        RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(SETTINGS)
            .ok()?
            .get_value("Language")
            .ok()
    }

    pub fn save_language(code: &str) -> io::Result<()> {
        if language().as_deref() != Some(code) {
            RegKey::predef(HKEY_CURRENT_USER)
                .create_subkey(SETTINGS)?
                .0
                .set_value("Language", &code)?;
        }
        Ok(())
    }

    #[test]
    fn startup_quotes_the_entire_desktop_path() {
        assert_eq!(
            command(Path::new(r"C:\My Videos\Virelo\virelo-desktop.exe")),
            r#""C:\My Videos\Virelo\virelo-desktop.exe""#
        );
    }
}

#[cfg(windows)]
pub fn sync_language(code: &str) -> Result<()> {
    if cfg!(debug_assertions) && std::env::var_os("VIRELO_TEST_PROFILE").is_some() {
        return Ok(());
    }
    windows::save_language(code).map_err(|_| "language-unavailable".into())
}

#[tauri::command]
pub fn setup_language() -> Option<String> {
    #[cfg(windows)]
    {
        if cfg!(debug_assertions) && std::env::var_os("VIRELO_TEST_PROFILE").is_some() {
            return None;
        }
        windows::language()
    }
    #[cfg(not(windows))]
    None
}

#[tauri::command]
pub fn login_startup(_app: AppHandle, enabled: Option<bool>) -> Result<bool> {
    #[cfg(windows)]
    {
        windows::startup(enabled).map_err(|_| "startup-unavailable".into())
    }
    #[cfg(not(windows))]
    {
        use tauri_plugin_autostart::ManagerExt;
        let manager = _app.autolaunch();
        let active = manager.is_enabled().map_err(|_| "startup-unavailable")?;
        match enabled {
            Some(true) if !active => manager.enable(),
            Some(false) if active => manager.disable(),
            _ => return Ok(active),
        }
        .map_err(|_| "startup-unavailable")?;
        manager
            .is_enabled()
            .map_err(|_| "startup-unavailable".into())
    }
}
