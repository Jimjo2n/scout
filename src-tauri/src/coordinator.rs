use crate::{local, platform, store::{self, text, Outcome}};
use serde::Serialize;
use std::{fs, path::{Path, PathBuf}, time::UNIX_EPOCH};

fn data() -> PathBuf { local::folder().join("Coordinator") }

#[tauri::command(async)]
pub fn browse_files(handle: tauri::AppHandle, start: Option<PathBuf>) -> Outcome<Vec<(PathBuf,PathBuf,Stamp)>> {
    use tauri_plugin_dialog::DialogExt;
    let mut dialog = handle.dialog().file().set_title("Add files to set");
    if let Some(dir) = start.filter(|p| p.is_dir()) {
        dialog = dialog.set_directory(dir);
    }
    dialog.blocking_pick_files().unwrap_or_default().into_iter().map(|file| {
        let path = file.into_path().map_err(text)?;
        let folder = path.parent().ok_or("Missing folder")?.to_owned();
        let info = stamp(&path).map_err(text)?;
        Ok((path,folder,info))
    }).collect()
}

#[tauri::command(async)]
pub fn workspace() -> Outcome<String> {
    match fs::read_to_string(data().join("projects.json")) {
        Ok(json) => Ok(json),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok("[]".into()),
        Err(e) => Err(text(e)),
    }
}

#[tauri::command(async)]
pub fn persist(json: String) -> Outcome<()> {
    let file = data().join("projects.json");
    if file.exists() {
        store::replace_file(&data().join("previous.json"), &fs::read(&file).map_err(text)?)?;
    }
    store::replace_file(&file, json.as_bytes())
}

#[derive(Serialize, PartialEq, Debug)]
pub struct Stamp { modified: u64, size: u64 }

fn stamp(path: &Path) -> std::io::Result<Stamp> {
    let m = path.metadata()?;
    if !m.is_file() { return Err(std::io::ErrorKind::InvalidInput.into()); }
    Ok(Stamp { modified: m.modified()?.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64, size: m.len() })
}

#[derive(Serialize)]
pub struct Entry { path: PathBuf, stamp: Option<Stamp>, missing: bool }

#[derive(Serialize)]
pub struct Report { files: Vec<Entry>, partial: bool }

#[tauri::command(async)]
pub fn inspect(root: PathBuf, paths: Option<Vec<PathBuf>>) -> Outcome<Report> {
    fs::read_dir(&root).map_err(text)?;
    let mut partial = false;
    let mut files = Vec::new();
    if let Some(paths) = paths {
        for path in paths {
            if !path.starts_with(&root) { return Err("Invalid folder".into()); }
            let info = stamp(&path);
            let missing = info.as_ref().is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound)
                && path.parent().is_some_and(|p| fs::read_dir(p).is_ok());
            files.push(Entry { path, stamp: info.ok(), missing });
        }
    } else {
        let local = local::folder();
        for item in walkdir::WalkDir::new(&root).into_iter().filter_entry(|e| {
            e.path() != local && e.file_name() != "_SCOUT" && e.file_name() != ".git"
        }) {
            let Ok(item) = item else { partial = true; continue };
            if !item.file_type().is_file() { continue; }
            let path = item.into_path();
            match stamp(&path) {
                Ok(s) => files.push(Entry { path, stamp: Some(s), missing: false }),
                Err(_) => partial = true,
            }
        }
    }
    Ok(Report { files, partial })
}

#[tauri::command(async)]
pub fn snapshot(path: PathBuf) -> Outcome<(PathBuf, Stamp)> {
    let before = stamp(&path).map_err(text)?;
    let target = data().join("versions").join(store::new_id());
    fs::create_dir_all(&target).map_err(text)?;
    let copy = target.join(path.file_name().ok_or("Invalid file")?);
    let mut input = fs::File::open(&path).map_err(text)?;
    let mut output = fs::File::create_new(&copy).map_err(text)?;
    let size = std::io::copy(&mut input, &mut output).map_err(text)?;
    output.sync_all().map_err(text)?;
    if size != before.size || stamp(&path).map_err(text)? != before {
        drop(output);
        let _ = fs::remove_file(&copy);
        return Err("The file changed during the copy. Try again.".into());
    }
    Ok((copy, before))
}

#[tauri::command(async)]
pub fn show_document(path: PathBuf, reveal: bool) -> Outcome<()> {
    if !path.is_absolute() || !path.is_file() { return Err("File unavailable".into()); }
    if reveal || !matches!(path.extension().and_then(|s| s.to_str()).unwrap_or("").to_ascii_lowercase().as_str(), "pdf" | "dwg") {
        platform::reveal(&path)
    } else { platform::open(&path) }
}

#[tauri::command(async)]
pub fn document_bytes(path: PathBuf) -> Outcome<tauri::ipc::Response> {
    if !matches!(path.extension().and_then(|s|s.to_str()).unwrap_or("").to_lowercase().as_str(),"pdf"|"dwg") || stamp(&path).map_err(text)?.size > 600 << 20 {
        return Err("Choose a PDF or DWG up to 600 MB.".into());
    }
    fs::read(path).map(tauri::ipc::Response::new).map_err(text)
}

#[test]
fn tracking_never_writes_to_project() {
    let d = tempfile::tempdir().unwrap();
    let root = d.path().to_owned();
    let file = root.join("drawing.dwg");
    fs::write(&file, b"123").unwrap();
    assert_eq!(inspect(root.clone(), None).unwrap().files.len(), 1);
    let report = inspect(root.clone(), Some(vec![file, root.join("missing.pdf")])).unwrap();
    assert_eq!(report.files[0].stamp.as_ref().unwrap().size, 3);
    assert!(report.files[1].missing);
    assert_eq!(fs::read_dir(root).unwrap().count(), 1);
}

#[tauri::command(async)]
pub fn revit_models() -> Vec<serde_json::Value> {
    let mut models = Vec::new();
    for entry in fs::read_dir(data().join("revit")).into_iter().flatten().flatten() {
        let path=entry.path();
        if path.extension().is_some_and(|s|s=="json") {
            if let Some(model)=fs::read(path).ok().and_then(|v|serde_json::from_slice(&v).ok()) {
                models.push(model);
            }
        }
    }
    models
}

