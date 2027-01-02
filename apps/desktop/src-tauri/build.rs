fn main() {
    println!("cargo:rerun-if-changed=icons");
    let platform = std::env::var("CARGO_CFG_TARGET_OS").unwrap();
    if platform == "linux" || platform == "macos" {
        let mut build = cc::Build::new();
        if platform == "linux" {
            for library in ["mpv", "gtk+-3.0", "epoxy"] {
                let config = pkg_config::probe_library(library)
                    .expect("Install libmpv and platform development packages");
                build.includes(config.include_paths);
            }
            build.file("native/linux.c");
        } else if std::path::Path::new("../.runtime/mpv-0.42.0/include/mpv/client.h").exists() {
            build.include("../.runtime/mpv-0.42.0/include");
        } else {
            // macOS loads libmpv dynamically. Only its headers are needed here.
            // Querying the link flags also requires all private .pc files.
            let prefix = std::process::Command::new("brew")
                .args(["--prefix", "mpv"])
                .output()
                .expect("Install Homebrew and mpv");
            assert!(prefix.status.success(), "Cannot locate Homebrew mpv");
            let prefix = String::from_utf8(prefix.stdout).unwrap();
            build.include(std::path::Path::new(prefix.trim()).join("include"));
        }
        if platform == "macos" {
            build
                .file("native/mac.m")
                .flag("-fobjc-arc")
                .flag("-Wno-deprecated-declarations");
            println!("cargo:rustc-link-lib=framework=Cocoa");
            println!("cargo:rustc-link-lib=framework=CoreGraphics");
            println!("cargo:rustc-link-lib=framework=QuartzCore");
            println!("cargo:rustc-link-lib=framework=OpenGL");
            println!("cargo:rustc-link-arg=-Wl,-rpath,@executable_path/../Resources/runtime/mpv");
        }
        println!("cargo:rerun-if-changed=native");
        build.compile("virelo_surface");
    }
    let playback =
        tauri_build::InlinedPlugin::new().commands(&[
            "begin", "end", "block", "switch_mode", "tv_pip", "transport", "external_link",
        ]);
    tauri_build::try_build(tauri_build::Attributes::new().plugin("viewer", playback))
        .expect("build desktop");
}
