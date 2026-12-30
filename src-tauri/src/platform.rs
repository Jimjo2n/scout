//! What depends on Windows: OneDrive, opening files, installing.

use std::path::{Path, PathBuf};
use std::process::Command;

/// Marked by OneDrive as not downloaded: offline, recall on open or recall on data access.
pub fn cloud_only(meta: &std::fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & (0x1000 | 0x40000 | 0x400000) != 0
    }
    #[cfg(not(windows))]
    {
        let _ = meta;
        false
    }
}

/// Runs a program without flashing a console window.
pub fn hidden(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    command
}

/// `None` when it cannot be known.
pub fn onedrive_running() -> Option<bool> {
    if !cfg!(windows) {
        return None;
    }
    let out = hidden("tasklist.exe")
        .args(["/FI", "IMAGENAME eq OneDrive.exe", "/FO", "CSV", "/NH"])
        .output()
        .ok()?;
    Some(String::from_utf8_lossy(&out.stdout).to_lowercase().contains("onedrive.exe"))
}

/// Libraries that OneDrive syncs on this computer.
pub fn onedrive_folders() -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    if cfg!(windows) {
        let script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-ItemProperty 'HKCU:\\Software\\SyncEngines\\Providers\\OneDrive\\*' -ErrorAction SilentlyContinue | ForEach-Object { $_.MountPoint }";
        if let Ok(result) = hidden("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", script]).output() {
            for line in String::from_utf8_lossy(&result.stdout).lines() {
                out.push(PathBuf::from(line.trim().trim_start_matches('\u{feff}')));
            }
        }
    }
    for name in ["OneDriveCommercial", "OneDrive"] {
        out.extend(std::env::var_os(name).map(PathBuf::from));
    }
    let mut seen = std::collections::HashSet::new();
    out.retain(|p| p.is_dir() && seen.insert(p.to_string_lossy().to_lowercase()));
    out
}

/// Opening one of these would run it, so it is only shown in its folder.
const NEVER_OPEN: &str = " exe com scr pif bat cmd ps1 psm1 vbs vbe js jse wsf wsh hta msi msp msix appx appinstaller lnk url reg cpl jar scf chm hlp inf application gadget msc library-ms search-ms settingcontent-ms diagcab iso img vhd vhdx lsp fas vlx arx py pyw sh docm xlsm pptm xll ";

pub fn open(path: &Path) -> Result<(), String> {
    let ext = crate::scan::extension(&path.to_string_lossy());
    if path.is_file() && NEVER_OPEN.contains(&format!(" {ext} ")) {
        return reveal(path);
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        let wide = |s: &std::ffi::OsStr| s.encode_wide().chain([0]).collect::<Vec<u16>>();
        let (verb, file) = (wide("open".as_ref()), wide(path.as_os_str()));
        let folder = wide(path.parent().unwrap_or(path).as_os_str());
        let code = unsafe {
            ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), file.as_ptr(), std::ptr::null(), folder.as_ptr(), 1)
        } as isize;
        match code {
            31 => Err(format!("Windows has no program to open .{ext} files.")),
            c if c <= 32 => Err(format!("Windows could not open the file (code {c}).")),
            _ => Ok(()),
        }
    }
    #[cfg(not(windows))]
    Command::new("xdg-open").arg(path).spawn().map(|_| ()).map_err(|e| e.to_string())
}

pub fn reveal(path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{}\"", path.display()))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    Command::new("xdg-open").arg(path.parent().unwrap_or(path)).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Shown when there is no window to show it in.
pub fn message(text: &str) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::MessageBoxW;
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        unsafe { MessageBoxW(std::ptr::null_mut(), wide(text).as_ptr(), wide("Scout").as_ptr(), 0x40) };
    }
    #[cfg(not(windows))]
    eprintln!("{text}");
}

/// Same place as Scout 1.0, so its shortcuts keep working. No administrator rights needed.
pub fn installed_path() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    std::env::var_os("LOCALAPPDATA").map(|d| Path::new(&d).join("Programs").join("Scout").join("Scout.exe"))
}

fn quoted(path: &Path) -> String {
    format!("'{}'", path.display().to_string().replace('\'', "''"))
}

pub fn install(exe: &Path, target: &Path) -> std::io::Result<()> {
    let folder = target.parent().unwrap_or(target);
    std::fs::create_dir_all(folder)?;
    let new = folder.join("new-install.exe");
    std::fs::copy(exe, &new)?;
    if target.exists() {
        // Windows lets a running program be renamed, but not overwritten.
        std::fs::rename(target, folder.join(format!("old-{}.exe", std::process::id())))?;
    }
    std::fs::rename(&new, target)?;
    let script = format!(
        "$w=New-Object -ComObject WScript.Shell; foreach($d in 'Desktop','Programs'){{ $l=$w.CreateShortcut((Join-Path ([Environment]::GetFolderPath($d)) 'Scout.lnk')); $l.TargetPath={}; $l.WorkingDirectory={}; $l.Save() }}",
        quoted(target),
        quoted(folder)
    );
    // Scout still works without shortcuts.
    let _ = hidden("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", &script]).output();
    Ok(())
}

/// Removes the program and its shortcuts. The team's list is not touched.
pub fn uninstall() {
    let Some(folder) = installed_path().and_then(|p| p.parent().map(Path::to_path_buf)) else { return };
    let script = format!(
        "foreach($d in 'Desktop','Programs'){{ Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath($d)) 'Scout.lnk') -ErrorAction SilentlyContinue }}; Start-Sleep 3; Remove-Item -LiteralPath {} -Recurse -Force -ErrorAction SilentlyContinue",
        quoted(&folder)
    );
    let _ = hidden("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", &script]).spawn();
}
