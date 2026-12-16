//! Observing sessions, one per night, with the gear used, conditions, notes and the final image.

use chrono::NaiveDate;
use rusqlite::{Connection, OptionalExtension, Result, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Session {
    pub id: String,
    pub night: String,
    pub location_name: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub notes: String,
    pub seeing: i64,
    pub rating: i64,
    pub final_photo_id: Option<String>,
    pub gear_ids: Vec<String>,
    pub sub_count: i64,
    pub light_count: i64,
    pub light_seconds: f64,
    /// Cached hourly weather for the night, as JSON, once it is final.
    pub weather: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
pub struct SessionUpdate {
    pub location_name: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub notes: String,
    pub seeing: i64,
    pub rating: i64,
    pub final_photo_id: Option<String>,
    pub gear_ids: Vec<String>,
}

pub fn valid_night(night: &str) -> Result<(), String> {
    NaiveDate::parse_from_str(night, "%Y-%m-%d")
        .map(|_| ())
        .map_err(|_| format!("{} is not a night (YYYY-MM-DD)", night))
}

const SELECT: &str = "
    SELECT s.id, s.night, s.location_name, s.latitude, s.longitude, s.notes, s.seeing, s.rating,
           s.final_photo_id, s.weather,
           (SELECT COUNT(*) FROM subs WHERE session_id = s.id),
           (SELECT COUNT(*) FROM subs WHERE session_id = s.id AND frame_type = 'light'),
           (SELECT COALESCE(SUM(exposure_seconds), 0) FROM subs WHERE session_id = s.id AND frame_type = 'light'),
           (SELECT COALESCE(json_group_array(gear_id), '[]') FROM (
                SELECT gear_id FROM session_gear WHERE session_id = s.id
                UNION SELECT filter_id FROM subs WHERE session_id = s.id AND filter_id IS NOT NULL
                UNION SELECT telescope_id FROM subs WHERE session_id = s.id AND telescope_id IS NOT NULL
                UNION SELECT camera_id FROM subs WHERE session_id = s.id AND camera_id IS NOT NULL))
    FROM sessions s";

fn row_to_session(row: &rusqlite::Row) -> Result<Session> {
    let gear: String = row.get(13)?;

    Ok(Session {
        id: row.get(0)?,
        night: row.get(1)?,
        location_name: row.get(2)?,
        latitude: row.get(3)?,
        longitude: row.get(4)?,
        notes: row.get(5)?,
        seeing: row.get(6)?,
        rating: row.get(7)?,
        final_photo_id: row.get(8)?,
        weather: row.get(9)?,
        sub_count: row.get(10)?,
        light_count: row.get(11)?,
        light_seconds: row.get(12)?,
        gear_ids: serde_json::from_str(&gear).unwrap_or_default(),
    })
}

pub fn list_sessions(conn: &Connection) -> Result<Vec<Session>> {
    let mut stmt = conn.prepare(&format!("{} ORDER BY s.night DESC", SELECT))?;

    stmt.query_map([], row_to_session)?.collect()
}

pub fn get_session(conn: &Connection, id: &str) -> Result<Option<Session>> {
    conn.query_row(&format!("{} WHERE s.id = ?1", SELECT), [id], row_to_session).optional()
}

/// The night's session, created the first time anything is recorded for it.
pub fn open_session(conn: &Connection, night: &str) -> Result<Session, String> {
    valid_night(night)?;

    // A new night starts at the observer location saved in Settings; it can be changed per night.
    let saved = |key: &str| {
        crate::settings_repository::get_value(conn, key)
            .ok()
            .and_then(|value| value.trim().parse::<f64>().ok())
    };
    let (latitude, longitude) = match (saved("latitude"), saved("longitude")) {
        (Some(lat), Some(lon)) if lat.abs() <= 90.0 && lon.abs() <= 180.0 => (Some(lat), Some(lon)),
        _ => (None, None),
    };
    let name = if latitude.is_some() { "Home" } else { "" };

    conn.execute(
        "INSERT OR IGNORE INTO sessions (id, night, location_name, latitude, longitude, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, datetime('now'))",
        params![Uuid::new_v4().to_string(), night, name, latitude, longitude],
    )
    .map_err(|e| e.to_string())?;

    conn.query_row(&format!("{} WHERE s.night = ?1", SELECT), [night], row_to_session)
        .map_err(|e| e.to_string())
}

pub fn update_session(conn: &mut Connection, id: &str, update: SessionUpdate) -> Result<(), String> {
    if !(0..=5).contains(&update.seeing) || !(0..=5).contains(&update.rating) {
        return Err("Seeing and rating go from 0 to 5".to_string());
    }

    let coordinate = |v: Option<f64>, limit: f64| v.filter(|x| x.is_finite() && x.abs() <= limit);
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let changed = tx
        .execute(
            "UPDATE sessions SET location_name = ?2, latitude = ?3, longitude = ?4, notes = ?5,
                 seeing = ?6, rating = ?7, final_photo_id = ?8
             WHERE id = ?1",
            params![
                id,
                update.location_name.trim(),
                coordinate(update.latitude, 90.0),
                coordinate(update.longitude, 180.0),
                update.notes,
                update.seeing,
                update.rating,
                update.final_photo_id.filter(|p| !p.is_empty()),
            ],
        )
        .map_err(|e| e.to_string())?;

    if changed == 0 {
        return Err("That session no longer exists".to_string());
    }

    tx.execute("DELETE FROM session_gear WHERE session_id = ?1", [id]).map_err(|e| e.to_string())?;

    for gear_id in &update.gear_ids {
        tx.execute(
            "INSERT OR IGNORE INTO session_gear (session_id, gear_id) VALUES (?1, ?2)",
            params![id, gear_id],
        )
        .map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())
}

pub fn save_weather(conn: &Connection, id: &str, weather: &str) -> Result<()> {
    conn.execute("UPDATE sessions SET weather = ?2 WHERE id = ?1", params![id, weather])?;
    Ok(())
}

/// Removes the session record and its sub records. Files on disk are never touched.
pub fn delete_session(conn: &Connection, id: &str) -> Result<()> {
    conn.execute("DELETE FROM sessions WHERE id = ?1", [id])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::Db;

    #[test]
    fn a_night_has_one_session_that_keeps_its_edits() {
        let db = Db::open_in_memory();
        let mut conn = db.lock();
        conn.execute("INSERT INTO photos (id, file_path, imported_at) VALUES ('p1', '/final.jpg', 'now')", []).unwrap();
        conn.execute("INSERT INTO gear (id, kind, name, created_at) VALUES ('g1', 'mount', 'AM5', 'now')", []).unwrap();

        let first = open_session(&conn, "2024-03-01").unwrap();
        let again = open_session(&conn, "2024-03-01").unwrap();
        assert_eq!(first.id, again.id);

        update_session(&mut conn, &first.id, SessionUpdate {
            location_name: " Backyard ".into(),
            latitude: Some(51.2),
            longitude: Some(400.0),
            notes: "Gusty after 1am".into(),
            seeing: 3,
            rating: 4,
            final_photo_id: Some("p1".into()),
            gear_ids: vec!["g1".into()],
        })
        .unwrap();

        let s = get_session(&conn, &first.id).unwrap().unwrap();
        assert_eq!(s.location_name, "Backyard");
        assert_eq!((s.latitude, s.longitude), (Some(51.2), None));
        assert_eq!((s.seeing, s.rating), (3, 4));
        assert_eq!(s.final_photo_id.as_deref(), Some("p1"));
        assert_eq!(s.gear_ids, vec!["g1".to_string()]);

        // Deleting the final photo leaves the session without one.
        conn.execute("DELETE FROM photos WHERE id = 'p1'", []).unwrap();
        assert_eq!(get_session(&conn, &first.id).unwrap().unwrap().final_photo_id, None);
    }

    #[test]
    fn a_new_night_starts_at_the_saved_location_and_keeps_its_own() {
        let db = Db::open_in_memory();
        let mut conn = db.lock();

        let before = open_session(&conn, "2024-03-01").unwrap();
        assert_eq!((before.location_name.as_str(), before.latitude), ("", None));

        crate::settings_repository::save(&conn, "51.05".into(), "3.72".into(), "10".into()).unwrap();
        let night = open_session(&conn, "2024-03-02").unwrap();
        assert_eq!(night.location_name, "Home");
        assert_eq!((night.latitude, night.longitude), (Some(51.05), Some(3.72)));

        // An existing night is never overwritten, neither by reopening nor by a new saved location.
        update_session(&mut conn, &night.id, SessionUpdate { location_name: "Dark site".into(), latitude: Some(50.0), longitude: Some(5.0), ..Default::default() }).unwrap();
        crate::settings_repository::save(&conn, "40".into(), "0".into(), "".into()).unwrap();
        let again = open_session(&conn, "2024-03-02").unwrap();
        assert_eq!((again.location_name.as_str(), again.latitude), ("Dark site", Some(50.0)));
        assert_eq!(open_session(&conn, "2024-03-01").unwrap().latitude, None);
    }

    #[test]
    fn bad_input_is_refused() {
        let db = Db::open_in_memory();
        let mut conn = db.lock();

        assert!(open_session(&conn, "tonight").is_err());
        assert!(open_session(&conn, "2024-02-30").is_err());

        let s = open_session(&conn, "2024-03-01").unwrap();
        let bad = SessionUpdate { rating: 9, ..Default::default() };
        assert!(update_session(&mut conn, &s.id, bad).is_err());
        assert!(update_session(&mut conn, "missing", SessionUpdate::default()).is_err());
    }
}
