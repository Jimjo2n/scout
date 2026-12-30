//! What belongs to this computer only: settings, last visits, previews and backups.

use crate::scan::{FileInfo, Scan};
use crate::store::{replace_file, text, Outcome};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub root: String,
    pub animations: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { root: String::new(), animations: true }
    }
}

pub fn folder() -> PathBuf {
    if let Some(folder) = std::env::var_os("SCOUT_DATA") {
        return folder.into();
    }
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| Path::new(&h).join(".cache")))
        .unwrap_or_else(std::env::temp_dir);
    base.join("Scout")
}

pub fn read_settings() -> Settings {
    let known = std::fs::read(folder().join("settings.json")).ok().and_then(|b| serde_json::from_slice(&b).ok());
    known.unwrap_or_else(|| Settings {
        root: crate::legacy::read_root(&folder()).unwrap_or_default(),
        ..Default::default()
    })
}

pub fn write_settings(settings: &Settings) -> Outcome<()> {
    replace_file(&folder().join("settings.json"), &serde_json::to_vec_pretty(settings).map_err(text)?)
}

/// How the files were the last time the person marked the project as seen.
#[derive(Default, Serialize, Deserialize)]
pub struct Visit {
    pub at: i64,
    pub files: BTreeMap<String, (u64, i64)>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Change {
    pub rel: String,
    pub kind: &'static str,
    pub at: i64,
}

impl Visit {
    pub fn of(files: &[FileInfo], at: i64) -> Self {
        Self { at, files: files.iter().map(|f| (f.rel.clone(), (f.size, f.modified))).collect() }
    }

    pub fn changes(&self, scan: &Scan) -> Vec<Change> {
        let mut out: Vec<Change> = scan
            .files
            .iter()
            .filter_map(|f| {
                let kind = match self.files.get(&f.rel) {
                    None => "added",
                    Some(before) if *before != (f.size, f.modified) => "changed",
                    Some(_) => return None,
                };
                Some(Change { rel: f.rel.clone(), kind, at: f.modified })
            })
            .collect();
        // When part of the folder could not be read, a file that is not listed may still exist.
        if scan.error.is_empty() && scan.unreadable == 0 && !scan.truncated {
            let present: HashSet<&str> = scan.files.iter().map(|f| f.rel.as_str()).collect();
            for rel in self.files.keys().filter(|r| !present.contains(r.as_str())) {
                out.push(Change { rel: rel.clone(), kind: "removed", at: scan.at });
            }
        }
        out
    }
}

fn visit_path(project: &str) -> PathBuf {
    folder().join("visits").join(format!("{project}.json"))
}

pub fn read_visit(project: &str) -> Option<Visit> {
    serde_json::from_slice(&std::fs::read(visit_path(project)).ok()?).ok()
}

pub fn write_visit(project: &str, visit: &Visit) -> Outcome<()> {
    replace_file(&visit_path(project), &serde_json::to_vec(visit).map_err(text)?)
}

/// Projects whose folder is outside the shared one, by project. Only for this computer.
pub fn read_places() -> BTreeMap<String, PathBuf> {
    std::fs::read(folder().join("places.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn write_place(project: &str, place: Option<&Path>) -> Outcome<()> {
    let mut places = read_places();
    let before = match place {
        Some(place) => places.insert(project.into(), place.into()),
        None => places.remove(project),
    };
    if before.as_deref() == place {
        return Ok(());
    }
    replace_file(&folder().join("places.json"), &serde_json::to_vec_pretty(&places).map_err(text)?)
}

/// A preview is tied to the size and date of the file, so it never shows an old sheet.
pub fn preview_path(file: &Path, size: u64, modified: i64) -> PathBuf {
    let key = format!("2|{}|{size}|{modified}", file.display());
    let name: String = Sha256::digest(key).iter().take(16).map(|b| format!("{b:02x}")).collect();
    folder().join("previews").join(format!("{name}.webp"))
}

/// Keeps the last copies of the PDFs that Scout replaced.
pub fn back_up(file: &Path) -> Outcome<()> {
    let folder = folder().join("backups");
    std::fs::create_dir_all(&folder).map_err(text)?;
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    std::fs::copy(file, folder.join(format!("{}-{name}", chrono::Utc::now().timestamp_millis()))).map_err(text)?;
    trim(&folder, 30);
    Ok(())
}

/// Deletes the oldest files of one of Scout's own folders, by name.
fn trim(folder: &Path, keep: usize) {
    let mut all: Vec<PathBuf> = std::fs::read_dir(folder).into_iter().flatten().flatten().map(|e| e.path()).collect();
    all.sort();
    for old in all.iter().take(all.len().saturating_sub(keep)) {
        let _ = std::fs::remove_file(old);
    }
}

/// Previews that have not been written for two months are made again when needed.
pub fn clean_previews() {
    for entry in std::fs::read_dir(folder().join("previews")).into_iter().flatten().flatten() {
        let old = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
        if old.is_some_and(|age| age.as_secs() > 60 * 86_400) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(rel: &str, size: u64) -> FileInfo {
        FileInfo { name: rel.into(), rel: rel.into(), size, modified: 5, exported: 5, dated: false, cloud_only: false }
    }

    #[test]
    fn tells_what_changed_since_the_last_visit() {
        let visit = Visit::of(&[file("a", 1), file("b", 1), file("c", 1)], 1);
        let mut scan = Scan { files: vec![file("a", 1), file("b", 2), file("d", 1)], at: 9, ..Default::default() };
        let kinds = |scan: &Scan| visit.changes(scan).into_iter().map(|c| (c.rel, c.kind)).collect::<Vec<_>>();
        let expected = |list: &[(&str, &'static str)]| list.iter().map(|(r, k)| (r.to_string(), *k)).collect::<Vec<_>>();
        assert_eq!(kinds(&scan), expected(&[("b", "changed"), ("d", "added"), ("c", "removed")]));
        scan.unreadable = 1;
        assert_eq!(kinds(&scan), expected(&[("b", "changed"), ("d", "added")]));
    }
}
