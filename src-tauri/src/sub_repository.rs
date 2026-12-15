//! Subframes: one record per FITS or XISF file, read from its header. The files are never changed.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension, Result, params};
use serde::Serialize;
use uuid::Uuid;

use crate::frame_header::{self, FrameInfo};
use crate::gear_repository;
use crate::session_repository;

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Sub {
    pub id: String,
    pub file_path: String,
    pub session_id: String,
    pub format: String,
    pub frame_type: String,
    pub captured_at: Option<String>,
    pub exposure_seconds: Option<f64>,
    pub filter_name: Option<String>,
    pub filter_id: Option<String>,
    pub telescope_id: Option<String>,
    pub camera_id: Option<String>,
    pub gain: Option<f64>,
    pub offset: Option<f64>,
    pub sensor_temp_c: Option<f64>,
    pub binning: Option<i64>,
    pub object_name: Option<String>,
    pub target_id: Option<String>,
    pub width: Option<i64>,
    pub height: Option<i64>,
}

pub fn list_subs(conn: &Connection, session_id: &str) -> Result<Vec<Sub>> {
    let mut stmt = conn.prepare(
        "SELECT id, file_path, session_id, format, frame_type, captured_at, exposure_seconds, filter_name,
                filter_id, telescope_id, camera_id, gain, offset, sensor_temp_c, binning, object_name,
                target_id, width, height
         FROM subs WHERE session_id = ?1
         ORDER BY captured_at, file_path",
    )?;

    stmt.query_map([session_id], |r| {
        Ok(Sub {
            id: r.get(0)?,
            file_path: r.get(1)?,
            session_id: r.get(2)?,
            format: r.get(3)?,
            frame_type: r.get(4)?,
            captured_at: r.get(5)?,
            exposure_seconds: r.get(6)?,
            filter_name: r.get(7)?,
            filter_id: r.get(8)?,
            telescope_id: r.get(9)?,
            camera_id: r.get(10)?,
            gain: r.get(11)?,
            offset: r.get(12)?,
            sensor_temp_c: r.get(13)?,
            binning: r.get(14)?,
            object_name: r.get(15)?,
            target_id: r.get(16)?,
            width: r.get(17)?,
            height: r.get(18)?,
        })
    })?
    .collect()
}

/// Forgets these subs. Their files stay where they are.
pub fn delete_subs(conn: &mut Connection, ids: &[String]) -> Result<()> {
    let tx = conn.transaction()?;

    for id in ids {
        tx.execute("DELETE FROM subs WHERE id = ?1", [id])?;
    }

    tx.commit()
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct IntegrationRow {
    pub target_id: Option<String>,
    pub target_name: String,
    pub filter: String,
    pub frames: i64,
    pub seconds: f64,
    pub nights: i64,
}

/// Light-frame integration per target and filter. Calibration frames are not counted.
pub fn integration_totals(conn: &Connection) -> Result<Vec<IntegrationRow>> {
    let mut stmt = conn.prepare(
        "SELECT s.target_id,
                COALESCE(t.name, NULLIF(TRIM(s.object_name), ''), 'Unknown target') AS target,
                COALESCE(g.name, NULLIF(TRIM(s.filter_name), ''), 'No filter') AS filter,
                COUNT(*), COALESCE(SUM(s.exposure_seconds), 0), COUNT(DISTINCT s.session_id)
         FROM subs s
         LEFT JOIN targets t ON t.id = s.target_id
         LEFT JOIN gear g ON g.id = s.filter_id
         WHERE s.frame_type = 'light'
         GROUP BY s.target_id, target COLLATE NOCASE, filter COLLATE NOCASE
         ORDER BY target COLLATE NOCASE, filter COLLATE NOCASE",
    )?;

    stmt.query_map([], |r| {
        Ok(IntegrationRow {
            target_id: r.get(0)?,
            target_name: r.get(1)?,
            filter: r.get(2)?,
            frames: r.get(3)?,
            seconds: r.get(4)?,
            nights: r.get(5)?,
        })
    })?
    .collect()
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize, Default, PartialEq)]
pub struct ImportReport {
    pub added: usize,
    pub already_imported: usize,
    pub failed: usize,
    /// A few of the failures, file name and reason, to show the person.
    pub problems: Vec<String>,
    pub nights: Vec<String>,
}

// A folder of a season's data can be deep, but not endless; this also stops symlink loops.
const MAX_DEPTH: usize = 8;
const MAX_FILES: usize = 50_000;

/// Every FITS and XISF file under a folder, skipping hidden folders.
pub fn collect_frames(folder: &Path) -> Vec<PathBuf> {
    fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
        if depth > MAX_DEPTH || out.len() >= MAX_FILES {
            return;
        }

        let Ok(entries) = std::fs::read_dir(dir) else { return };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|e| e.file_name());

        for entry in entries {
            let path = entry.path();
            let hidden = entry.file_name().to_string_lossy().starts_with('.');
            let Ok(kind) = entry.file_type() else { continue };

            if hidden || kind.is_symlink() {
                continue;
            }

            if kind.is_dir() {
                walk(&path, depth + 1, out);
            } else if kind.is_file() && frame_header::is_frame_path(&path) {
                out.push(path);

                if out.len() >= MAX_FILES {
                    return;
                }
            }
        }
    }

    let mut out = Vec::new();
    walk(folder, 0, &mut out);
    out
}

/// Reads headers. Slow (disk), so it runs without the database lock.
pub fn read_frames(paths: Vec<PathBuf>) -> Vec<(PathBuf, Result<FrameInfo, String>)> {
    paths.into_iter().map(|p| {
        let info = frame_header::read_frame(&p);
        (p, info)
    }).collect()
}

fn target_for(conn: &Connection, object: &str) -> Result<Option<String>> {
    let object = object.trim();

    if object.is_empty() {
        return Ok(None);
    }

    let key = |s: &str| s.chars().filter(|c| !c.is_whitespace()).collect::<String>().to_uppercase();
    let mut stmt = conn.prepare("SELECT id, name FROM targets")?;
    let found = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
        .flatten()
        .find(|(_, name)| key(name) == key(object))
        .map(|(id, _)| id);

    if found.is_some() {
        return Ok(found);
    }

    let id = Uuid::new_v4().to_string();
    conn.execute("INSERT INTO targets (id, name, description) VALUES (?1, ?2, '')", params![id, object])?;

    Ok(Some(id))
}

/// Stores frames already read. Each goes to the session of its own night, or of `night` when given
/// (for a folder that is one night's data). Files already in the library are left as they are.
pub fn store_frames(
    conn: &mut Connection,
    frames: Vec<(PathBuf, Result<FrameInfo, String>)>,
    night: Option<&str>,
) -> Result<ImportReport, String> {
    if let Some(night) = night {
        session_repository::valid_night(night)?;
    }

    let mut report = ImportReport::default();
    let mut nights = BTreeSet::new();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let problem = |report: &mut ImportReport, path: &Path, reason: String| {
        report.failed += 1;

        if report.problems.len() < 5 {
            let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            report.problems.push(format!("{}: {}", name, reason));
        }
    };

    for (path, info) in frames {
        let file_path = path.to_string_lossy().to_string();

        let exists: Option<i64> = tx
            .query_row("SELECT 1 FROM subs WHERE file_path = ?1", [&file_path], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;

        if exists.is_some() {
            report.already_imported += 1;
            continue;
        }

        let info = match info {
            Ok(info) => info,
            Err(e) => {
                problem(&mut report, &path, e);
                continue;
            }
        };

        let Some(frame_night) = night.map(str::to_string).or_else(|| info.captured_at.as_deref().and_then(frame_header::night_of)) else {
            problem(&mut report, &path, "no capture date in the header; import its folder as one night".to_string());
            continue;
        };

        let session = session_repository::open_session(&tx, &frame_night)?;
        let gear = |kind: &str, name: &Option<String>| -> Result<Option<String>, String> {
            name.as_deref().map(|n| gear_repository::match_or_create(&tx, kind, n)).transpose().map(Option::flatten).map_err(|e| e.to_string())
        };

        let filter_id = gear("filter", &info.filter)?;
        let telescope_id = gear("telescope", &info.telescope)?;
        let camera_id = gear("camera", &info.camera)?;

        // Only lights name a target; flats and darks often carry the last target's name.
        let target_id = if info.frame_type == "light" {
            info.object.as_deref().map(|o| target_for(&tx, o)).transpose().map_err(|e| e.to_string())?.flatten()
        } else {
            None
        };

        if let Some(focal) = info.focal_length_mm {
            if let Some(id) = &telescope_id {
                tx.execute("UPDATE gear SET focal_length_mm = COALESCE(focal_length_mm, ?2) WHERE id = ?1", params![id, focal])
                    .map_err(|e| e.to_string())?;
            }
        }

        tx.execute(
            "INSERT INTO subs (id, file_path, session_id, format, frame_type, captured_at, exposure_seconds,
                               filter_name, filter_id, telescope_id, camera_id, gain, offset, sensor_temp_c,
                               binning, object_name, target_id, ra_deg, dec_deg, width, height, imported_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, datetime('now'))",
            params![
                Uuid::new_v4().to_string(),
                file_path,
                session.id,
                info.format,
                info.frame_type,
                info.captured_at,
                info.exposure_seconds,
                info.filter,
                filter_id,
                telescope_id,
                camera_id,
                info.gain,
                info.offset,
                info.sensor_temp_c,
                info.binning,
                info.object,
                target_id,
                info.ra_deg,
                info.dec_deg,
                info.width,
                info.height,
            ],
        )
        .map_err(|e| e.to_string())?;

        report.added += 1;
        nights.insert(frame_night);
    }

    tx.commit().map_err(|e| e.to_string())?;
    report.nights = nights.into_iter().collect();

    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::Db;
    use crate::frame_header::tests::{fits_bytes, write_temp};

    fn light(object: &str, filter: &str, date: &str, seconds: f64) -> (PathBuf, Result<FrameInfo, String>) {
        let info = FrameInfo {
            format: "fits".into(),
            frame_type: "light".into(),
            captured_at: Some(date.into()),
            exposure_seconds: Some(seconds),
            filter: Some(filter.into()),
            object: Some(object.into()),
            camera: Some("ASI2600MM".into()),
            ..Default::default()
        };
        (PathBuf::from(format!("/data/{}-{}-{}.fits", object, filter, date)), Ok(info))
    }

    #[test]
    fn frames_go_to_their_night_and_add_up_per_target_and_filter() {
        let db = Db::open_in_memory();
        let mut conn = db.lock();
        conn.execute("INSERT INTO targets (id, name) VALUES ('t31', 'M 31')", []).unwrap();

        let mut flat = light("M31", "Ha", "2024-10-06T05:00:00Z", 1.0);
        if let Ok(info) = &mut flat.1 {
            info.frame_type = "flat".into();
        }
        flat.0 = PathBuf::from("/data/flat.fits");

        let frames = vec![
            light("M31", "Ha", "2024-10-05T22:00:00Z", 300.0),
            light("M31", "Ha", "2024-10-05T22:10:00Z", 300.0),
            light("m31", "OIII", "2024-10-05T23:00:00Z", 300.0),
            light("NGC 7000", "Ha", "2024-10-12T22:00:00Z", 180.0),
            flat,
            (PathBuf::from("/data/broken.fits"), Err("not FITS".into())),
        ];

        let report = store_frames(&mut conn, frames, None).unwrap();

        assert_eq!((report.added, report.failed, report.already_imported), (5, 1, 0));
        assert_eq!(report.problems, vec!["broken.fits: not FITS".to_string()]);
        assert_eq!(report.nights.len(), 2);

        let totals = integration_totals(&conn).unwrap();
        let row = |t: &str, f: &str| totals.iter().find(|r| r.target_name == t && r.filter == f).cloned().unwrap();

        // "M31" and "m31" link to the existing "M 31"; the flat is not counted.
        assert_eq!(row("M 31", "Ha").frames, 2);
        assert_eq!(row("M 31", "Ha").seconds, 600.0);
        assert_eq!(row("M 31", "OIII").seconds, 300.0);
        assert_eq!(row("M 31", "Ha").target_id.as_deref(), Some("t31"));
        assert_eq!(row("NGC 7000", "Ha").nights, 1);
        assert_eq!(totals.len(), 3);

        // The camera and filters became gear, linked to the sessions.
        let gear: i64 = conn.query_row("SELECT COUNT(*) FROM gear WHERE notes = 'Added from file headers'", [], |r| r.get(0)).unwrap();
        assert_eq!(gear, 3);

        let sessions = session_repository::list_sessions(&conn).unwrap();
        assert_eq!(sessions.len(), 2);
        assert_eq!(sessions.iter().map(|s| s.light_count).sum::<i64>(), 4);
        assert!(sessions.iter().all(|s| s.gear_ids.len() >= 2));
    }

    #[test]
    fn importing_again_skips_known_files_and_a_night_override_wins() {
        let db = Db::open_in_memory();
        let mut conn = db.lock();
        let mut undated = light("M42", "L", "x", 60.0);
        if let Ok(info) = &mut undated.1 {
            info.captured_at = None;
        }

        let report = store_frames(&mut conn, vec![undated.clone_frame()], None).unwrap();
        assert_eq!(report.failed, 1);
        assert!(report.problems[0].contains("no capture date"));

        let report = store_frames(&mut conn, vec![undated.clone_frame(), light("M42", "L", "2024-01-01T21:00:00Z", 60.0)], Some("2023-12-31")).unwrap();
        assert_eq!(report.added, 2);
        assert_eq!(report.nights, vec!["2023-12-31".to_string()]);

        let again = store_frames(&mut conn, vec![undated.clone_frame()], Some("2023-12-31")).unwrap();
        assert_eq!((again.added, again.already_imported), (0, 1));

        assert!(store_frames(&mut conn, vec![], Some("someday")).is_err());
    }

    #[test]
    fn deleting_a_session_forgets_its_subs_but_not_their_files() {
        let path = write_temp("light.fits", &fits_bytes(&["IMAGETYP= 'Light Frame'", "EXPTIME = 120", "DATE-OBS= '2024-05-01T23:00:00'"]));
        let db = Db::open_in_memory();
        let mut conn = db.lock();

        let frames = read_frames(collect_frames(path.parent().unwrap()));
        assert_eq!(frames.len(), 1);
        let report = store_frames(&mut conn, frames, None).unwrap();
        assert_eq!(report.added, 1);

        let session = session_repository::list_sessions(&conn).unwrap().remove(0);
        assert_eq!(list_subs(&conn, &session.id).unwrap()[0].exposure_seconds, Some(120.0));

        session_repository::delete_session(&conn, &session.id).unwrap();
        let left: i64 = conn.query_row("SELECT COUNT(*) FROM subs", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
        assert!(path.exists());
    }

    #[test]
    fn folder_walk_finds_frames_and_skips_hidden_folders() {
        let root = std::env::temp_dir().join(format!("astrotimeline-walk-{}", Uuid::new_v4()));
        for (dir, file) in [("night1/Lights", "a.fits"), ("night1/Lights", "b.FIT"), ("night1", "c.xisf"), (".thumbs", "d.fits"), ("night1", "notes.txt")] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
            std::fs::write(root.join(dir).join(file), b"x").unwrap();
        }

        let found: Vec<String> = collect_frames(&root).iter().map(|p| p.file_name().unwrap().to_string_lossy().to_string()).collect();

        assert_eq!(found.len(), 3);
        assert!(!found.contains(&"d.fits".to_string()));
        std::fs::remove_dir_all(root).unwrap();
    }

    trait CloneFrame {
        fn clone_frame(&self) -> (PathBuf, Result<FrameInfo, String>);
    }

    impl CloneFrame for (PathBuf, Result<FrameInfo, String>) {
        fn clone_frame(&self) -> (PathBuf, Result<FrameInfo, String>) {
            (self.0.clone(), self.1.clone())
        }
    }
}
