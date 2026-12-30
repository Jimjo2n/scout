//! Everything the window can ask for.

use crate::local::{self, Change, Settings, Visit};
use crate::platform::{self, CloudFolder};
use crate::scan::{self, FileInfo, Scan};
use crate::store::{self, text, CardField, Delivery, Export, FileSet, Item, Outcome, Project, Todo, Version};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub struct App {
    settings: Mutex<Settings>,
    user: String,
    scans: Mutex<HashMap<String, Scan>>,
    clouds: Arc<Mutex<Option<Vec<CloudFolder>>>>,
    cloud: Arc<Mutex<CloudState>>,
    /// Hashes of files that have the same size as a saved version but another date.
    same: Mutex<HashMap<(PathBuf, i64), String>>,
    pub updated_to: Mutex<String>,
}

impl App {
    pub fn new() -> Self {
        let name = whoami::realname();
        Self {
            settings: Mutex::new(local::read_settings()),
            user: if name.trim().is_empty() || name == "Unknown" { whoami::username() } else { name },
            ..Default::default()
        }
    }

    fn root(&self) -> Outcome<PathBuf> {
        let root = PathBuf::from(&self.settings.lock().unwrap().root);
        if root.as_os_str().is_empty() {
            return Err("Choose the shared folder first.".into());
        }
        if !root.is_dir() {
            return Err("The shared folder is not on this computer. Check that the program that syncs it is open.".into());
        }
        Ok(root)
    }

    fn project(&self, id: &str) -> Outcome<(PathBuf, Project)> {
        let root = self.root()?;
        let project = store::read_projects(&root).remove(id).ok_or("The project no longer exists.")?;
        Ok((root, project))
    }

    fn file(&self, id: &str, rel: &str) -> Outcome<PathBuf> {
        let (root, project) = self.project(id)?;
        let rel = store::safe_relative(rel).ok_or("Invalid path.")?;
        let path = store::project_base(&root, &project).join(rel);
        if path.exists() { Ok(path) } else { Err("The file is no longer in the folder.".into()) }
    }

    /// The cloud that keeps the shared folder. It is looked up apart and once a minute,
    /// because a drive that does not answer must not hold the window.
    fn cloud(&self) -> Option<Cloud> {
        let root = self.settings.lock().unwrap().root.clone();
        let mut known = self.cloud.lock().unwrap();
        let last = known.known.clone().filter(|(of, _)| *of == root).and_then(|(_, cloud)| cloud);
        let fresh = known.asked.as_ref().is_some_and(|(at, of)| *of == root && at.elapsed() < Duration::from_secs(60));
        if root.is_empty() || fresh {
            return last;
        }
        known.asked = Some((Instant::now(), root.clone()));
        let (cloud, clouds) = (self.cloud.clone(), self.clouds.clone());
        std::thread::spawn(move || {
            let mut all = clouds.lock().unwrap();
            let name = platform::cloud_of(Path::new(&root), all.get_or_insert_with(platform::cloud_folders));
            drop(all);
            let found = name.map(|name| Cloud { running: platform::cloud_running(&name), name });
            cloud.lock().unwrap().known = Some((root, found));
        });
        last
    }
}

#[derive(Default)]
struct CloudState {
    asked: Option<(Instant, String)>,
    known: Option<(String, Option<Cloud>)>,
}

#[derive(Clone, Serialize)]
pub struct Cloud {
    name: String,
    /// `None` when it cannot be known.
    running: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    version: &'static str,
    updated_to: String,
    user: String,
    settings: Settings,
    /// Why the shared folder cannot be used, if it cannot.
    problem: String,
    /// `None` when the shared folder is local or on a server.
    cloud: Option<Cloud>,
    projects: Vec<Project>,
    /// The fields the team chose for the project cards.
    card: Vec<CardField>,
}

#[tauri::command(async)]
pub fn status(app: State<App>) -> Status {
    let root = app.root();
    let mut projects: Vec<Project> =
        root.as_ref().map(|r| store::read_projects(r).into_values().collect()).unwrap_or_default();
    projects.sort_by_key(|p| scan::strip_accents(&p.name));
    // Outside the literal: a lock taken in one of its fields is held until the whole of it is built.
    let cloud = app.cloud();
    let card = app.root().map(|r| store::read_card(&r)).unwrap_or_default();
    Status {
        version: crate::update::VERSION,
        updated_to: app.updated_to.lock().unwrap().clone(),
        user: app.user.clone(),
        settings: app.settings.lock().unwrap().clone(),
        problem: root.err().unwrap_or_default(),
        cloud,
        projects,
        card,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RootOption {
    path: String,
    cloud: String,
    has_list: bool,
}

/// Folders worth choosing: first the ones that already hold the team's list.
#[tauri::command(async)]
pub fn suggest_roots(app: State<App>) -> Vec<RootOption> {
    let clouds = platform::cloud_folders();
    *app.clouds.lock().unwrap() = Some(clouds.clone());
    let mut out = Vec::new();
    for CloudFolder { cloud, path: folder } in clouds {
        let mut with_list = Vec::new();
        if store::has_list(&folder) {
            with_list.push(folder.clone());
        } else {
            let inside = std::fs::read_dir(&folder).into_iter().flatten().flatten().map(|e| e.path());
            with_list.extend(inside.filter(|p| store::has_list(p)));
        }
        if with_list.is_empty() {
            out.push(RootOption { path: folder.to_string_lossy().into(), cloud: cloud.clone(), has_list: false });
        }
        out.extend(with_list.iter().map(|p| RootOption { path: p.to_string_lossy().into(), cloud: cloud.clone(), has_list: true }));
    }
    // A shared folder can be reached from two places, such as a drive and one of its folders.
    let mut seen = std::collections::HashSet::new();
    out.retain(|o| seen.insert(o.path.to_lowercase()));
    out.sort_by_key(|o| !o.has_list);
    out
}

#[tauri::command(async)]
pub fn set_root(app: State<App>, path: String) -> Outcome<()> {
    let root = PathBuf::from(&path);
    if !root.is_absolute() || !root.is_dir() {
        return Err("That folder does not exist on this computer.".into());
    }
    if root.file_name().is_some_and(|n| n == store::DATA_FOLDER) {
        return Err("Choose the folder that contains _SCOUT, not _SCOUT itself.".into());
    }
    let mut settings = app.settings.lock().unwrap();
    settings.root = path;
    app.scans.lock().unwrap().clear();
    local::write_settings(&settings)
}

#[tauri::command(async)]
pub fn set_animations(app: State<App>, on: bool) -> Outcome<()> {
    let mut settings = app.settings.lock().unwrap();
    settings.animations = on;
    local::write_settings(&settings)
}

/// Asks for a folder. `None` when the person closes the dialog.
#[tauri::command(async)]
pub fn pick_folder(handle: AppHandle, title: String, start: Option<String>) -> Option<String> {
    let mut dialog = handle.dialog().file().set_title(title);
    if let Some(start) = start.filter(|s| Path::new(s).is_dir()) {
        dialog = dialog.set_directory(start);
    }
    dialog.blocking_pick_folder()?.into_path().ok().map(|p| p.to_string_lossy().into())
}

/// The path relative to the shared folder, or `None` when it is outside.
#[tauri::command(async)]
pub fn relative_folder(app: State<App>, path: String) -> Outcome<Option<String>> {
    Ok(store::relative_to(&app.root()?, Path::new(&path)))
}

/// The path relative to a project, or `None` when it is outside.
#[tauri::command(async)]
pub fn folder_in_project(app: State<App>, project: String, path: String) -> Outcome<Option<String>> {
    let (root, project) = app.project(&project)?;
    Ok(store::relative_to(&store::project_base(&root, &project), Path::new(&path)))
}

#[tauri::command(async)]
pub fn save_card(app: State<App>, card: Vec<CardField>) -> Outcome<()> {
    store::save_card(&app.root()?, card)
}

/// `path` is the folder the person just chose, if they did. One outside the shared folder is
/// accepted: this computer remembers it and everyone else chooses theirs.
#[tauri::command(async)]
pub fn save_project(app: State<App>, mut project: Project, path: Option<String>) -> Outcome<Project> {
    let root = app.root()?;
    let path = path.filter(|p| !p.is_empty()).map(PathBuf::from);
    if let Some(path) = &path {
        if !path.is_absolute() || !path.is_dir() {
            return Err("That folder does not exist on this computer.".into());
        }
        project.folder = store::relative_to(&root, path).unwrap_or_else(|| store::ELSEWHERE.into());
    }
    if project.folder.is_empty() {
        return Err("Choose the project folder.".into());
    }
    let project = store::save_project(&root, project, &app.user)?;
    if let Some(path) = &path {
        local::write_place(&project.id, Some(path.as_path()).filter(|_| project.folder == store::ELSEWHERE))?;
    }
    Ok(project)
}

#[tauri::command]
pub fn parse_expected(list: String) -> Vec<String> {
    scan::parse_expected(&list)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectView {
    project: Project,
    /// The folder of the project on this computer.
    path: String,
    scan: Scan,
    todos: Vec<Todo>,
    sets: Vec<FileSet>,
    versions: Vec<Version>,
    deliveries: Vec<Delivery>,
    exports: Vec<Export>,
    /// Files that differ from their last saved version.
    differs: Vec<String>,
    changes: Vec<Change>,
    seen_at: i64,
}

#[tauri::command(async)]
pub fn view_project(app: State<App>, id: String) -> Outcome<ProjectView> {
    let (root, project) = app.project(&id)?;
    let base = store::project_base(&root, &project);
    let mut scan = scan::scan(&base, &project.groups);
    if project.folder == store::ELSEWHERE && !scan.error.is_empty() {
        scan.error = "This project is outside the shared folder. Choose where it is on this computer.".into();
    }
    let path = base.to_string_lossy().into_owned();
    let by_date = |a: i64, b: i64| b.cmp(&a);
    let mut todos = store::list::<Todo>(&root, &id);
    todos.sort_by_key(|t| (t.done, t.at));
    let mut sets = store::list::<FileSet>(&root, &id);
    sets.sort_by_key(|s| s.at);
    let mut versions = store::list::<Version>(&root, &id);
    versions.sort_by(|a, b| by_date(a.at, b.at));
    let mut deliveries = store::list::<Delivery>(&root, &id);
    deliveries.sort_by(|a, b| by_date(a.at, b.at));
    let exports = store::list::<Export>(&root, &id);

    let mut last: BTreeMap<&str, &Version> = BTreeMap::new();
    for version in &versions {
        last.entry(&version.rel).or_insert(version);
    }
    let differs = scan
        .files
        .iter()
        .filter(|f| last.get(f.rel.as_str()).is_some_and(|v| differs(&app, &base, f, v)))
        .map(|f| f.rel.clone())
        .collect();

    let visit = match local::read_visit(&id) {
        Some(visit) => visit,
        // The first visit has nothing to compare with.
        None if scan.error.is_empty() => {
            let visit = Visit::of(&scan.files, scan.at);
            local::write_visit(&id, &visit)?;
            visit
        }
        None => Visit::default(),
    };
    let changes = if visit.at == 0 { vec![] } else { visit.changes(&scan) };
    app.scans.lock().unwrap().insert(id, scan.clone());
    Ok(ProjectView { project, path, scan, todos, sets, versions, deliveries, exports, differs, changes, seen_at: visit.at })
}

fn differs(app: &App, base: &Path, file: &FileInfo, version: &Version) -> bool {
    if file.size != version.size {
        return true;
    }
    // Cloud programs can touch the date without changing the content.
    if file.modified == version.modified || file.cloud_only {
        return file.modified != version.modified;
    }
    let key = (base.join(&file.rel), file.modified);
    let known = app.same.lock().unwrap().get(&key).cloned();
    let hash = known.or_else(|| {
        let hash = store::hash_file(&key.0).ok()?;
        app.same.lock().unwrap().insert(key, hash.clone());
        Some(hash)
    });
    hash.is_none_or(|h| h != version.sha256)
}

#[tauri::command(async)]
pub fn mark_seen(app: State<App>, id: String) -> Outcome<()> {
    let (root, project) = app.project(&id)?;
    let scan = scan::scan(&store::project_base(&root, &project), &project.groups);
    if !scan.error.is_empty() {
        return Err(scan.error);
    }
    local::write_visit(&id, &Visit::of(&scan.files, chrono::Utc::now().timestamp_millis()))
}

#[tauri::command(async)]
pub fn save_todo(app: State<App>, project: String, mut todo: Todo) -> Outcome<Todo> {
    let (root, project) = app.project(&project)?;
    todo.text = todo.text.trim().into();
    if todo.text.is_empty() {
        return Err("Write what is needed.".into());
    }
    let now = chrono::Utc::now().timestamp_millis();
    if todo.id.is_empty() {
        todo.id = store::new_id();
        todo.at = now;
        todo.by = app.user.clone();
    }
    if todo.done && todo.done_at == 0 {
        todo.done_at = now;
        todo.done_by = app.user.clone();
    } else if !todo.done {
        todo.done_at = 0;
        todo.done_by = String::new();
    }
    store::save(&root, &project.id, &todo)?;
    Ok(todo)
}

#[tauri::command(async)]
pub fn save_set(app: State<App>, project: String, mut set: FileSet) -> Outcome<FileSet> {
    let (root, project) = app.project(&project)?;
    set.name = set.name.trim().into();
    if set.name.is_empty() {
        return Err("Write a name for the set.".into());
    }
    let clean = |list: Vec<String>| list.iter().map(|r| store::safe_relative(r)).collect::<Option<Vec<_>>>();
    set.files = clean(set.files).ok_or("Invalid path.")?;
    set.folders = clean(set.folders).ok_or("Invalid path.")?;
    if set.id.is_empty() {
        set.id = store::new_id();
        set.at = chrono::Utc::now().timestamp_millis();
        set.by = app.user.clone();
    }
    store::save(&root, &project.id, &set)?;
    Ok(set)
}

#[tauri::command(async)]
pub fn remove_set(app: State<App>, project: String, id: String) -> Outcome<()> {
    store::remove::<FileSet>(&app.root()?, &project, &id)
}

#[tauri::command(async)]
pub fn save_version(app: State<App>, project: String, rel: String, note: String) -> Outcome<Version> {
    app.file(&project, &rel)?;
    let (root, project) = app.project(&project)?;
    let rel = store::safe_relative(&rel).ok_or("Invalid path.")?;
    store::save_version(&root, &project, &rel, &note, &app.user)
}

#[tauri::command(async)]
pub fn deliver(app: State<App>, project: String, set: String, name: String, note: String, files: Vec<String>) -> Outcome<Delivery> {
    let (root, project) = app.project(&project)?;
    let files = files.iter().map(|f| store::safe_relative(f)).collect::<Option<Vec<_>>>().ok_or("Invalid path.")?;
    store::deliver(&root, &project, &set, &name, &note, &files, &app.user)
}

fn stored_path(app: &App, kind: &str, project: &str, id: &str) -> Outcome<PathBuf> {
    let root = app.root()?;
    if kind == Version::FOLDER {
        store::version_path(&root, project, id)
    } else {
        store::delivery_path(&root, project, id)
    }
}

/// Opens or shows a saved version or a delivery.
#[tauri::command(async)]
pub fn open_stored(app: State<App>, kind: String, project: String, id: String, reveal: bool) -> Outcome<()> {
    let path = stored_path(&app, &kind, &project, &id)?;
    if reveal { platform::reveal(&path) } else { platform::open(&path) }
}

/// Copies a saved version or a delivery wherever the person chooses.
#[tauri::command(async)]
pub fn copy_stored(handle: AppHandle, app: State<App>, kind: String, project: String, id: String) -> Outcome<Option<String>> {
    let source = stored_path(&app, &kind, &project, &id)?;
    let name = source.file_name().unwrap_or_default().to_string_lossy().to_string();
    let Some(target) = ask_where(&handle, &name, None) else { return Ok(None) };
    if target == source {
        return Err("That is where the original is. Choose another folder.".into());
    }
    std::fs::copy(&source, &target).map_err(text)?;
    Ok(Some(target.to_string_lossy().into()))
}

fn ask_where(handle: &AppHandle, name: &str, folder: Option<&Path>) -> Option<PathBuf> {
    let mut dialog = handle.dialog().file().set_title("Save a copy").set_file_name(name);
    let ext = scan::extension(name);
    if !ext.is_empty() {
        dialog = dialog.add_filter(ext.to_uppercase(), &[&ext]);
    }
    if let Some(folder) = folder {
        dialog = dialog.set_directory(folder);
    }
    dialog.blocking_save_file()?.into_path().ok()
}

#[tauri::command(async)]
pub fn open_file(app: State<App>, project: String, rel: String, reveal: bool) -> Outcome<()> {
    let path = app.file(&project, &rel)?;
    if reveal { platform::reveal(&path) } else { platform::open(&path) }
}

const MAX_PDF: u64 = 600 << 20;

fn read_limited(path: &Path) -> Outcome<Response> {
    if std::fs::metadata(path).map_err(text)?.len() > MAX_PDF {
        return Err("This PDF is too large to show here. Open it in your PDF program.".into());
    }
    std::fs::read(path).map(Response::new).map_err(|e| format!("The file could not be read: {e}"))
}

#[tauri::command(async)]
pub fn read_file(app: State<App>, project: String, rel: String) -> Outcome<Response> {
    read_limited(&app.file(&project, &rel)?)
}

#[tauri::command(async)]
pub fn read_version(app: State<App>, project: String, id: String) -> Outcome<Response> {
    read_limited(&stored_path(&app, Version::FOLDER, &project, &id)?)
}

/// Asks for a PDF from anywhere, to merge it into another.
#[tauri::command(async)]
pub fn pick_pdf(handle: AppHandle) -> Outcome<Response> {
    match handle.dialog().file().set_title("Choose a PDF").add_filter("PDF", &["pdf"]).blocking_pick_file() {
        Some(path) => read_limited(&path.into_path().map_err(text)?),
        None => Ok(Response::new(Vec::new())),
    }
}

/// Large files travel as raw bytes; what to do with them comes in a header, as encoded JSON.
fn details<T: for<'a> Deserialize<'a>>(request: &Request) -> Outcome<T> {
    let value = request.headers().get("details").and_then(|v| v.to_str().ok()).ok_or("Missing details.")?;
    let mut bytes = Vec::with_capacity(value.len());
    let mut rest = value.bytes();
    while let Some(byte) = rest.next() {
        if byte == b'%' {
            let pair = [rest.next().unwrap_or(0), rest.next().unwrap_or(0)];
            let digits = std::str::from_utf8(&pair).map_err(text)?;
            bytes.push(u8::from_str_radix(digits, 16).map_err(text)?);
        } else {
            bytes.push(byte);
        }
    }
    serde_json::from_slice(&bytes).map_err(text)
}

fn body<'a>(request: &'a Request) -> Outcome<&'a [u8]> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        InvokeBody::Json(_) => Err("Missing file.".into()),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavePdf {
    project: String,
    rel: String,
    /// Ask for another place instead of replacing the file.
    copy: bool,
    /// Suggested name for the copy.
    name: String,
    /// Size and date the file had when it was opened.
    size: u64,
    modified: i64,
}

#[derive(Serialize)]
pub struct Saved {
    path: String,
    size: u64,
    modified: i64,
}

/// Writes a PDF only when someone presses Save or Save as. `None` when they cancel.
#[tauri::command(async)]
pub fn save_pdf(handle: AppHandle, request: Request) -> Outcome<Option<Saved>> {
    let ask: SavePdf = details(&request)?;
    let bytes = body(&request)?;
    let window = &bytes[..bytes.len().min(1024)];
    if !window.windows(5).any(|w| w == b"%PDF-") {
        return Err("The new PDF is not valid, so nothing was saved.".into());
    }
    let original = PathBuf::from(&ask.rel);
    if !original.is_absolute() || !ask.rel.to_lowercase().ends_with(".pdf") {
        return Err("Choose a PDF.".into());
    }
    let target = if ask.copy {
        match ask_where(&handle, &store::file_name(&ask.name), original.parent()) {
            Some(target) => target,
            None => return Ok(None),
        }
    } else {
        original.clone()
    };
    if !target.to_string_lossy().to_lowercase().ends_with(".pdf") { return Err("Use a .pdf filename.".into()); }
    if target == original || (target.exists() && target.canonicalize().ok() == original.canonicalize().ok()) {
        let now = std::fs::metadata(&original).map_err(text)?;
        if now.len() != ask.size || scan::millis(&now) != ask.modified {
            return Err("The PDF changed in the folder while it was open here. Use Save as to keep your changes in another file.".into());
        }
        local::back_up(&original)?;
    } else if target.exists() {
        local::back_up(&target)?;
    }
    store::replace_file(&target, bytes)
        .map_err(|e| format!("The PDF could not be saved. If it is open in another program, close it. ({e})"))?;
    let meta = std::fs::metadata(&target).map_err(text)?;
    Ok(Some(Saved { path: target.to_string_lossy().into(), size: meta.len(), modified: scan::millis(&meta) }))
}

#[derive(Deserialize)]
struct PreviewOf {
    project: String,
    rel: String,
    size: u64,
    modified: i64,
}

/// Empty when there is no preview yet.
#[tauri::command(async)]
pub fn read_preview(app: State<App>, project: String, rel: String, size: u64, modified: i64) -> Outcome<Response> {
    let path = local::preview_path(&app.file(&project, &rel)?, size, modified);
    Ok(Response::new(std::fs::read(path).unwrap_or_default()))
}

#[tauri::command(async)]
pub fn write_preview(app: State<App>, request: Request) -> Outcome<()> {
    let of: PreviewOf = details(&request)?;
    let bytes = body(&request)?;
    if bytes.len() > 4 << 20 {
        return Err("The preview is too large.".into());
    }
    store::replace_file(&local::preview_path(&app.file(&of.project, &of.rel)?, of.size, of.modified), bytes)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    project: String,
    project_name: String,
    file: FileInfo,
}

/// Looks through every project that has been read since Scout opened.
#[tauri::command(async)]
pub fn search(app: State<App>, query: String) -> Outcome<Vec<Found>> {
    let words: Vec<String> = scan::strip_accents(&query).split_whitespace().map(String::from).collect();
    if words.is_empty() {
        return Ok(vec![]);
    }
    let projects = store::read_projects(&app.root()?);
    let scans = app.scans.lock().unwrap();
    let mut out: Vec<Found> = Vec::new();
    for (id, scan) in scans.iter() {
        let Some(project) = projects.get(id) else { continue };
        for file in &scan.files {
            let all = scan::strip_accents(&format!("{} {} {}", project.name, project.number, file.name));
            if words.iter().all(|w| all.contains(w)) {
                out.push(Found { project: id.clone(), project_name: project.name.clone(), file: file.clone() });
            }
        }
    }
    out.sort_by_key(|f| std::cmp::Reverse(f.file.modified));
    out.truncate(200);
    Ok(out)
}

