//! Keeps the installed copy up to date from the GitHub releases.
//!
//! Scout 1.0 updates the same way, so the names `Scout.exe`, `version.json` and the
//! `--autoprueba` option must stay: they are how a 1.0 copy moves to this version.

use crate::platform::hidden;
use crate::store::text;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::Path;
use std::time::{Duration, Instant};

pub const VERSION: &str = match option_env!("SCOUT_VERSION") {
    Some(v) => v,
    None => "0.0.0",
};
const REPOSITORY: &str = match option_env!("SCOUT_REPOSITORY") {
    Some(r) => r,
    None => "",
};

#[derive(Deserialize)]
struct Manifest {
    version: String,
    sha256: String,
}

fn parts(version: &str) -> Option<[u32; 3]> {
    let all: Vec<u32> = version.split('.').map(|p| p.parse().ok()).collect::<Option<_>>()?;
    all.try_into().ok()
}

pub fn newer(a: &str, b: &str) -> bool {
    matches!((parts(a), parts(b)), (Some(a), Some(b)) if a > b)
}

fn download(url: &str, limit: u64) -> Result<Vec<u8>, String> {
    let tls = native_tls::TlsConnector::new().map_err(text)?;
    let agent = ureq::AgentBuilder::new()
        .tls_connector(std::sync::Arc::new(tls))
        .try_proxy_from_env(true)
        .timeout(Duration::from_secs(300))
        .build();
    let mut bytes = Vec::new();
    let response = agent.get(url).set("User-Agent","Scout-Windows").call().map_err(text)?;
    response.into_reader().take(limit + 1).read_to_end(&mut bytes).map_err(text)?;
    if bytes.len() as u64 > limit {
        return Err("the download is too large".into());
    }
    Ok(bytes)
}

/// Downloads the newest version, if any, and leaves it ready for the next start.
pub fn check(exe: &Path) -> Result<Option<String>, String> {
    if REPOSITORY.is_empty() || parts(VERSION).is_none() || VERSION == "0.0.0" {
        return Err("this copy has no repository configured".into());
    }
    let base = format!("https://github.com/{REPOSITORY}/releases");
    let manifest: Manifest =
        serde_json::from_slice(&download(&format!("{base}/latest/download/version.json"), 1 << 16)?).map_err(text)?;
    if !newer(&manifest.version, VERSION) {
        return Ok(None);
    }
    let program = download(&format!("{base}/download/v{}/Scout.exe", manifest.version), 200 << 20)?;
    replace(exe, &program, &manifest.sha256)?;
    Ok(Some(manifest.version))
}

fn replace(exe: &Path, program: &[u8], sha256: &str) -> Result<(), String> {
    let hash: String = Sha256::digest(program).iter().map(|b| format!("{b:02x}")).collect();
    if !hash.eq_ignore_ascii_case(sha256) {
        return Err("the download does not match its checksum".into());
    }
    let ending = exe.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let new = exe.with_file_name(format!("new-{}{ending}", std::process::id()));
    std::fs::write(&new, program).map_err(text)?;
    let result = (|| {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&new, std::fs::Permissions::from_mode(0o755)).map_err(text)?;
        }
        // A version that does not start must never replace one that works.
        self_test(&new)?;
        let old = exe.with_file_name(format!("old-{}{ending}", chrono::Utc::now().timestamp_millis()));
        std::fs::rename(exe, &old).map_err(text)?;
        std::fs::rename(&new, exe).map_err(|e| {
            let _ = std::fs::rename(&old, exe);
            text(e)
        })
    })();
    let _ = std::fs::remove_file(&new);
    result
}

fn self_test(program: &Path) -> Result<(), String> {
    let mut child = hidden(program).arg("--self-test").spawn().map_err(|e| format!("it does not start: {e}"))?;
    let start = Instant::now();
    loop {
        match child.try_wait().map_err(text)? {
            Some(status) if status.success() => return Ok(()),
            Some(_) => return Err("it failed its own test".into()),
            None if start.elapsed() > Duration::from_secs(60) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("it did not answer".into());
            }
            None => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

/// Removes the leftovers of earlier updates, including those of Scout 1.0.
pub fn clean(exe: &Path) {
    let Some(folder) = exe.parent() else { return };
    for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let leftover = ["old-", "new-", "anterior-", "nuevo-"].iter().any(|p| name.starts_with(p));
        if leftover && name.ends_with(".exe") {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions_by_number() {
        assert!(newer("2.0.10", "2.0.9") && newer("2.0.1", "1.0.40"));
        assert!(!newer("2.0.9", "2.0.9") && !newer("2.0", "1.0.0") && !newer("x.0.0", "1.0.0"));
    }

    #[cfg(unix)]
    #[test]
    fn only_a_working_download_replaces_the_program() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("app");
        std::fs::write(&exe, "current").unwrap();
        let sum = |b: &[u8]| Sha256::digest(b).iter().map(|b| format!("{b:02x}")).collect::<String>();
        let current = || std::fs::read(&exe).unwrap() == b"current";
        let (good, bad) = (b"#!/bin/sh\nexit 0\n", b"#!/bin/sh\nexit 1\n");
        assert!(replace(&exe, good, &sum(b"other")).is_err() && current());
        assert!(replace(&exe, bad, &sum(bad)).is_err() && current());
        assert!(replace(&exe, b"not a program", &sum(b"not a program")).is_err() && current());
        replace(&exe, good, &sum(good)).unwrap();
        assert_eq!(std::fs::read(&exe).unwrap(), good);
    }
}

#[tauri::command(async)]
pub fn install_latest(app: tauri::AppHandle) -> Result<String,String> {
    let url="https://api.github.com/repos/Jimjo2n/scout/releases/latest";
    let release:serde_json::Value=serde_json::from_slice(&download(url,1<<20)?).map_err(text)?;
    let tag=release["tag_name"].as_str().ok_or("Release has no version.")?;
    let version=tag.trim_start_matches('v');
    let current=if VERSION=="0.0.0" {"2.0.0"} else {VERSION};
    if !newer(version,current){return Ok(format!("No newer compatible release. Scout {current}"));}
    let asset=release["assets"].as_array().and_then(|a|a.iter().find(|item|item["name"]=="ScoutSetup.exe"))
        .ok_or("The latest release has no compatible installer.")?;
    let digest=asset["digest"].as_str().and_then(|d|d.strip_prefix("sha256:")).ok_or("Missing installer checksum.")?;
    let bytes=download(&format!("https://github.com/Jimjo2n/scout/releases/download/{tag}/ScoutSetup.exe"),200<<20)?;
    if format!("{:x}",Sha256::digest(&bytes))!=digest{return Err("Installer checksum mismatch.".into())}
    let setup=crate::local::folder().join("updates").join(format!("ScoutSetup-{version}.exe"));
    crate::store::replace_file(&setup,&bytes)?;
    std::process::Command::new(setup).arg("--update").arg(std::process::id().to_string()).spawn().map_err(text)?;
    app.exit(0);
    Ok("Restarting Scout".into())
}

