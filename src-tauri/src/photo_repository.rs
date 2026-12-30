use crate::exif_service;
use crate::filename_parser;
use crate::gear_repository;
use crate::models::Photo;
use crate::target_repository;
use rusqlite::{Connection, OptionalExtension, Result, params};
use std::path::Path;
use uuid::Uuid;

fn target_from_path(file_path: &str) -> Option<String> {
    Path::new(file_path)
        .file_name()
        .and_then(|n| n.to_str())
        .and_then(filename_parser::extract_target)
}

// Same path, or the same file name and size already in the library (a copy from another folder).
pub fn has_file_path(conn: &Connection, file_path: &str) -> Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM photos WHERE file_path = ?1)",
        [file_path],
        |row| row.get(0),
    )
}

fn is_duplicate(conn: &Connection, file_path: &str) -> Result<bool> {
    let same_path: i64 = conn.query_row(
        "SELECT COUNT(*) FROM photos WHERE file_path = ?1",
        [file_path],
        |row| row.get(0),
    )?;

    if same_path > 0 {
        return Ok(true);
    }

    let Some(key) = file_key(file_path) else {
        return Ok(false);
    };

    let mut stmt = conn.prepare("SELECT file_path FROM photos")?;
    let existing = stmt.query_map([], |row| row.get::<_, String>(0))?;

    for path in existing.flatten() {
        if file_key(&path).as_ref() == Some(&key) {
            return Ok(true);
        }
    }

    Ok(false)
}

fn file_key(path: &str) -> Option<(String, u64)> {
    let name = Path::new(path).file_name()?.to_str()?.to_lowercase();
    let size = std::fs::metadata(path).ok()?.len();

    Some((name, size))
}

// Ids of later copies of photos already in the library; the earliest import is kept.
pub fn find_duplicates(conn: &Connection) -> Result<Vec<String>> {
    let mut stmt =
        conn.prepare("SELECT id, file_path FROM photos ORDER BY imported_at, id")?;
    let rows: Vec<(String, String)> = stmt
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .flatten()
        .collect();

    let mut seen = std::collections::HashSet::new();
    let mut extras = Vec::new();

    for (id, path) in rows {
        let key = file_key(&path).map(|(n, s)| format!("{n}:{s}")).unwrap_or(path);

        if !seen.insert(key) {
            extras.push(id);
        }
    }

    Ok(extras)
}

// Links the camera and lens a file names, adding them to the inventory when they are new.
fn link_gear(conn: &Connection, photo_id: &str, exif: &exif_service::ExifData) -> Result<()> {
    for (kind, name) in [("camera", &exif.camera), ("telescope", &exif.lens)] {
        let Some(name) = name else { continue };

        if let Some(gear_id) = gear_repository::match_or_create(conn, kind, name)? {
            conn.execute(
                "INSERT OR IGNORE INTO photo_gear (photo_id, gear_id) VALUES (?1, ?2)",
                params![photo_id, gear_id],
            )?;
        }
    }

    Ok(())
}

// Returns false when the photo is already in the library.
pub fn insert_photo(conn: &Connection, file_path: String) -> Result<bool> {
    if is_duplicate(conn, &file_path)? {
        return Ok(false);
    }

    let exif = exif_service::read(&file_path);
    let target = target_from_path(&file_path);
    let target_id = match &target {
        Some(name) => Some(target_repository::get_or_create(conn, name)?),
        None => None,
    };

    let id = Uuid::new_v4().to_string();

    conn.execute(
        "
        INSERT INTO photos (
            id,
            file_path,
            imported_at,
            metadata_status,
            capture_date,
            capture_date_source,
            target_name,
            target_source,
            location_name,
            location_source,
            exposure_seconds,
            target_id
        )
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        ",
        params![
            id,
            file_path,
            chrono::Utc::now().to_rfc3339(),
            "partial",
            exif.capture_date,
            exif.capture_date.as_ref().map(|_| "exif"),
            target,
            target.as_ref().map(|_| "filename"),
            exif.location,
            exif.location.as_ref().map(|_| "exif"),
            exif.exposure_seconds,
            target_id
        ],
    )?;

    link_gear(conn, &id, &exif)?;

    Ok(true)
}

// Fills only fields that are still empty, so manual edits are kept.
pub fn refresh_metadata(conn: &Connection, id: String) -> Result<()> {
    let file_path: String = conn.query_row(
        "SELECT file_path FROM photos WHERE id = ?1",
        [&id],
        |row| row.get(0),
    )?;

    let exif = exif_service::read(&file_path);

    let has_target: bool = conn.query_row(
        "SELECT target_id IS NOT NULL FROM photos WHERE id = ?1",
        [&id],
        |row| row.get(0),
    )?;

    let target = if has_target { None } else { target_from_path(&file_path) };
    let target_id = match &target {
        Some(name) => Some(target_repository::get_or_create(conn, name)?),
        None => None,
    };

    conn.execute(
        "
        UPDATE photos
        SET
            capture_date_source = CASE
                WHEN (capture_date IS NULL OR capture_date = '') AND ?2 IS NOT NULL THEN 'exif'
                ELSE capture_date_source END,
            capture_date = COALESCE(NULLIF(capture_date, ''), ?2),
            target_source = CASE WHEN ?6 IS NOT NULL THEN 'filename' ELSE target_source END,
            target_name = CASE WHEN ?6 IS NOT NULL THEN ?3 ELSE target_name END,
            target_id = COALESCE(target_id, ?6),
            location_source = CASE
                WHEN (location_name IS NULL OR location_name = '') AND ?4 IS NOT NULL THEN 'exif'
                ELSE location_source END,
            location_name = COALESCE(NULLIF(location_name, ''), ?4),
            exposure_seconds = COALESCE(exposure_seconds, ?5)
        WHERE id = ?1
        ",
        params![
            id,
            exif.capture_date,
            target,
            exif.location,
            exif.exposure_seconds,
            target_id
        ],
    )?;

    let has_gear: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM photo_gear WHERE photo_id = ?1)
             OR EXISTS (SELECT 1 FROM photos WHERE id = ?1 AND TRIM(COALESCE(equipment, '')) <> '')",
        [&id],
        |row| row.get(0),
    )?;

    if !has_gear {
        link_gear(conn, &id, &exif)?;
    }

    Ok(())
}

// Names of the gear linked to each photo, telescope first.
fn gear_names(conn: &Connection) -> Result<std::collections::HashMap<String, Vec<String>>> {
    let mut stmt = conn.prepare(
        "SELECT l.photo_id, g.name FROM photo_gear l JOIN gear g ON g.id = l.gear_id
         ORDER BY CASE g.kind WHEN 'telescope' THEN 0 WHEN 'camera' THEN 1 WHEN 'mount' THEN 2 WHEN 'filter' THEN 3 ELSE 4 END,
                  g.name COLLATE NOCASE",
    )?;
    let mut names: std::collections::HashMap<String, Vec<String>> = Default::default();

    for row in stmt.query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))? {
        let (photo_id, name) = row?;
        names.entry(photo_id).or_default().push(name);
    }

    Ok(names)
}

pub fn get_photos(conn: &Connection) -> Result<Vec<Photo>> {
    let mut gear = gear_names(conn)?;
    let mut stmt = conn.prepare(
        "
        SELECT
            id,
            file_path,
            thumbnail_path,
            imported_at,
            capture_date,
            capture_date_source,
            target_name,
            target_source,
            location_name,
            location_source,
            notes,
            metadata_status,
            exposure_seconds,
            exposure_count,
            equipment,
            target_id,
            ra_deg,
            dec_deg,
            field_deg,
            rotation_deg,
            group_id,
            stage
        FROM photos
        ",
    )?;

    let rows = stmt.query_map([], |row| {
        Ok(Photo {
            id: row.get(0)?,
            file_path: row.get(1)?,
            thumbnail_path: row.get(2)?,

            imported_at: row.get(3)?,

            capture_date: row.get(4)?,
            capture_date_source: row.get(5)?,

            target_name: row.get(6)?,
            target_source: row.get(7)?,

            location_name: row.get(8)?,
            location_source: row.get(9)?,

            notes: row.get(10)?,

            metadata_status: row.get(11)?,

            exposure_seconds: row.get(12)?,
            exposure_count: row.get(13)?,

            equipment: row.get(14)?,

            target_id: row.get(15)?,

            ra_deg: row.get(16)?,
            dec_deg: row.get(17)?,
            field_deg: row.get(18)?,
            rotation_deg: row.get(19)?,
            group_id: row.get(20)?,
            stage: row.get(21)?,
            gear: Vec::new(),
        })
    })?;

    let photos = rows
        .filter_map(Result::ok)
        .map(|mut photo| {
            photo.gear = gear.remove(&photo.id).unwrap_or_default();
            photo
        })
        .collect();

    Ok(photos)
}

pub fn delete_photos(conn: &mut Connection, ids: Vec<String>) -> Result<()> {
    let tx = conn.transaction()?;

    for id in ids {
        tx.execute("DELETE FROM photos WHERE id = ?1", [id])?;
    }

    tx.commit()
}

// Photos already in a group pull the others into it, so groups can be merged.
pub fn group_photos(conn: &mut Connection, ids: Vec<String>) -> Result<String> {
    let tx = conn.transaction()?;

    let mut group = None;

    for id in &ids {
        let existing: Option<String> = tx.query_row(
            "SELECT group_id FROM photos WHERE id = ?1",
            [id],
            |row| row.get(0),
        )?;

        if let Some(g) = existing.filter(|g| !g.is_empty()) {
            group = Some(g);
            break;
        }
    }

    let group = group.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

    for id in &ids {
        let old: Option<String> = tx.query_row(
            "SELECT group_id FROM photos WHERE id = ?1",
            [id],
            |row| row.get(0),
        )?;

        if let Some(old) = old.filter(|o| !o.is_empty() && *o != group) {
            tx.execute("UPDATE photos SET group_id = ?1 WHERE group_id = ?2", [&group, &old])?;
        }

        tx.execute("UPDATE photos SET group_id = ?1 WHERE id = ?2", [&group, id])?;
    }

    tx.commit()?;

    Ok(group)
}

pub fn ungroup_photos(conn: &mut Connection, ids: Vec<String>) -> Result<()> {
    let tx = conn.transaction()?;

    for id in ids {
        tx.execute("UPDATE photos SET group_id = NULL WHERE id = ?1", [id])?;
    }

    // A group of one is not a group.
    tx.execute(
        "UPDATE photos SET group_id = NULL WHERE group_id IN (
            SELECT group_id FROM photos WHERE group_id IS NOT NULL GROUP BY group_id HAVING COUNT(*) < 2
        )",
        [],
    )?;

    tx.commit()
}

pub fn set_stage(conn: &Connection, id: String, stage: Option<String>) -> Result<()> {
    conn.execute("UPDATE photos SET stage = ?1 WHERE id = ?2", rusqlite::params![stage, id])?;

    Ok(())
}

pub fn delete_photo(conn: &Connection, id: String) -> Result<()> {
    conn.execute(
        "
        DELETE FROM photos
        WHERE id = ?1
        ",
        [id],
    )?;

    Ok(())
}

pub fn update_photo(
    conn: &Connection,
    id: String,
    target_id: Option<String>,
    capture_date: String,
    notes: String,
    location_name: String,
    exposure_seconds: Option<f64>,
    exposure_count: Option<i64>,
) -> Result<()> {
    let target_name: Option<String> = match &target_id {
        Some(target_id) => conn
            .query_row(
                "SELECT name FROM targets WHERE id = ?1",
                [target_id],
                |row| row.get(0),
            )
            .optional()?,
        None => None,
    };

    conn.execute(
        "
        UPDATE photos
        SET
            target_name = ?2,
            target_id = ?8,
            capture_date = ?3,
            notes = ?4,
            location_name = ?5,
            exposure_seconds = ?6,
            exposure_count = ?7
        WHERE id = ?1
        ",
        params![
            id,
            target_name,
            capture_date,
            notes,
            location_name,
            exposure_seconds,
            exposure_count,
            target_id
        ],
    )?;

    Ok(())
}

/// Removes the free-text equipment a photo kept from before the gear inventory.
pub fn clear_equipment_note(conn: &Connection, id: &str) -> Result<()> {
    conn.execute("UPDATE photos SET equipment = NULL WHERE id = ?1", [id])?;

    Ok(())
}
