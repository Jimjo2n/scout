//! What depends on Windows: cloud folders, opening files, installing.

use std::path::{Path, PathBuf};
use std::process::Command;

/// Marked by the cloud program as not downloaded: offline, recall on open or recall on data access.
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

/// Programs that keep a folder in the cloud, when their process name is known. Any other one
/// works the same, but Scout cannot tell whether it is closed.
const CLOUDS: &[(&str, &str)] = &[
    ("OneDrive", "onedrive.exe"),
    ("Dropbox", "dropbox.exe"),
    ("Google Drive", "googledrivefs.exe"),
    ("Box", "box.exe"),
    ("Nextcloud", "nextcloud.exe"),
];

#[derive(Clone, Debug, PartialEq)]
pub struct CloudFolder {
    pub cloud: String,
    pub path: PathBuf,
}

/// Prints "cloud|folder" for every synced folder: the ones OneDrive keeps, the ones any
/// program registers with Windows, and the usual places of those that do neither.
const FIND_CLOUDS: &str = r#"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
Get-ItemProperty 'HKCU:\Software\SyncEngines\Providers\OneDrive\*' | ForEach-Object { "OneDrive|$($_.MountPoint)" }
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\SyncRootManager' | ForEach-Object {
  $folder = (Get-Item (Join-Path $_.PSPath 'UserSyncRoots')).GetValue($me)
  if ($folder) { "$($_.PSChildName.Split('!')[0])|$folder" }
}
foreach ($base in $env:LOCALAPPDATA, $env:APPDATA) {
  $info = Get-Content (Join-Path $base 'Dropbox\info.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($info) { $info.PSObject.Properties | ForEach-Object { "Dropbox|$($_.Value.path)" } }
}
[IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady -and $_.VolumeLabel -like 'Google Drive*' } | ForEach-Object {
  "Google Drive|$($_.Name)"
  Get-ChildItem $_.Name -Directory | Get-ChildItem -Directory | ForEach-Object { "Google Drive|$($_.FullName)" }
}
foreach ($name in 'Dropbox', 'Box', 'Google Drive', 'Nextcloud') { "$name|$(Join-Path $env:USERPROFILE $name)" }
"#;

fn read_clouds(lines: &str) -> Vec<CloudFolder> {
    let mut seen = std::collections::HashSet::new();
    lines
        .lines()
        .filter_map(|line| {
            let (cloud, path) = line.trim().trim_start_matches('\u{feff}').split_once('|')?;
            let path = path.trim_end_matches(['\\', '/']);
            // "G:" alone means the current folder of that drive.
            let path = if path.ends_with(':') { format!("{path}\\") } else { path.to_string() };
            let wanted = !path.is_empty() && seen.insert(path.to_lowercase());
            wanted.then(|| CloudFolder { cloud: cloud_name(cloud), path: path.into() })
        })
        .collect()
}

/// Windows stores names such as "OneDrive" or "GoogleDrive"; the known ones are shown as people write them.
fn cloud_name(raw: &str) -> String {
    let plain = |s: &str| s.to_lowercase().replace(' ', "");
    CLOUDS
        .iter()
        .find(|(name, _)| plain(raw).starts_with(&plain(name)))
        .map_or(raw.trim(), |(name, _)| name)
        .to_string()
}

pub fn cloud_folders() -> Vec<CloudFolder> {
    let mut lines = String::new();
    if cfg!(windows) {
        if let Ok(result) = hidden("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", FIND_CLOUDS]).output() {
            lines = String::from_utf8_lossy(&result.stdout).into();
        }
    }
    for name in ["OneDriveCommercial", "OneDrive"] {
        if let Ok(folder) = std::env::var(name) {
            lines.push_str(&format!("\nOneDrive|{folder}"));
        }
    }
    let mut out = read_clouds(&lines);
    out.retain(|c| c.path.is_dir());
    out
}

/// The cloud that keeps a folder. `None` for a local or network folder.
pub fn cloud_of(folder: &Path, clouds: &[CloudFolder]) -> Option<String> {
    let parts = |p: &Path| -> Vec<String> {
        p.to_string_lossy().to_lowercase().split(['\\', '/']).filter(|s| !s.is_empty()).map(String::from).collect()
    };
    let wanted = parts(folder);
    clouds
        .iter()
        .filter(|c| wanted.starts_with(&parts(&c.path)))
        .max_by_key(|c| parts(&c.path).len())
        .map(|c| c.cloud.clone())
}

/// `None` when it cannot be known.
pub fn cloud_running(cloud: &str) -> Option<bool> {
    let (_, process) = CLOUDS.iter().find(|(name, _)| *name == cloud)?;
    if !cfg!(windows) {
        return None;
    }
    let filter = format!("IMAGENAME eq {process}");
    let out = hidden("tasklist.exe").args(["/FI", &filter, "/FO", "CSV", "/NH"]).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).to_lowercase().contains(process))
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_any_cloud() {
        let clouds = read_clouds(
            "\u{feff}OneDrive|C:\\Users\\ana\\OneDrive - Team\r\nOneDrive|c:\\users\\ana\\onedrive - team\r\nEgnyte|\r\nDropbox|C:\\Users\\ana\\Dropbox\r\nGoogleDriveFS|G:\\\r\nWorkDrive|D:\\Work\r\n",
        );
        assert_eq!(clouds.len(), 4);
        let of = |p: &str| cloud_of(Path::new(p), &clouds);
        assert_eq!(of("C:\\Users\\Ana\\OneDrive - Team\\Projects").as_deref(), Some("OneDrive"));
        assert_eq!(of("G:\\Shared drives\\Projects").as_deref(), Some("Google Drive"));
        assert_eq!(of("D:\\Work\\Projects").as_deref(), Some("WorkDrive"));
        assert_eq!(of("C:\\Users\\ana\\Dropbox 2"), None);
        assert_eq!(of("\\\\server\\projects"), None);
        assert_eq!(cloud_running("WorkDrive"), None);
    }
}
