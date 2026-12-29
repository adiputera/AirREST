fn main() {
    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if target_os == "android" {
        // NDK r27 defaults to 4 KiB; Android devices may use 16 KiB pages.
        println!("cargo:rustc-link-arg-cdylib=-Wl,-z,max-page-size=16384");
        println!("cargo:rustc-link-arg-cdylib=-Wl,-z,common-page-size=16384");
    }
    if target_os == "ios" {
        println!("cargo:rustc-link-lib=framework=AuthenticationServices");
    }

    let is_mobile = target_os == "android" || target_os == "ios";
    let mut attributes = tauri_build::Attributes::new();
    if !is_mobile {
        attributes = attributes.app_manifest(tauri_build::AppManifest::new().commands(&[
            "start_performance_run",
            "stop_performance_run",
            "update_performance_variables",
            "check_performance_capacity",
            "prepare_oauth_loopback",
            "wait_oauth_loopback",
            "cancel_oauth_loopback",
        ]));
    }
    attributes = attributes
        .plugin(
            "android-update",
            tauri_build::InlinedPlugin::new().commands(&["download", "browse"]),
        )
        .plugin(
            "ios-auth",
            tauri_build::InlinedPlugin::new().commands(&["authenticate", "cancel"]),
        )
        .plugin(
            "native-credential",
            tauri_build::InlinedPlugin::new().commands(&["read", "write", "remove"]),
        );
    tauri_build::try_build(attributes).expect("failed to build AirREST application metadata");
}
