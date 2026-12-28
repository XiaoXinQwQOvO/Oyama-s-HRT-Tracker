#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod passkey;

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![passkey::desktop_passkey])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::ThemeChanged(theme) = event {
                use tauri::Manager;
                if let Some(webview) = window.get_webview_window("main") {
                    let dark = matches!(theme, tauri::Theme::Dark);
                    let _ = webview.eval(format!(
                        "window.dispatchEvent(new CustomEvent('hrt:system-theme',{{detail:{dark}}}))"
                    ));
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
