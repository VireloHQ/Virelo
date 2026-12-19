fn main() {
    let platform = std::env::var("CARGO_CFG_TARGET_OS").unwrap();
    if platform == "linux" || platform == "macos" {
        let mut build = cc::Build::new();
        let mut libraries = vec!["mpv"];
        if platform == "linux" {
            libraries.extend(["gtk+-3.0", "epoxy"]);
            build.file("native/linux.c");
        } else {
            build
                .file("native/mac.m")
                .flag("-fobjc-arc")
                .flag("-Wno-deprecated-declarations");
            println!("cargo:rustc-link-lib=framework=Cocoa");
            println!("cargo:rustc-link-lib=framework=OpenGL");
            println!("cargo:rustc-link-arg=-Wl,-rpath,@executable_path/../Resources/runtime/mpv");
        }
        for library in libraries {
            // libmpv is loaded by absolute bundle path on macOS. Never bake
            // the build machine's Homebrew install name into the executable.
            let config = pkg_config::Config::new()
                .cargo_metadata(platform == "linux" || library != "mpv")
                .probe(library)
                .expect("Install libmpv and platform development packages");
            build.includes(config.include_paths);
        }
        println!("cargo:rerun-if-changed=native");
        build.compile("virelo_surface");
    }
    tauri_build::build()
}
