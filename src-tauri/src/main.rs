#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod coordinator;
mod legacy;
mod local;
mod pdf_date;
mod platform;
mod scan;
mod store;
mod update;


use tauri::Manager;

fn main() {
    let options: Vec<String> = std::env::args().skip(1).map(|a| a.trim_start_matches('-').to_string()).collect();
    let has = |names: &[&str]| options.iter().any(|o| names.contains(&o.as_str()));

    if has(&["version"]) {
        println!("{}", update::VERSION);
        return;
    }
    // "autoprueba" and "desinstalar" are the names Scout 1.0 used.
    if has(&["self-test", "autoprueba"]) {
        // Without WebView2 there would be no window, so an older copy must not be replaced.
        if let Err(error) = tauri::webview_version() {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return;
    }
    if tauri::webview_version().is_err() {
        platform::message("Scout needs Microsoft Edge WebView2, which is missing on this computer.\n\nInstall it from https://go.microsoft.com/fwlink/p/?LinkId=2124703 and open Scout again.");
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::pick_folder,
            update::install_latest,
            coordinator::browse_files,
            text_menu,
            commands::pick_pdf,
            commands::save_pdf,
            coordinator::revit_models,
            coordinator::workspace,
            coordinator::persist,
            coordinator::inspect,
            coordinator::snapshot,
            coordinator::show_document,
            coordinator::document_bytes,
        ])
        .setup(|app| { open_window(app)?; Ok(()) })
        .run(tauri::generate_context!())
        .expect("Scout could not start");
}

fn open_window(app: &tauri::App) -> tauri::Result<()> {
    let mut window = tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?;
    // Only tests/window.mjs sets this. WebView2 ignores its own variable for extra arguments
    // because Tauri always passes some, so those are repeated here.
    if let Some(port) = std::env::var("SCOUT_TEST_PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
        window = window.additional_browser_args(&format!(
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"
        ));
    }
    let window = window.build()?;
    #[cfg(windows)]
    window.with_webview(|view| {
        use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
        use windows_core::Interface;
        // Tauri dispatches this closure on the WebView's UI thread.
        unsafe {
            if let Ok(settings) = view.controller().CoreWebView2().and_then(|web| web.Settings()) {
                let _ = settings.SetAreDefaultContextMenusEnabled(false);
                if let Ok(keys) = settings.cast::<ICoreWebView2Settings3>() {
                    let _ = keys.SetAreBrowserAcceleratorKeysEnabled(false);
                }
            }
        }
    })?;
    Ok(())
}

#[tauri::command]
fn text_menu(window: tauri::WebviewWindow) -> Result<(), String> {
    let menu = tauri::menu::MenuBuilder::new(&window)
        .undo().redo().separator().cut().copy().paste().separator().select_all()
        .build().map_err(store::text)?;
    window.popup_menu(&menu).map_err(store::text)
}


