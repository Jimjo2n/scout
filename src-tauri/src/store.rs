//! What the team shares. Everything lives in `_SCOUT`, inside the shared folder, with one
//! small file per item so that two people rarely write to the same one. No server needed.
//!
//! _SCOUT/projects/<project>/project.json
//! _SCOUT/projects/<project>/todos/<id>.json
//! _SCOUT/projects/<project>/sets/<id>.json
//! _SCOUT/projects/<project>/versions/<id>/version.json + the file
//! _SCOUT/projects/<project>/deliveries/<id>/delivery.json + the ZIP

use crate::scan::{extension, millis, strip_accents};
use chrono::Utc;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

/// Renaming it would hide the team's list from the installed copies.
pub const DATA_FOLDER: &str = "_SCOUT";

pub type Outcome<T> = Result<T, String>;

pub fn text<E: std::fmt::Display>(error: E) -> String {
    error.to_string()
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Expectation {
    pub name: String,
    pub expected: Vec<String>,
    pub model_changed: Option<i64>,
    pub model_changed_by: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Project {
    pub id: String,
    pub number: String,
    pub name: String,
    pub client: String,
    pub status: String,
    pub owner: String,
    pub about: String,
    pub contacts: String,
    pub next_step: String,
    pub notes: String,
    /// What the card shows. `None` follows what the team chose in Settings.
    pub fields: Option<Vec<String>>,
    /// Values of the fields that the team added.
    pub extra: BTreeMap<String, String>,
    /// Relative to the shared folder, always with "/". `ELSEWHERE` when it is outside: then
    /// each computer keeps its own path.
    pub folder: String,
    pub groups: BTreeMap<String, Expectation>,
    pub edited: i64,
    pub edited_by: String,
    /// Fingerprint of the file that was read. Never stored.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub version: String,
}

pub trait Item: Serialize + DeserializeOwned {
    const FOLDER: &'static str;
    fn id(&self) -> &str;
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Todo {
    pub id: String,
    pub text: String,
    pub owner: String,
    pub due: String,
    /// Sheet code or file name it refers to.
    pub about: String,
    pub done: bool,
    pub done_at: i64,
    pub done_by: String,
    pub answer: String,
    pub at: i64,
    pub by: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FileSet {
    pub id: String,
    pub name: String,
    /// Files chosen one by one.
    pub files: Vec<String>,
    /// Folders whose files always belong to the set.
    pub folders: Vec<String>,
    pub at: i64,
    pub by: String,
    /// What a newer Scout stored here, such as a linked Revit sheet set. It is kept as it is, so
    /// a computer that has not updated yet does not erase it.
    #[serde(flatten)]
    pub other: serde_json::Map<String, serde_json::Value>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Version {
    pub id: String,
    pub rel: String,
    pub file: String,
    pub note: String,
    pub size: u64,
    pub modified: i64,
    pub sha256: String,
    pub at: i64,
    pub by: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Delivered {
    pub rel: String,
    pub size: u64,
    pub modified: i64,
    pub sha256: String,
}

/// One export from Revit. The Revit extension writes it; Scout only reads it.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Export {
    pub id: String,
    pub set_name: String,
    pub complete: bool,
    pub files: Vec<Exported>,
    pub at: i64,
    pub by: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Exported {
    pub rel: String,
    pub number: String,
    /// Why this sheet did not come out, if it did not.
    pub error: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Delivery {
    pub id: String,
    pub name: String,
    pub set: String,
    pub note: String,
    pub zip: String,
    pub size: u64,
    pub files: Vec<Delivered>,
    pub at: i64,
    pub by: String,
}

macro_rules! item {
    ($type:ty, $folder:literal) => {
        impl Item for $type {
            const FOLDER: &'static str = $folder;
            fn id(&self) -> &str {
                &self.id
            }
        }
    };
}
item!(Todo, "todos");
item!(FileSet, "sets");
item!(Version, "versions");
item!(Delivery, "deliveries");
item!(Export, "exports");

pub fn new_id() -> String {
    let bytes: [u8; 6] = rand::random();
    hex(&bytes)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn valid_id(id: &str) -> bool {
    id.len() == 12 && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Accepts only paths that stay inside the folder they are joined to.
pub fn safe_relative(rel: &str) -> Option<String> {
    let rel = rel.trim().replace('\\', "/");
    if rel.is_empty() || rel.starts_with('/') || rel.contains([':', '\0']) {
        return None;
    }
    let mut parts: Vec<&str> = Vec::new();
    for part in rel.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            other => parts.push(other),
        }
    }
    Some(if parts.is_empty() { ".".into() } else { parts.join("/") })
}

pub const ELSEWHERE: &str = "@elsewhere";

/// The path of a folder inside another, written the way the team shares it. Windows does not
/// tell capital letters apart, and the same folder can have two names, such as a drive and
/// the server behind it.
pub fn relative_to(base: &Path, path: &Path) -> Option<String> {
    let inside = |base: &Path, path: &Path| {
        let (mut base, mut path) = (base.components(), path.components());
        for part in base.by_ref() {
            let other = path.next()?;
            if part.as_os_str().to_string_lossy().to_lowercase() != other.as_os_str().to_string_lossy().to_lowercase() {
                return None;
            }
        }
        safe_relative(&format!("./{}", path.as_path().to_string_lossy()))
    };
    inside(base, path).or_else(|| inside(&base.canonicalize().ok()?, &path.canonicalize().ok()?))
}

/// Where the files of a project are on this computer.
pub fn project_base(root: &Path, project: &Project) -> PathBuf {
    let own = if project.folder == ELSEWHERE { crate::local::read_places().remove(&project.id) } else { None };
    own.unwrap_or_else(|| root.join(&project.folder))
}

/// A piece of information that a project card can have.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct CardField {
    pub id: String,
    pub label: String,
    /// "line", "long", "date" or "status".
    pub kind: String,
    /// Whether new projects start with it.
    pub shown: bool,
}

/// The team's choice of fields, the same for everyone.
pub fn read_card(root: &Path) -> Vec<CardField> {
    fs::read(root.join(DATA_FOLDER).join("card.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

pub fn save_card(root: &Path, mut card: Vec<CardField>) -> Outcome<()> {
    for field in &mut card {
        field.label = field.label.trim().into();
        if field.label.is_empty() || field.id.is_empty() {
            return Err("Every field needs a name.".into());
        }
    }
    write_json(&root.join(DATA_FOLDER).join("card.json"), &card)
}

fn projects_folder(root: &Path) -> PathBuf {
    root.join(DATA_FOLDER).join("projects")
}

/// True when the folder already holds a team list, from this version or from 1.0.
pub fn has_list(folder: &Path) -> bool {
    projects_folder(folder).is_dir() || folder.join(DATA_FOLDER).join("proyectos").is_dir()
}

fn fingerprint(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes)[..8])
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> Outcome<()> {
    let bytes = serde_json::to_vec_pretty(value).map_err(text)?;
    replace_file(path, &bytes)
}

/// Writes next to the target and renames, so nobody ever sees half a file.
pub fn replace_file(path: &Path, bytes: &[u8]) -> Outcome<()> {
    let folder = path.parent().ok_or("Invalid path.")?;
    fs::create_dir_all(folder).map_err(text)?;
    let temporary = folder.join(format!("{}.scout-tmp", new_id()));
    let result = fs::File::create(&temporary)
        .and_then(|mut file| file.write_all(bytes).and_then(|_| file.sync_all()))
        .and_then(|_| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result.map_err(text)
}

pub fn read_projects(root: &Path) -> BTreeMap<String, Project> {
    let mut out: BTreeMap<String, Project> = BTreeMap::new();
    for entry in fs::read_dir(projects_folder(root)).into_iter().flatten().flatten() {
        // Cloud programs can leave conflict copies in the folder: the newest edit wins.
        for file in fs::read_dir(entry.path()).into_iter().flatten().flatten() {
            let name = file.file_name().to_string_lossy().to_lowercase();
            if !name.starts_with("project") || !name.ends_with(".json") {
                continue;
            }
            let Ok(bytes) = fs::read(file.path()) else { continue };
            let Ok(mut project) = serde_json::from_slice::<Project>(&bytes) else { continue };
            let Some(folder) = safe_relative(&project.folder) else { continue };
            if !valid_id(&project.id) || entry.file_name().to_string_lossy() != project.id {
                continue;
            }
            project.folder = folder;
            project.version = fingerprint(&bytes);
            if out.get(&project.id).is_none_or(|p| p.edited < project.edited) {
                out.insert(project.id.clone(), project);
            }
        }
    }
    for project in crate::legacy::read_projects(root) {
        out.entry(project.id.clone()).or_insert(project);
    }
    out
}

const STATUSES: [&str; 4] = ["Active", "On hold", "Delivered", "Archived"];

pub fn save_project(root: &Path, mut project: Project, user: &str) -> Outcome<Project> {
    project.folder =
        safe_relative(&project.folder).ok_or("The folder must be inside the shared folder.")?;
    project.name = project.name.trim().to_string();
    if project.name.is_empty() {
        return Err("Write the project name.".into());
    }
    if !STATUSES.contains(&project.status.as_str()) {
        project.status = STATUSES[0].into();
    }
    if project.id.is_empty() {
        project.id = new_id();
    } else {
        let current = read_projects(root).remove(&project.id).ok_or("The project no longer exists.")?;
        if current.version != project.version {
            return Err("Someone else changed this project a moment ago. Try again with the new data.".into());
        }
    }
    project.version = String::new();
    project.edited = Utc::now().timestamp_millis();
    project.edited_by = user.into();
    write_json(&projects_folder(root).join(&project.id).join("project.json"), &project)?;
    read_projects(root).remove(&project.id).ok_or_else(|| "The project could not be read back.".into())
}

fn item_folder<T: Item>(root: &Path, project: &str) -> Outcome<PathBuf> {
    if !valid_id(project) {
        return Err("Invalid project.".into());
    }
    Ok(projects_folder(root).join(project).join(T::FOLDER))
}

pub fn list<T: Item>(root: &Path, project: &str) -> Vec<T> {
    let Ok(folder) = item_folder::<T>(root, project) else { return vec![] };
    let mut out: BTreeMap<String, T> = BTreeMap::new();
    let mut add = |path: PathBuf| {
        let Some(item) = fs::read(path).ok().and_then(|b| serde_json::from_slice::<T>(&b).ok()) else {
            return;
        };
        if valid_id(item.id()) {
            out.insert(item.id().to_string(), item);
        }
    };
    let mut paths: Vec<PathBuf> =
        fs::read_dir(folder).into_iter().flatten().flatten().map(|e| e.path()).collect();
    // The plain name is the shortest, so it wins over any conflict copy left by the cloud.
    paths.sort_by_key(|p| std::cmp::Reverse(p.as_os_str().len()));
    for path in paths {
        if path.is_dir() {
            // Versions and deliveries keep their description next to the file.
            add(path.join("version.json"));
            add(path.join("delivery.json"));
        } else if path.extension().is_some_and(|e| e == "json") {
            add(path);
        }
    }
    out.into_values().collect()
}

pub fn save<T: Item>(root: &Path, project: &str, item: &T) -> Outcome<()> {
    if !valid_id(item.id()) {
        return Err("Invalid item.".into());
    }
    write_json(&item_folder::<T>(root, project)?.join(format!("{}.json", item.id())), item)
}

pub fn remove<T: Item>(root: &Path, project: &str, id: &str) -> Outcome<()> {
    if !valid_id(id) {
        return Err("Invalid item.".into());
    }
    fs::remove_file(item_folder::<T>(root, project)?.join(format!("{id}.json"))).map_err(text)
}

/// Copies while computing the SHA-256 of what was copied.
fn copy_hashed(from: &mut dyn Read, to: &mut dyn Write) -> Outcome<(u64, String)> {
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 1 << 20];
    let mut size = 0;
    loop {
        let read = from.read(&mut buffer).map_err(text)?;
        if read == 0 {
            return Ok((size, hex(&hash.finalize())));
        }
        hash.update(&buffer[..read]);
        to.write_all(&buffer[..read]).map_err(text)?;
        size += read as u64;
    }
}

pub fn hash_file(path: &Path) -> Outcome<String> {
    Ok(copy_hashed(&mut fs::File::open(path).map_err(text)?, &mut std::io::sink())?.1)
}

pub fn save_version(root: &Path, project: &Project, rel: &str, note: &str, user: &str) -> Outcome<Version> {
    let source = project_base(root, project).join(rel);
    let mut input = fs::File::open(&source).map_err(|e| format!("The file could not be read: {e}"))?;
    let modified = millis(&input.metadata().map_err(text)?);
    let id = new_id();
    let folder = item_folder::<Version>(root, &project.id)?.join(&id);
    fs::create_dir_all(&folder).map_err(text)?;
    let file = source.file_name().unwrap_or_default().to_string_lossy().to_string();
    let result = (|| {
        let mut output = fs::File::create(folder.join(&file)).map_err(text)?;
        let (size, sha256) = copy_hashed(&mut input, &mut output)?;
        output.sync_all().map_err(text)?;
        let version = Version {
            id,
            rel: rel.into(),
            file,
            note: note.trim().into(),
            size,
            modified,
            sha256,
            at: Utc::now().timestamp_millis(),
            by: user.into(),
        };
        write_json(&folder.join("version.json"), &version)?;
        Ok(version)
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&folder); // only what this call created
    }
    result
}

pub fn version_path(root: &Path, project: &str, id: &str) -> Outcome<PathBuf> {
    let version = list::<Version>(root, project)
        .into_iter()
        .find(|v| v.id == id)
        .ok_or("That version no longer exists.")?;
    let name = Path::new(&version.file).file_name().ok_or("Invalid version.")?.to_owned();
    Ok(item_folder::<Version>(root, project)?.join(id).join(name))
}

pub fn delivery_path(root: &Path, project: &str, id: &str) -> Outcome<PathBuf> {
    let delivery = list::<Delivery>(root, project)
        .into_iter()
        .find(|d| d.id == id)
        .ok_or("That delivery no longer exists.")?;
    let name = Path::new(&delivery.zip).file_name().ok_or("Invalid delivery.")?.to_owned();
    Ok(item_folder::<Delivery>(root, project)?.join(id).join(name))
}

/// Windows does not accept these characters in a file name.
pub fn file_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '-' } else { c })
        .collect();
    let clean = clean.trim().trim_end_matches('.').to_string();
    if clean.is_empty() { "Scout".into() } else { clean.chars().take(120).collect() }
}

/// Freezes a list of files in a dated ZIP. The project files are only read.
pub fn deliver(
    root: &Path,
    project: &Project,
    set: &str,
    name: &str,
    note: &str,
    files: &[String],
    user: &str,
) -> Outcome<Delivery> {
    if files.is_empty() {
        return Err("There are no files to deliver.".into());
    }
    let name = name.trim();
    if name.is_empty() {
        return Err("Write a name for the delivery.".into());
    }
    if list::<Delivery>(root, &project.id).iter().any(|d| strip_accents(&d.name) == strip_accents(name)) {
        return Err(format!("There is already a delivery called {name}."));
    }
    let base = project_base(root, project);
    let id = new_id();
    let folder = item_folder::<Delivery>(root, &project.id)?.join(&id);
    fs::create_dir_all(&folder).map_err(text)?;
    let zip_name = file_name(&format!("{} - {} - {}.zip", project.name, name, chrono::Local::now().format("%Y-%m-%d")));
    let prefix = common_folder(files);
    let result = (|| {
        let mut zip = zip::ZipWriter::new(fs::File::create(folder.join(&zip_name)).map_err(text)?);
        let mut delivered = Vec::new();
        for rel in files {
            let path = base.join(rel);
            let mut input = fs::File::open(&path).map_err(|e| format!("{rel} could not be read: {e}"))?;
            let modified = millis(&input.metadata().map_err(text)?);
            // These formats are already compressed.
            let stored = matches!(extension(rel).as_str(), "zip" | "7z" | "rar" | "jpg" | "png" | "xlsx" | "docx");
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(if stored { zip::CompressionMethod::Stored } else { zip::CompressionMethod::Deflated })
                .large_file(input.metadata().map_err(text)?.len() > 3 << 30);
            zip.start_file(&rel[prefix..], options).map_err(text)?;
            let (size, sha256) = copy_hashed(&mut input, &mut zip)?;
            delivered.push(Delivered { rel: rel.clone(), size, modified, sha256 });
        }
        let output = zip.finish().map_err(text)?;
        output.sync_all().map_err(text)?;
        let delivery = Delivery {
            id: id.clone(),
            name: name.into(),
            set: set.into(),
            note: note.trim().into(),
            size: output.metadata().map_err(text)?.len(),
            zip: zip_name.clone(),
            files: delivered,
            at: Utc::now().timestamp_millis(),
            by: user.into(),
        };
        write_json(&folder.join("delivery.json"), &delivery)?;
        Ok(delivery)
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&folder); // only what this call created
    }
    result
}

/// Length of the folder path that every file shares, so the ZIP does not repeat it.
fn common_folder(files: &[String]) -> usize {
    let mut common: Vec<&str> = files[0].split('/').collect();
    common.pop();
    for file in files {
        let mut parts: Vec<&str> = file.split('/').collect();
        parts.pop();
        let same = common.iter().zip(&parts).take_while(|(a, b)| a == b).count();
        common.truncate(same);
    }
    common.iter().map(|p| p.len() + 1).sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(root: &Path) -> Project {
        fs::create_dir_all(root.join("A/PDF")).unwrap();
        fs::create_dir_all(root.join("A/DWG")).unwrap();
        fs::write(root.join("A/PDF/E01 - Uno.pdf"), b"one").unwrap();
        fs::write(root.join("A/DWG/E01 - Uno.dwg"), b"two").unwrap();
        save_project(root, Project { name: "North".into(), folder: "A".into(), ..Default::default() }, "ana").unwrap()
    }

    #[test]
    fn detects_two_people_editing_the_same_project() {
        let dir = tempfile::tempdir().unwrap();
        let first = project(dir.path());
        let second = first.clone();
        assert_eq!(first.status, "Active");
        save_project(dir.path(), Project { notes: "one".into(), ..first }, "ana").unwrap();
        let error = save_project(dir.path(), Project { notes: "two".into(), ..second }, "luis").unwrap_err();
        assert!(error.starts_with("Someone else"));
    }

    #[test]
    fn never_leaves_the_shared_folder() {
        let dir = tempfile::tempdir().unwrap();
        for folder in ["../x", "C:/x", "/x", "..\\x", "", "a/../../x"] {
            let project = Project { name: "x".into(), folder: folder.into(), ..Default::default() };
            assert!(save_project(dir.path(), project, "").is_err(), "{folder}");
        }
        assert_eq!(safe_relative("a\\b/../c").unwrap(), "a/c");
        assert!(list::<Todo>(dir.path(), "../../etc").is_empty());
        assert!(version_path(dir.path(), "000000000000", "../x").is_err());
    }

    #[test]
    fn keeps_the_version_when_the_file_changes() {
        let dir = tempfile::tempdir().unwrap();
        let p = project(dir.path());
        let saved = save_version(dir.path(), &p, "PDF/E01 - Uno.pdf", " before the move ", "ana").unwrap();
        fs::write(dir.path().join("A/PDF/E01 - Uno.pdf"), b"changed").unwrap();
        assert_eq!(fs::read(version_path(dir.path(), &p.id, &saved.id).unwrap()).unwrap(), b"one");
        let all = list::<Version>(dir.path(), &p.id);
        assert_eq!((all.len(), all[0].note.as_str()), (1, "before the move"));
        assert!(save_version(dir.path(), &p, "PDF/nope.pdf", "", "ana").is_err());
        assert_eq!(list::<Version>(dir.path(), &p.id).len(), 1);
    }

    #[test]
    fn a_delivery_holds_exactly_what_was_sent() {
        let dir = tempfile::tempdir().unwrap();
        let p = project(dir.path());
        let files = vec!["PDF/E01 - Uno.pdf".to_string(), "DWG/E01 - Uno.dwg".to_string()];
        let sent = deliver(dir.path(), &p, "", "Revision 1", "", &files, "ana").unwrap();
        fs::write(dir.path().join("A/PDF/E01 - Uno.pdf"), b"changed").unwrap();
        let file = fs::File::open(delivery_path(dir.path(), &p.id, &sent.id).unwrap()).unwrap();
        let mut zip = zip::ZipArchive::new(file).unwrap();
        let mut content = String::new();
        zip.by_name("PDF/E01 - Uno.pdf").unwrap().read_to_string(&mut content).unwrap();
        assert_eq!((zip.len(), content.as_str()), (2, "one"));
        assert!(deliver(dir.path(), &p, "", "revision 1", "", &files, "ana").is_err());
        let missing = vec!["PDF/nope.pdf".to_string()];
        assert!(deliver(dir.path(), &p, "", "Revision 2", "", &missing, "ana").is_err());
        assert_eq!(list::<Delivery>(dir.path(), &p.id).len(), 1);
        assert_eq!(common_folder(&["a/b/c.pdf".into(), "a/bb/d.pdf".into()]), 2);
    }

    #[test]
    fn todos_are_saved_changed_and_removed() {
        let dir = tempfile::tempdir().unwrap();
        let p = project(dir.path());
        let mut todo = Todo { id: new_id(), text: "Confirm height".into(), ..Default::default() };
        save(dir.path(), &p.id, &todo).unwrap();
        todo.done = true;
        save(dir.path(), &p.id, &todo).unwrap();
        let all = list::<Todo>(dir.path(), &p.id);
        assert!(all.len() == 1 && all[0].done);
        remove::<Todo>(dir.path(), &p.id, &todo.id).unwrap();
        assert!(list::<Todo>(dir.path(), &p.id).is_empty());
    }

    #[test]
    fn a_set_keeps_what_a_newer_version_stored() {
        let stored = r#"{"id":"1","name":"Power","folders":["PDF"],"revit":{"sheetSet":"Power"}}"#;
        let mut set: FileSet = serde_json::from_str(stored).unwrap();
        set.name = "Power plans".into();
        let again = serde_json::to_value(&set).unwrap();
        assert_eq!(again["revit"]["sheetSet"], "Power");
        assert_eq!(again["name"], "Power plans");
    }

    #[test]
    fn reads_what_the_revit_extension_exported() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("_SCOUT/projects/0123456789ab/exports");
        fs::create_dir_all(&folder).unwrap();
        let stored = r#"{"id":"ba9876543210","setName":"Power","complete":false,"model":{"name":"x"},"at":5,"by":"ana",
            "files":[{"rel":"PDF/E01.pdf","number":"E01","format":"pdf","error":null},{"number":"E02","error":"No printer"}]}"#;
        fs::write(folder.join("ba9876543210.json"), stored).unwrap();
        let exports = list::<Export>(root.path(), "0123456789ab");
        assert_eq!(exports.len(), 1);
        assert_eq!(exports[0].files.iter().filter(|f| f.error.is_some()).count(), 1);
    }

    #[test]
    fn finds_a_folder_inside_another_whatever_its_capitals() {
        let base = Path::new("/Team/Projects");
        assert_eq!(relative_to(base, Path::new("/team/PROJECTS/A/B")).as_deref(), Some("A/B"));
        assert_eq!(relative_to(base, base).as_deref(), Some("."));
        assert_eq!(relative_to(base, Path::new("/team/projects 2/A")), None);
        assert_eq!(relative_to(base, Path::new("/other")), None);
    }

    #[test]
    fn the_card_is_shared_and_hiding_a_field_keeps_its_value() {
        let dir = tempfile::tempdir().unwrap();
        let field = CardField { id: "permit".into(), label: " Permit ".into(), kind: "line".into(), shown: true };
        save_card(dir.path(), vec![field]).unwrap();
        assert_eq!(read_card(dir.path())[0].label, "Permit");
        assert!(save_card(dir.path(), vec![CardField::default()]).is_err());
        let mut p = project(dir.path());
        p.extra.insert("permit".into(), "42".into());
        p.fields = Some(vec![]);
        let saved = save_project(dir.path(), p, "ana").unwrap();
        assert_eq!(saved.extra["permit"], "42");
        assert_eq!(saved.fields, Some(vec![]));
    }
}
