//! Reads the creation date stored inside a PDF, which is the moment it was exported.

use chrono::{DateTime, FixedOffset, Local, NaiveDate, NaiveDateTime, TimeZone, Utc};
use regex::bytes::Regex as BytesRegex;
use regex::Regex;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::LazyLock;

static INFO: LazyLock<BytesRegex> = LazyLock::new(|| {
    BytesRegex::new(r"(?s-u)/CreationDate\s*(\(.{0,80}?\)|<[0-9A-Fa-f\s]{0,200}>)").unwrap()
});
/// Keys that comments and attached files have and the document information never has.
static NOT_INFO: LazyLock<BytesRegex> =
    LazyLock::new(|| BytesRegex::new(r"(?-u)/(?:Rect|Subtype|CheckSum|Size)\b").unwrap());
static XMP: LazyLock<BytesRegex> = LazyLock::new(|| {
    BytesRegex::new(r#"(?-u)(?:<xmp:CreateDate>|xmp:CreateDate=["'])\s*([0-9T:+\-.Z]{10,35})"#)
        .unwrap()
});
static OBJECT_STREAM: LazyLock<BytesRegex> =
    LazyLock::new(|| BytesRegex::new(r"(?-u)/Type\s*/ObjStm").unwrap());
static PDF_DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?\s*([Zz+\-])?(\d{2})?'?(\d{2})?")
        .unwrap()
});

const CHUNK: u64 = 512 << 10;
const MAX_PDF: u64 = 120 << 20;

/// Milliseconds since 1970, or `None` when the PDF carries no usable date.
pub fn read(path: &Path) -> Option<i64> {
    let mut file = File::open(path).ok()?;
    let size = file.metadata().ok()?.len();
    if size == 0 {
        return None;
    }
    if size > 2 * CHUNK {
        // The date is almost always near the start or the end.
        let mut ends = Vec::with_capacity(2 * CHUNK as usize);
        file.by_ref().take(CHUNK).read_to_end(&mut ends).ok()?;
        file.seek(SeekFrom::Start(size - CHUNK)).ok()?;
        file.by_ref().take(CHUNK).read_to_end(&mut ends).ok()?;
        if let Some(date) = find(&ends) {
            return Some(date);
        }
        if size > MAX_PDF {
            return None;
        }
        file.seek(SeekFrom::Start(0)).ok()?;
    }
    let mut all = Vec::with_capacity(size as usize);
    file.read_to_end(&mut all).ok()?;
    find(&all)
}

pub fn find(bytes: &[u8]) -> Option<i64> {
    if let Some(date) = find_info(bytes) {
        return Some(date);
    }
    // Since PDF 1.5 the document information can be compressed in an object stream.
    for found in OBJECT_STREAM.find_iter(bytes).take(400) {
        let rest = &bytes[found.end()..];
        let window = &rest[..rest.len().min(2006)];
        let Some(at) = window.windows(6).position(|w| w == b"stream") else {
            continue;
        };
        let mut data = &rest[at + 6..];
        while let [b'\r' | b'\n', tail @ ..] = data {
            data = tail;
        }
        let mut out = Vec::new();
        // A stream cut short still gives the part that was read.
        let _ = flate2::read::ZlibDecoder::new(data)
            .take(4 << 20)
            .read_to_end(&mut out);
        if let Some(date) = find_info(&out) {
            return Some(date);
        }
    }
    let last = XMP.captures_iter(bytes).last()?;
    let text = std::str::from_utf8(&last[1]).ok()?;
    if let Ok(date) = DateTime::parse_from_rfc3339(text) {
        return plausible(date.with_timezone(&Utc));
    }
    let naive = NaiveDateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S").ok()?;
    plausible(Local.from_local_datetime(&naive).earliest()?.with_timezone(&Utc))
}

/// The dictionary that holds the byte at `at`.
fn dictionary_around(bytes: &[u8], at: usize) -> &[u8] {
    const FAR: usize = 64 << 10;
    let (mut start, mut depth) = (at, 0);
    while start > at.saturating_sub(FAR) {
        start -= 1;
        match &bytes[start..(start + 2).min(bytes.len())] {
            b">>" => depth += 1,
            b"<<" if depth == 0 => break,
            b"<<" => depth -= 1,
            _ => continue,
        }
        start = start.saturating_sub(1);
    }
    let (mut end, mut depth) = (at, 0);
    while end + 2 <= bytes.len().min(at + FAR) {
        match &bytes[end..end + 2] {
            b"<<" => depth += 1,
            b">>" if depth == 0 => break,
            b">>" => depth -= 1,
            _ => {
                end += 1;
                continue;
            }
        }
        end += 2;
    }
    &bytes[start..end]
}

fn find_info(bytes: &[u8]) -> Option<i64> {
    let all: Vec<_> = INFO.captures_iter(bytes).collect();
    all.iter().rev().find_map(|found| {
        // Every comment has its own date, which says nothing about when the sheet was exported.
        if NOT_INFO.is_match(dictionary_around(bytes, found.get(0)?.start())) {
            return None;
        }
        let value = &found[1];
        let mut raw = value[1..value.len() - 1].to_vec();
        if value[0] == b'<' {
            let digits: Vec<u32> = raw.iter().filter_map(|b| (*b as char).to_digit(16)).collect();
            raw = digits.chunks_exact(2).map(|p| (p[0] * 16 + p[1]) as u8).collect();
        }
        if let [0xfe, 0xff, tail @ ..] = raw.as_slice() {
            let units: Vec<u16> = tail
                .chunks_exact(2)
                .map(|p| u16::from_be_bytes([p[0], p[1]]))
                .collect();
            raw = String::from_utf16_lossy(&units).into_bytes();
        }
        parse(&String::from_utf8_lossy(&raw))
    })
}

fn parse(text: &str) -> Option<i64> {
    let found = PDF_DATE.captures(text)?;
    let number = |i: usize| -> u32 {
        found.get(i).and_then(|m| m.as_str().parse().ok()).unwrap_or(0)
    };
    let naive = NaiveDate::from_ymd_opt(number(1) as i32, number(2), number(3))?
        .and_hms_opt(number(4), number(5), number(6))?;
    let date = match found.get(7).map(|m| m.as_str()) {
        Some("Z" | "z") => naive.and_utc(),
        Some(sign) => {
            let seconds = (number(8) * 3600 + number(9) * 60) as i32;
            FixedOffset::east_opt(if sign == "-" { -seconds } else { seconds })?
                .from_local_datetime(&naive)
                .single()?
                .with_timezone(&Utc)
        }
        None => Local.from_local_datetime(&naive).earliest()?.with_timezone(&Utc),
    };
    plausible(date)
}

fn plausible(date: DateTime<Utc>) -> Option<i64> {
    let oldest = Utc.with_ymd_and_hms(1995, 1, 1, 0, 0, 0).unwrap();
    let newest = Utc::now() + chrono::Duration::hours(48);
    (date >= oldest && date <= newest).then(|| date.timestamp_millis())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn pdf(date: &str) -> Vec<u8> {
        format!("%PDF-1.4\n<</CreationDate ({date})>>\n%%EOF").into_bytes()
    }

    #[test]
    fn reads_every_way_a_date_is_stored() {
        let expected = Utc.with_ymd_and_hms(2026, 3, 4, 16, 20, 5).unwrap().timestamp_millis();
        let mut zlib = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
        zlib.write_all(b"<</CreationDate(D:20260304102005-06'00')>>").unwrap();
        let mut compressed = b"5 0 obj <</Type/ObjStm/Filter/FlateDecode>>stream\r\n".to_vec();
        compressed.extend(zlib.finish().unwrap());
        let hex: String = "D:20260304162005Z".bytes().map(|b| format!("{b:04X}")).collect();
        let mut large = vec![b'x'; 2 << 20];
        large.extend(pdf("D:20260304162005Z"));
        large.extend(vec![b'y'; 2 << 20]);
        let cases = [
            ("zone", pdf("D:20260304102005-06'00'")),
            ("utc", pdf("D:20260304162005Z")),
            ("utf16", format!("/CreationDate <FEFF{hex}>").into_bytes()),
            ("compressed", compressed),
            ("comments", [
                pdf("D:20260304162005Z"),
                b"<</AP<</N 9 0 R>>/CreationDate(D:20260909000000Z)/Rect[0 0 1 1]/Subtype/Square>>".to_vec(),
                b"<</Params<</CreationDate(D:20260909000000Z)/Size 5>>>>".to_vec(),
            ].concat()),
            ("xmp", b"<xmp:CreateDate>2026-03-04T10:20:05-06:00</xmp:CreateDate>".to_vec()),
            ("large", large),
        ];
        let dir = tempfile::tempdir().unwrap();
        for (name, bytes) in cases {
            let path = dir.path().join("a.pdf");
            std::fs::write(&path, bytes).unwrap();
            assert_eq!(read(&path), Some(expected), "{name}");
        }
        for bytes in [pdf("D:20269904"), pdf(""), b"nothing".to_vec()] {
            assert_eq!(find(&bytes), None);
        }
    }
}
