fn main() {
    #[cfg(target_os = "macos")]
    {
        println!("cargo:rerun-if-changed=src/apple_reminders.m");
        cc::Build::new()
            .file("src/apple_reminders.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("apple_reminders");
        println!("cargo:rustc-link-lib=framework=Foundation");
        println!("cargo:rustc-link-lib=framework=UserNotifications");
    }
    tauri_build::build();
}
