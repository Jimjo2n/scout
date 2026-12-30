#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod legacy;
mod local;
mod pdf_date;
mod platform;
mod scan;
mod store;
mod update;

use std::time::Duration;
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
    if has(&["uninstall", "desinstalar"]) {
        platform::uninstall();
        platform::message("Scout was removed from this computer. The team's project list was not touched.");
        return;
    }
    if tauri::webview_version().is_err() {
        platform::message("Scout needs Microsoft Edge WebView2, which is missing on this computer.\n\nInstall it from https://go.microsoft.com/fwlink/p/?LinkId=2124703 and open Scout again.");
        return;
    }
    if !has(&["portable"]) && installed_and_started() {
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
        .manage(commands::App::new())
        .invoke_handler(tauri::generate_handler![
            commands::status,
            commands::suggest_roots,
            commands::set_root,
            commands::set_animations,
            commands::pick_folder,
            commands::relative_folder,
            commands::folder_in_project,
            commands::save_card,
            commands::save_project,
            commands::parse_expected,
            commands::view_project,
            commands::mark_seen,
            commands::save_todo,
            commands::save_set,
            commands::remove_set,
            commands::save_version,
            commands::deliver,
            commands::open_stored,
            commands::copy_stored,
            commands::open_file,
            commands::read_file,
            commands::read_version,
            commands::pick_pdf,
            commands::save_pdf,
            commands::read_preview,
            commands::write_preview,
            commands::search,
        ])
        .setup(|app| {
            open_window(app)?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                local::clean_previews();
                let Ok(exe) = std::env::current_exe() else { return };
                update::clean(&exe);
                loop {
                    if let Ok(Some(version)) = update::check(&exe) {
                        *handle.state::<commands::App>().updated_to.lock().unwrap() = version;
                        return; // the running copy was replaced; the next start uses it
                    }
                    std::thread::sleep(Duration::from_secs(6 * 3600));
                }
            });
            Ok(())
        })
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
    window.build().map(|_| ())
}

/// Opening the downloaded file installs it and starts the installed copy, unless what is
/// installed is already newer.
fn installed_and_started() -> bool {
    let (Some(target), Ok(exe)) = (platform::installed_path(), std::env::current_exe()) else { return false };
    if exe.to_string_lossy().eq_ignore_ascii_case(&target.to_string_lossy()) {
        return false;
    }
    let installed = platform::hidden(&target)
        .arg("--version")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
    let keep = installed.is_ok_and(|v| update::newer(&v, update::VERSION) || v == update::VERSION && v != "0.0.0");
    if !keep {
        if let Err(error) = platform::install(&exe, &target) {
            platform::message(&format!("Scout could not be installed: {error}\n\nIf Scout is open, close it and try again."));
            return true;
        }
    }
    if let Err(error) = std::process::Command::new(&target).spawn() {
        platform::message(&format!("Scout was installed but could not start: {error}"));
    }
    true
}
