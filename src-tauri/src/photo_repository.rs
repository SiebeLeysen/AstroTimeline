use crate::exif_service;
use crate::filename_parser;
use crate::models::Photo;
use crate::target_repository;
use rusqlite::{Connection, OptionalExtension, Result, params};
use std::path::Path;
use uuid::Uuid;

use crate::database::database_path;

fn target_from_path(file_path: &str) -> Option<String> {
    Path::new(file_path)
        .file_name()
        .and_then(|n| n.to_str())
        .and_then(filename_parser::extract_target)
}

pub fn insert_photo(file_path: String) -> Result<()> {
    let conn = Connection::open(database_path())?;

    let exif = exif_service::read(&file_path);
    let target = target_from_path(&file_path);
    let target_id = match &target {
        Some(name) => Some(target_repository::get_or_create(&conn, name)?),
        None => None,
    };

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
            equipment,
            target_id
        )
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
        ",
        params![
            Uuid::new_v4().to_string(),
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
            exif.equipment,
            target_id
        ],
    )?;

    Ok(())
}

// Fills only fields that are still empty, so manual edits are kept.
pub fn refresh_metadata(id: String) -> Result<()> {
    let conn = Connection::open(database_path())?;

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
        Some(name) => Some(target_repository::get_or_create(&conn, name)?),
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
            target_source = CASE WHEN ?7 IS NOT NULL THEN 'filename' ELSE target_source END,
            target_name = CASE WHEN ?7 IS NOT NULL THEN ?3 ELSE target_name END,
            target_id = COALESCE(target_id, ?7),
            location_source = CASE
                WHEN (location_name IS NULL OR location_name = '') AND ?4 IS NOT NULL THEN 'exif'
                ELSE location_source END,
            location_name = COALESCE(NULLIF(location_name, ''), ?4),
            exposure_seconds = COALESCE(exposure_seconds, ?5),
            equipment = COALESCE(NULLIF(equipment, ''), ?6)
        WHERE id = ?1
        ",
        params![
            id,
            exif.capture_date,
            target,
            exif.location,
            exif.exposure_seconds,
            exif.equipment,
            target_id
        ],
    )?;

    Ok(())
}

pub fn get_photos() -> Result<Vec<Photo>> {
    let conn = Connection::open(database_path())?;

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
            target_id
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
        })
    })?;

    let photos = rows.filter_map(Result::ok).collect();

    Ok(photos)
}

pub fn delete_photo(id: String) -> Result<()> {
    let conn = Connection::open(database_path())?;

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
    id: String,
    target_id: Option<String>,
    capture_date: String,
    notes: String,
    location_name: String,
    exposure_seconds: Option<f64>,
    exposure_count: Option<i64>,
    equipment: String,
) -> Result<()> {
    let conn = Connection::open(database_path())?;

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
            target_id = ?9,
            capture_date = ?3,
            notes = ?4,
            location_name = ?5,
            exposure_seconds = ?6,
            exposure_count = ?7,
            equipment = ?8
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
            equipment,
            target_id
        ],
    )?;

    Ok(())
}
