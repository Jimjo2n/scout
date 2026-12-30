//! Reads a project folder: files, drawing groups, sheets and what is wrong with them.

use crate::pdf_date;
use crate::store::{Expectation, DATA_FOLDER};
use regex::Regex;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::UNIX_EPOCH;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub name: String,
    /// Relative to the project folder, always with "/".
    pub rel: String,
    pub size: u64,
    pub modified: i64,
    pub exported: i64,
    /// True when `exported` comes from inside the PDF and not from the file date.
    pub dated: bool,
    /// The file is in the cloud but not on this computer. Reading it would download it.
    pub cloud_only: bool,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Missing,
    Behind,
    Misplaced,
    Name,
    Repeated,
}

#[derive(Clone, Debug, Serialize)]
pub struct Warning {
    pub kind: Kind,
    pub text: String,
}

fn warning(kind: Kind, text: impl Into<String>) -> Warning {
    Warning { kind, text: text.into() }
}

#[derive(Clone, Debug, Serialize)]
pub struct Sheet {
    pub code: String,
    pub name: String,
    pub pdf: Option<FileInfo>,
    pub dwg: Option<FileInfo>,
    pub warnings: Vec<Warning>,
}

/// A folder with drawings: either a PDF and DWG pair of folders, or loose sheets.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Group {
    pub key: String,
    pub name: String,
    pub location: String,
    pub sheets: Vec<Sheet>,
    pub warnings: Vec<Warning>,
    pub expected: Vec<String>,
    pub model_changed: Option<i64>,
    pub model_changed_by: String,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scan {
    pub error: String,
    pub at: i64,
    pub groups: Vec<Group>,
    pub files: Vec<FileInfo>,
    /// Some folders could not be read, so "up to date" cannot be trusted.
    pub unreadable: usize,
    pub truncated: bool,
}

const MAX_FILES: usize = 60_000;
const DAY: i64 = 86_400_000;

static CODE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^((?:[A-Z]{1,4}-)?[A-Z]{1,4}-?\d{1,3}(?:\.\d{1,3})?[A-Z]?)(?:\s*[-–_]\s*|\s+)(\S.*)$").unwrap()
});
static ONLY_CODE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^(?:[A-Z]{1,4}-)?[A-Z]{1,4}-?\d{2,3}[A-Z]?$").unwrap());
static NUMBERED_FOLDER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(\d{2,4})\s*[.\-_]\s*(.+)$").unwrap());
static NUMBER_PREFIX: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^\d{1,3}\s*[.\-_]\s*").unwrap());
static RANGE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^((?:[A-Z]{1,4}-)?[A-Z]{1,4}-?)(\d{1,3})\s*(?:-|–|\bTO\b|\bA\b)\s*((?:[A-Z]{1,4}-)?[A-Z]{1,4}-?)?(\d{1,3})$").unwrap()
});

/// "E03 - POWER PLAN" gives ("E03", "POWER PLAN"). The code is empty when there is none.
pub fn split_code(stem: &str) -> (String, String) {
    let stem = stem.trim();
    if let Some(found) = CODE.captures(stem) {
        return (found[1].to_uppercase(), found[2].to_string());
    }
    if ONLY_CODE.is_match(stem) {
        return (stem.to_uppercase(), String::new());
    }
    (String::new(), stem.to_string())
}

/// Understands lists such as "E00-E07, T-E02, T-E03".
pub fn parse_expected(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut add = |code: String| {
        if !code.is_empty() && out.len() < 500 && !out.contains(&code) {
            out.push(code);
        }
    };
    for part in text.to_uppercase().split([',', ';', '\n']) {
        let part = part.trim();
        if let Some(found) = RANGE.captures(part) {
            let prefix = &found[1];
            let same = found.get(3).map_or(true, |m| m.as_str() == prefix);
            let (from, to) = (found[2].parse::<u32>().unwrap(), found[4].parse::<u32>().unwrap());
            if same && from <= to {
                let width = found[2].len();
                for n in from..=to {
                    add(format!("{prefix}{n:0width$}"));
                }
                continue;
            }
        }
        add(part.to_string());
    }
    out
}

pub fn extension(name: &str) -> String {
    match name.rfind('.') {
        Some(at) if at > 0 => name[at + 1..].to_lowercase(),
        _ => String::new(),
    }
}

fn stem(name: &str) -> &str {
    match name.rfind('.') {
        Some(at) if at > 0 => &name[..at],
        _ => name,
    }
}

fn parent(rel: &str) -> &str {
    rel.rfind('/').map_or(".", |at| &rel[..at])
}

fn last(rel: &str) -> &str {
    rel.rfind('/').map_or(rel, |at| &rel[at + 1..])
}

fn ignored(name: &str) -> bool {
    let name = name.to_lowercase();
    name.starts_with("~$")
        || name.starts_with('.')
        || name == "desktop.ini"
        || name == "thumbs.db"
        || matches!(
            extension(&name).as_str(),
            "tmp" | "dwl" | "dwl2" | "bak" | "sv$" | "log" | "pcp" | "scout-tmp"
        )
}

fn folder_type(name: &str) -> Option<&'static str> {
    match NUMBER_PREFIX.replace(name.trim(), "").trim().to_uppercase().as_str() {
        "PDF" | "PDFS" => Some("pdf"),
        "DWG" | "DWGS" => Some("dwg"),
        _ => None,
    }
}

fn inside_typed_folder(rel: &str) -> bool {
    rel.split('/').any(|part| folder_type(part).is_some())
}

/// Spanish folder names are often typed without accents; they are shown with them. The
/// ending is checked so that English names, such as "ELECTRICAL", stay as they are.
fn restore_accents(name: &str) -> String {
    static WORDS: LazyLock<Vec<(Regex, &str)>> = LazyLock::new(|| {
        let whole = ["COORDINACIÓN", "ILUMINACIÓN", "DETECCIÓN", "SUPRESIÓN", "CLIMATIZACIÓN", "PLOMERÍA"];
        let stems = ["ELÉCTRIC", "MECÁNIC", "HIDRÁULIC", "TELEMÁTIC", "ARQUITECTÓNIC"];
        let rule = |word: &'static str, end: &str| {
            (Regex::new(&format!(r"(?i)\b{}{end}\b", strip_accents(word))).unwrap(), word)
        };
        whole.iter().map(|w| rule(w, "")).chain(stems.iter().map(|w| rule(w, "[oa]s?"))).collect()
    });
    let mut out = name.to_string();
    for (rule, word) in WORDS.iter() {
        out = rule
            .replace_all(&out, |found: &regex::Captures| {
                // Letter by letter, to keep the case that was typed.
                let mut accented = word.chars();
                found[0]
                    .chars()
                    .map(|c| match accented.next() {
                        Some(a) if c.is_lowercase() => a.to_lowercase().next().unwrap_or(a),
                        Some(a) => a,
                        None => c,
                    })
                    .collect::<String>()
            })
            .into_owned();
    }
    out
}

/// Lowercase and without accents, to compare what people type.
pub fn strip_accents(text: &str) -> String {
    text.to_lowercase()
        .chars()
        .map(|c| match c {
            'á' => 'a',
            'é' => 'e',
            'í' => 'i',
            'ó' => 'o',
            'ú' | 'ü' => 'u',
            'ñ' => 'n',
            other => other,
        })
        .collect()
}

type DateKey = (PathBuf, u64, i64);
static DATES: LazyLock<Mutex<HashMap<DateKey, Option<i64>>>> = LazyLock::new(Default::default);

fn export_date(path: PathBuf, size: u64, modified: i64) -> Option<i64> {
    let key = (path, size, modified);
    if let Some(known) = DATES.lock().unwrap().get(&key) {
        return *known;
    }
    let date = pdf_date::read(&key.0);
    DATES.lock().unwrap().insert(key, date);
    date
}

pub fn millis(meta: &std::fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as i64)
}

pub fn scan(base: &Path, expectations: &BTreeMap<String, Expectation>) -> Scan {
    let mut out = Scan { at: chrono::Utc::now().timestamp_millis(), ..Default::default() };
    if !base.is_dir() {
        out.error = "This folder is not on this computer. Check that it is being synced.".into();
        return out;
    }
    let mut by_folder: BTreeMap<String, Vec<FileInfo>> = BTreeMap::new();
    let mut folders: BTreeSet<String> = BTreeSet::new();
    let walk = walkdir::WalkDir::new(base).into_iter().filter_entry(|e| {
        let name = e.file_name().to_string_lossy();
        e.depth() == 0 || !(e.file_type().is_dir() && (name.starts_with('.') || name == DATA_FOLDER))
    });
    for entry in walk {
        let Ok(entry) = entry else {
            out.unreadable += 1;
            continue;
        };
        let Ok(rel) = entry.path().strip_prefix(base) else { continue };
        let rel = rel.to_string_lossy().replace('\\', "/");
        if entry.file_type().is_dir() {
            if !rel.is_empty() {
                folders.insert(rel);
            }
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if ignored(&name) {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        if out.files.len() >= MAX_FILES {
            out.truncated = true;
            break;
        }
        let modified = millis(&meta);
        let mut file = FileInfo {
            name,
            size: meta.len(),
            modified,
            exported: modified,
            dated: false,
            cloud_only: crate::platform::cloud_only(&meta),
            rel,
        };
        // Only sheets need the date stored inside the PDF.
        if extension(&file.name) == "pdf" && !file.cloud_only && !split_code(stem(&file.name)).0.is_empty() {
            if let Some(date) = export_date(entry.path().to_path_buf(), file.size, modified) {
                file.exported = date;
                file.dated = true;
            }
        }
        by_folder.entry(parent(&file.rel).to_string()).or_default().push(file.clone());
        out.files.push(file);
    }

    // Folder of PDF and folder of DWG for each group.
    let mut pairs: BTreeMap<String, (Option<String>, Option<String>)> = BTreeMap::new();
    for folder in &folders {
        if let Some(kind) = folder_type(last(folder)) {
            let pair = pairs.entry(parent(folder).to_string()).or_default();
            if kind == "pdf" {
                pair.0 = Some(folder.clone());
            } else {
                pair.1 = Some(folder.clone());
            }
        }
    }
    for (folder, files) in &by_folder {
        if pairs.contains_key(folder) || inside_typed_folder(folder) {
            continue;
        }
        let has_sheets = files.iter().any(|f| {
            matches!(extension(&f.name).as_str(), "pdf" | "dwg") && !split_code(stem(&f.name)).0.is_empty()
        });
        if has_sheets {
            pairs.insert(folder.clone(), (Some(folder.clone()), Some(folder.clone())));
        }
    }
    let empty = Vec::new();
    for (key, (pdf, dwg)) in &pairs {
        let expectation = expectations.get(key).cloned().unwrap_or_default();
        let name = if expectation.name.is_empty() {
            let raw = if key == "." {
                base.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
            } else {
                last(key).to_string()
            };
            restore_accents(NUMBER_PREFIX.replace(&raw, "").trim())
        } else {
            expectation.name.clone()
        };
        let mut group = Group {
            key: key.clone(),
            name,
            location: if key == "." || parent(key) == "." { String::new() } else { parent(key).replace('/', " / ") },
            sheets: vec![],
            warnings: vec![],
            expected: expectation.expected.clone(),
            model_changed: expectation.model_changed,
            model_changed_by: expectation.model_changed_by.clone(),
        };
        let mut files: Vec<FileInfo> = Vec::new();
        if pdf == dwg {
            files.extend(by_folder.get(pdf.as_ref().unwrap()).unwrap_or(&empty).iter().cloned());
        } else {
            for (folder, kind, other) in [(pdf, "pdf", "DWG"), (dwg, "dwg", "PDF")] {
                let Some(folder) = folder else { continue };
                for file in by_folder.get(folder).unwrap_or(&empty) {
                    let ext = extension(&file.name);
                    if matches!(ext.as_str(), "pdf" | "dwg") && ext != kind {
                        // It does not count as a current export.
                        group.warnings.push(warning(
                            Kind::Misplaced,
                            format!("{} is in the {} folder. It belongs in {other}.", file.name, kind.to_uppercase()),
                        ));
                        continue;
                    }
                    files.push(file.clone());
                }
            }
        }
        build_sheets(&mut group, files, pdf.is_some() && dwg.is_some());
        out.groups.push(group);
    }
    out.files.sort_by_key(|f| Reverse(f.modified));
    out
}

fn build_sheets(group: &mut Group, files: Vec<FileInfo>, both: bool) {
    let mut pdfs: BTreeMap<String, Vec<FileInfo>> = BTreeMap::new();
    let mut dwgs: BTreeMap<String, Vec<FileInfo>> = BTreeMap::new();
    for file in files {
        let ext = extension(&file.name);
        if ext != "pdf" && ext != "dwg" {
            continue;
        }
        let (code, _) = split_code(stem(&file.name));
        if code.is_empty() {
            group.warnings.push(warning(
                Kind::Name,
                format!("{} does not start with a sheet code, such as E03.", file.name),
            ));
            continue;
        }
        if ext == "pdf" { &mut pdfs } else { &mut dwgs }.entry(code).or_default().push(file);
    }
    let codes: BTreeSet<String> =
        pdfs.keys().chain(dwgs.keys()).chain(group.expected.iter()).cloned().collect();
    for code in codes {
        let mut sheet = Sheet { code: code.clone(), name: String::new(), pdf: None, dwg: None, warnings: vec![] };
        let mut found = pdfs.remove(&code).unwrap_or_default();
        found.sort_by_key(|f| Reverse(f.exported));
        if found.len() > 1 {
            sheet.warnings.push(warning(
                Kind::Repeated,
                format!("There are {} PDFs with code {code}. The newest one is used.", found.len()),
            ));
        }
        sheet.pdf = found.into_iter().next();
        // Revit can export helper views next to the sheet, with the same start of the
        // name. The sheet is the DWG with the shortest name.
        let mut found = dwgs.remove(&code).unwrap_or_default();
        found.sort_by_key(|f| (f.name.chars().count(), Reverse(f.modified)));
        sheet.dwg = found.into_iter().next();
        let Some(source) = sheet.pdf.as_ref().or(sheet.dwg.as_ref()) else {
            sheet.warnings.push(warning(Kind::Missing, "Not exported yet."));
            group.sheets.push(sheet);
            continue;
        };
        sheet.name = split_code(stem(&source.name)).1;
        if both && sheet.pdf.is_none() {
            sheet.warnings.push(warning(Kind::Missing, "The PDF is missing."));
        }
        if both && sheet.dwg.is_none() {
            sheet.warnings.push(warning(Kind::Missing, "The DWG is missing."));
        }
        if let (Some(pdf), Some(dwg)) = (&sheet.pdf, &sheet.dwg) {
            let gap = pdf.exported - dwg.exported;
            if gap > DAY {
                sheet.warnings.push(warning(Kind::Behind, format!("The DWG is {} behind.", days(gap))));
            } else if gap < -DAY {
                sheet.warnings.push(warning(Kind::Behind, format!("The PDF is {} behind.", days(-gap))));
            }
        }
        if let Some(changed) = group.model_changed {
            let old: Vec<&str> = [("PDF", &sheet.pdf), ("DWG", &sheet.dwg)]
                .iter()
                .filter(|(_, f)| f.as_ref().is_some_and(|f| f.exported < changed))
                .map(|(n, _)| *n)
                .collect();
            if !old.is_empty() {
                let verb = if old.len() > 1 { "are" } else { "is" };
                sheet.warnings.push(warning(
                    Kind::Behind,
                    format!("The {} {verb} older than the last model change.", old.join(" and ")),
                ));
            }
        }
        group.sheets.push(sheet);
    }
}

fn days(gap: i64) -> String {
    match (gap as f64 / DAY as f64).round() as i64 {
        1 => "1 day".into(),
        n => format!("{n} days"),
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Candidate {
    pub number: String,
    pub name: String,
    pub client: String,
    pub folder: String,
}

/// Looks for folders such as "101. NORTH BUILDING" that contain a drawings folder.
/// Goes level by level, so on a drive with thousands of folders the nearest ones are found
/// before the time is up.
pub fn find_projects(root: &Path) -> Vec<Candidate> {
    let start = std::time::Instant::now();
    let mut out: Vec<Candidate> = Vec::new();
    let mut waiting = std::collections::VecDeque::from([(String::new(), 0)]);
    while let Some((rel, level)) = waiting.pop_front() {
        if out.len() >= 1000 || start.elapsed().as_secs() >= 20 {
            break;
        }
        let Ok(entries) = std::fs::read_dir(root.join(&rel)) else { continue };
        let mut names: Vec<String> = entries
            .flatten()
            .filter(|e| e.path().is_dir())
            .map(|e| e.file_name().to_string_lossy().to_string())
            .filter(|n| !n.starts_with(['.', '$']) && n != DATA_FOLDER)
            .collect();
        names.sort();
        if let Some(found) = NUMBERED_FOLDER.captures(last(&rel)) {
            let drawings = names.iter().any(|n| {
                let n = n.to_uppercase();
                ["PLANOS", "DRAWINGS", "SHEETS"].iter().any(|w| n.contains(w))
            });
            if drawings {
                let client = parent(&rel);
                out.push(Candidate {
                    number: found[1].into(),
                    name: found[2].trim().into(),
                    client: if client == "." { String::new() } else { last(client).into() },
                    folder: rel,
                });
                continue;
            }
        }
        if level < 6 {
            waiting.extend(names.into_iter().map(|n| (if rel.is_empty() { n } else { format!("{rel}/{n}") }, level + 1)));
        }
    }
    out.sort_by(|a, b| a.folder.cmp(&b.folder));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};

    const NOON: i64 = 1_778_414_400_000; // 2026-05-10 12:00 UTC

    fn put(base: &Path, rel: &str, bytes: &[u8], modified: i64) {
        let path = base.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, bytes).unwrap();
        let time = SystemTime::UNIX_EPOCH + Duration::from_millis(modified as u64);
        std::fs::File::options().write(true).open(&path).unwrap().set_modified(time).unwrap();
    }

    fn pdf(date: &str) -> Vec<u8> {
        format!("%PDF-1.4\n<</CreationDate ({date})>>\n%%EOF").into_bytes()
    }

    fn kinds(list: &[Warning]) -> Vec<Kind> {
        list.iter().map(|w| w.kind.clone()).collect()
    }

    #[test]
    fn splits_codes_and_expected_lists() {
        for (text, code, name) in [
            ("E03 - PLANTA ELÉCTRICA", "E03", "PLANTA ELÉCTRICA"),
            ("T-E02 - DETAIL", "T-E02", "DETAIL"),
            ("e01_Diagram", "E01", "Diagram"),
            ("A-101 - LEVEL 1", "A-101", "LEVEL 1"),
            ("E07", "E07", ""),
            ("Memoria de cálculo", "", "Memoria de cálculo"),
            ("PLANTA 1", "", "PLANTA 1"),
        ] {
            assert_eq!(split_code(text), (code.to_string(), name.to_string()));
        }
        assert_eq!(
            parse_expected("e00-e03, T-E02\nT-E02; A-101 to A-103"),
            ["E00", "E01", "E02", "E03", "T-E02", "A-101", "A-102", "A-103"]
        );
    }

    #[test]
    fn finds_what_is_missing_behind_or_misplaced() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path();
        let set = "03. PLANOS/01. AVANCE/02. ELECTRICO";
        let current = pdf("D:20260510120000Z");
        put(base, &format!("{set}/PDF/E00 - COVER.pdf"), &current, NOON);
        put(base, &format!("{set}/DWG/E00 - COVER.dwg"), b"", NOON);
        put(base, &format!("{set}/DWG/E00 - COVER-Drafting view.dwg"), b"", NOON + 3_600_000);
        // Copied after it was exported.
        put(base, &format!("{set}/PDF/E01 - DIAGRAM.pdf"), &pdf("D:20260501120000Z"), NOON);
        put(base, &format!("{set}/DWG/E01 - DIAGRAM.dwg"), b"", NOON);
        put(base, &format!("{set}/PDF/E02 - LIGHTING.pdf"), &current, NOON);
        put(base, &format!("{set}/DWG/E02 - LIGHTING.pdf"), b"", NOON);
        put(base, &format!("{set}/PDF/OLD/E00 - COVER.pdf"), b"", NOON);
        put(base, &format!("{set}/PDF/~$x.pdf"), b"", NOON + 99 * 3_600_000);
        put(base, "01. INFO/minutes.docx", b"", NOON + 7_200_000);

        let mut wanted = BTreeMap::new();
        wanted.insert(
            set.to_string(),
            Expectation { expected: vec!["E00".into(), "E03".into()], ..Default::default() },
        );
        let result = scan(base, &wanted);
        assert_eq!(result.groups.len(), 1);
        assert_eq!(result.files[0].rel, "01. INFO/minutes.docx");
        let group = &result.groups[0];
        assert_eq!(group.name, "ELÉCTRICO");
        assert_eq!(kinds(&group.warnings), [Kind::Misplaced]);
        let got: Vec<_> = group.sheets.iter().map(|s| (s.code.as_str(), kinds(&s.warnings))).collect();
        assert_eq!(
            got,
            [
                ("E00", vec![]),
                ("E01", vec![Kind::Behind]),
                ("E02", vec![Kind::Missing]),
                ("E03", vec![Kind::Missing]),
            ]
        );
        assert!(group.sheets[1].pdf.as_ref().unwrap().dated);

        wanted.get_mut(set).unwrap().model_changed = Some(NOON + 3_600_000);
        assert_eq!(kinds(&scan(base, &wanted).groups[0].sheets[0].warnings), [Kind::Behind]);
        assert!(!scan(&base.join("nope"), &wanted).error.is_empty());
    }

    #[test]
    fn suggests_project_folders() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("CLIENT ONE/101. NORTH BUILDING/03. PLANOS")).unwrap();
        std::fs::create_dir_all(dir.path().join("CLIENT ONE/102. NOTHING")).unwrap();
        let found = find_projects(dir.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].folder, "CLIENT ONE/101. NORTH BUILDING");
        assert_eq!((found[0].number.as_str(), found[0].client.as_str()), ("101", "CLIENT ONE"));
    }

    #[test]
    fn restores_accents_only_in_spanish() {
        assert_eq!(restore_accents("02. ELECTRICO"), "02. ELÉCTRICO");
        assert_eq!(restore_accents("Planos mecanicas"), "Planos mecánicas");
        assert_eq!(restore_accents("COORDINACION"), "COORDINACIÓN");
        assert_eq!(restore_accents("ELECTRICAL"), "ELECTRICAL");
    }
}
