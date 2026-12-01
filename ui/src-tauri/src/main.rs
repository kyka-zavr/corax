#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use corax_core::Config;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|_app| {
            // The desktop app owns the gateway. If a standalone `corax serve`
            // is already listening, bind fails and we keep the existing one.
            tauri::async_runtime::spawn(async move {
                match Config::from_env() {
                    Ok(config) => {
                        if let Err(error) = corax_core::serve(config).await {
                            eprintln!("corax gateway stopped: {error}");
                        }
                    }
                    Err(error) => eprintln!("corax config error: {error}"),
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running corax");
}
