use crate::Result;
use std::path::PathBuf;
use tauri::Manager;

#[derive(Clone)]
pub struct Runtime {
    pub dir: PathBuf,
    pub profile: PathBuf,
}
impl Runtime {
    pub fn resolve(app: &tauri::App) -> Result<Self> {
        let mut profile = app.path().app_local_data_dir().map_err(|_| "profile")?;
        if cfg!(debug_assertions) {
            if let Some(dir) = std::env::var_os("VIRELO_TEST_PROFILE") {
                profile = PathBuf::from(dir);
            }
        }
        let dir = if cfg!(debug_assertions) {
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.runtime")
        } else {
            app.path()
                .resource_dir()
                .map_err(|_| "runtime")?
                .join("runtime")
        };
        Ok(Self { dir, profile })
    }
    pub fn mpv(&self) -> PathBuf {
        #[cfg(windows)]
        {
            self.dir.join("mpv/libmpv-2.dll")
        }
        #[cfg(target_os = "linux")]
        {
            PathBuf::from("libmpv.so.2")
        }
        #[cfg(target_os = "macos")]
        {
            if cfg!(debug_assertions) {
                let bundled = self.dir.join("bundle/mpv/libmpv.2.dylib");
                if bundled.is_file() {
                    return bundled;
                }
                for dir in ["/opt/homebrew/lib", "/usr/local/lib"] {
                    let path = PathBuf::from(dir).join("libmpv.2.dylib");
                    if path.is_file() {
                        return path;
                    }
                }
            }
            self.dir.join("mpv/libmpv.2.dylib")
        }
    }
    pub fn tool(&self, name: &str) -> PathBuf {
        let file = if cfg!(windows) {
            format!("{name}.exe")
        } else {
            name.to_owned()
        };
        let packaged = self.dir.join("bin").join(&file);
        if packaged.is_file() {
            return packaged;
        }
        #[cfg(target_os = "linux")]
        if name != "node" {
            return PathBuf::from("/usr/bin").join(&file);
        }
        if cfg!(debug_assertions) {
            let staged = self.dir.join("bundle/bin").join(&file);
            if staged.is_file() {
                return staged;
            }
            for dir in std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()) {
                let exe = dir.join(&file);
                if dir.is_absolute() && exe.is_file() {
                    return exe;
                }
            }
        }
        packaged
    }
}

pub fn child(program: &std::path::Path) -> std::process::Command {
    #[allow(unused_mut)]
    let mut command = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
}
