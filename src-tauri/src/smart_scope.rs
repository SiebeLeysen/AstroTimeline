//! Recognises the folders that smart telescopes write, and fills in what their FITS headers leave out.
//!
//! - ZWO Seestar S50/S30: `MyWorks/<target>/` holds stacked results (`Stacked_*.fit`, JPGs) and
//!   `MyWorks/<target>_sub/` holds subs named `Light_<target>_<exp>s_<filter>_<YYYYMMDD-HHMMSS>.fit`.
//! - Dwarflab DWARF II/3: `DWARF_RAW_<target>_EXP_<exp>_GAIN_<gain>_<date-time>/` holds subs,
//!   `stacked*.fits` results and a `shotsInfo.json` with the session's settings.
//!
//! These layouts come from the makers' help pages and user reports, not from a spec, so every value
//! here only fills a gap: a header value always wins.

use std::path::{Path, PathBuf};

use chrono::{Local, NaiveDateTime, TimeZone, Utc};
use serde::Serialize;

use crate::frame_header::FrameInfo;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ScopeKind {
    Seestar,
    Dwarf,
}

impl ScopeKind {
    /// The gear name used when the header has none.
    pub fn default_model(self) -> &'static str {
        match self {
            ScopeKind::Seestar => "Seestar S50",
            ScopeKind::Dwarf => "DWARF",
        }
    }
}

fn name_of(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

fn is_seestar_dir(name: &str) -> bool {
    name == "MyWorks" || name.ends_with("_sub")
}

fn is_dwarf_dir(name: &str) -> bool {
    name.starts_with("DWARF_RAW") || name.starts_with("DWARF_DARK")
}

/// Which smart telescope wrote this folder, looking a few levels down. None for anything else.
pub fn detect(folder: &Path) -> Option<ScopeKind> {
    fn walk(dir: &Path, depth: usize) -> Option<ScopeKind> {
        let name = name_of(dir);

        if is_dwarf_dir(&name) {
            return Some(ScopeKind::Dwarf);
        }
        if is_seestar_dir(&name) {
            return Some(ScopeKind::Seestar);
        }

        let entries = std::fs::read_dir(dir).ok()?;
        let mut subdirs = Vec::new();

        for entry in entries.flatten() {
            let file = name_of(&entry.path());

            if file == "shotsInfo.json" {
                return Some(ScopeKind::Dwarf);
            }
            if file.starts_with("Light_") || file.starts_with("Stacked_") {
                return Some(ScopeKind::Seestar);
            }
            if entry.file_type().map(|t| t.is_dir()).unwrap_or(false) && !file.starts_with('.') {
                subdirs.push(entry.path());
            }
        }

        if depth >= 3 {
            return None;
        }

        subdirs.sort();
        subdirs.iter().find_map(|d| walk(d, depth + 1))
    }

    walk(folder, 0)
}

/// Stacked results the scope made itself: kept out of the subs, since they are not exposures.
pub fn is_stacked(path: &Path) -> bool {
    let name = name_of(path).to_lowercase();
    name.starts_with("stacked")
}

/// What a file name or its folder says, before the header is consulted.
#[derive(Debug, Default, PartialEq)]
pub struct NameHints {
    pub object: Option<String>,
    pub exposure_seconds: Option<f64>,
    pub filter: Option<String>,
    pub gain: Option<f64>,
    /// UTC, RFC 3339.
    pub captured_at: Option<String>,
    pub ra_deg: Option<f64>,
    pub dec_deg: Option<f64>,
}

// The scopes name files in the phone's local time; this computer's zone is the best guess for it.
fn local_to_utc(naive: NaiveDateTime) -> Option<String> {
    Local.from_local_datetime(&naive).earliest().map(|t| t.with_timezone(&Utc).to_rfc3339())
}

fn seconds(s: &str) -> Option<f64> {
    s.trim_end_matches(['s', 'S']).parse().ok()
}

/// `Light_M 42_10.0s_IRCUT_20240301-213012.fit`, in a folder `M 42_sub`.
pub fn seestar_hints(path: &Path) -> NameHints {
    let mut hints = NameHints::default();
    let stem = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();

    if let Some(rest) = stem.strip_prefix("Light_") {
        let parts: Vec<&str> = rest.rsplitn(4, '_').collect();

        if parts.len() == 4 {
            let (stamp, filter, exposure, object) = (parts[0], parts[1], parts[2], parts[3]);

            hints.captured_at = NaiveDateTime::parse_from_str(stamp, "%Y%m%d-%H%M%S").ok().and_then(local_to_utc);
            hints.filter = Some(filter.to_string()).filter(|f| !f.is_empty());
            hints.exposure_seconds = seconds(exposure);
            hints.object = Some(object.to_string()).filter(|o| !o.is_empty());
        }
    }

    if hints.object.is_none() {
        let folder = path.parent().map(name_of).unwrap_or_default();
        let object = folder.trim_end_matches("_sub").trim_end_matches("_mosaic");

        if !object.is_empty() && object != "MyWorks" {
            hints.object = Some(object.to_string());
        }
    }

    hints
}

fn json_number(v: &serde_json::Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str().and_then(|s| seconds(s.trim())))
}

/// `DWARF_RAW_M42_EXP_15_GAIN_80_2024-03-01-21-30-12-123/`, with `shotsInfo.json` beside the subs.
pub fn dwarf_hints(path: &Path) -> NameHints {
    let mut hints = NameHints::default();
    let Some(dir) = path.parent() else { return hints };
    let folder = name_of(dir);

    if let Some(rest) = folder.strip_prefix("DWARF_RAW_") {
        if let Some((object, settings)) = rest.split_once("_EXP_") {
            hints.object = Some(object.to_string()).filter(|o| !o.is_empty());

            if let Some((exp, after)) = settings.split_once("_GAIN_") {
                hints.exposure_seconds = seconds(exp);

                let (gain, stamp) = after.split_once('_').unwrap_or((after, ""));
                hints.gain = gain.parse().ok();

                // 2024-03-01-21-30-12 and then optional milliseconds.
                let stamp: String = stamp.splitn(7, '-').take(6).collect::<Vec<_>>().join("-");
                hints.captured_at = NaiveDateTime::parse_from_str(&stamp, "%Y-%m-%d-%H-%M-%S").ok().and_then(local_to_utc);
            }
        }
    }

    // shotsInfo.json: key names vary by firmware, so they are matched without case.
    if let Ok(text) = std::fs::read_to_string(dir.join("shotsInfo.json")) {
        if let Ok(serde_json::Value::Object(map)) = serde_json::from_str::<serde_json::Value>(&text) {
            let get = |key: &str| map.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v);

            if hints.object.is_none() {
                hints.object = get("target").and_then(|v| v.as_str()).map(str::to_string).filter(|s| !s.is_empty());
            }
            hints.exposure_seconds = hints.exposure_seconds.or_else(|| get("exp").and_then(json_number));
            hints.gain = hints.gain.or_else(|| get("gain").and_then(json_number));
            hints.filter = get("ir").and_then(|v| v.as_str()).map(str::to_string).filter(|s| !s.is_empty());
            hints.ra_deg = get("ra").and_then(json_number);
            hints.dec_deg = get("dec").and_then(json_number);
        }
    }

    hints
}

/// Fills the header's gaps from the scope's naming, and names the scope as gear when the header doesn't.
pub fn fill_gaps(kind: ScopeKind, path: &Path, info: &mut FrameInfo) {
    let hints = match kind {
        ScopeKind::Seestar => seestar_hints(path),
        ScopeKind::Dwarf => dwarf_hints(path),
    };

    fn fill<T>(slot: &mut Option<T>, value: Option<T>) {
        if slot.is_none() {
            *slot = value;
        }
    }

    fill(&mut info.object, hints.object);
    fill(&mut info.exposure_seconds, hints.exposure_seconds);
    fill(&mut info.filter, hints.filter);
    fill(&mut info.gain, hints.gain);
    fill(&mut info.captured_at, hints.captured_at);
    fill(&mut info.ra_deg, hints.ra_deg);
    fill(&mut info.dec_deg, hints.dec_deg);

    // A smart scope is telescope and camera in one; the camera name is usually in the header.
    let model = info.camera.clone().filter(|c| !c.trim().is_empty()).unwrap_or_else(|| kind.default_model().to_string());
    fill(&mut info.telescope, Some(model.clone()));
    fill(&mut info.camera, Some(model));

    if info.frame_type.is_empty() {
        info.frame_type = "light".to_string();
    }
}

/// Subs to import and how many stacked results were left out.
pub fn split_stacked(paths: Vec<PathBuf>) -> (Vec<PathBuf>, usize) {
    let total = paths.len();
    let subs: Vec<PathBuf> = paths.into_iter().filter(|p| !is_stacked(p)).collect();
    let stacked = total - subs.len();
    (subs, stacked)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("astrotimeline-scope-{}-{}", name, uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn reads_seestar_sub_names() {
        let hints = seestar_hints(Path::new("/card/MyWorks/M 42_sub/Light_M 42_10.0s_IRCUT_20240301-213012.fit"));

        assert_eq!(hints.object.as_deref(), Some("M 42"));
        assert_eq!(hints.exposure_seconds, Some(10.0));
        assert_eq!(hints.filter.as_deref(), Some("IRCUT"));
        assert!(hints.captured_at.is_some());
    }

    #[test]
    fn falls_back_to_the_seestar_folder_name() {
        let hints = seestar_hints(Path::new("/card/MyWorks/NGC 7000_sub/odd-name.fit"));
        assert_eq!(hints.object.as_deref(), Some("NGC 7000"));
    }

    #[test]
    fn reads_dwarf_folder_names_and_shots_info() {
        let root = temp_dir("dwarf");
        let dir = root.join("DWARF_RAW_M42_EXP_15_GAIN_80_2024-03-01-21-30-12-123");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("shotsInfo.json"), r#"{"target":"M42","exp":"15","gain":80,"ir":"Astro","RA":83.82,"DEC":-5.39}"#).unwrap();

        let hints = dwarf_hints(&dir.join("M42_15s_80_0001.fits"));

        assert_eq!(hints.object.as_deref(), Some("M42"));
        assert_eq!(hints.exposure_seconds, Some(15.0));
        assert_eq!(hints.gain, Some(80.0));
        assert_eq!(hints.filter.as_deref(), Some("Astro"));
        assert_eq!(hints.ra_deg, Some(83.82));
        assert!(hints.captured_at.is_some());
        assert_eq!(detect(&root), Some(ScopeKind::Dwarf));
    }

    #[test]
    fn detects_a_seestar_card_and_ignores_other_folders() {
        let root = temp_dir("seestar");
        std::fs::create_dir_all(root.join("MyWorks/M 31_sub")).unwrap();
        assert_eq!(detect(&root), Some(ScopeKind::Seestar));

        let other = temp_dir("other");
        std::fs::create_dir_all(other.join("Lights")).unwrap();
        assert_eq!(detect(&other), None);
    }

    #[test]
    fn header_values_win_and_the_scope_becomes_gear() {
        let mut info = FrameInfo { exposure_seconds: Some(20.0), ..Default::default() };
        fill_gaps(ScopeKind::Seestar, Path::new("/x/M 42_sub/Light_M 42_10.0s_LP_20240301-213012.fit"), &mut info);

        assert_eq!(info.exposure_seconds, Some(20.0));
        assert_eq!(info.filter.as_deref(), Some("LP"));
        assert_eq!(info.telescope.as_deref(), Some("Seestar S50"));
        assert_eq!(info.frame_type, "light");
    }

    #[test]
    fn leaves_stacked_results_out() {
        let (subs, stacked) = split_stacked(vec![
            PathBuf::from("/a/Stacked_30_M 42_10.0s_IRCUT_20240301-220000.fit"),
            PathBuf::from("/a/stacked-16_M42.fits"),
            PathBuf::from("/a/Light_M 42_10.0s_IRCUT_20240301-213012.fit"),
        ]);
        assert_eq!((subs.len(), stacked), (1, 2));
    }
}
