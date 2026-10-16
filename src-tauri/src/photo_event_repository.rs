use crate::database::database_path;
use rusqlite::{Connection, Result, params};
use serde::Serialize;

#[derive(Serialize)]
pub struct PhotoEventTag {
    pub photo_id: String,
    pub event_id: String,
    pub title: String,
    pub date: String,
}

fn open() -> Result<Connection> {
    let conn = Connection::open(database_path())?;

    // Also created at startup; repeated here so an older database never lacks it.
    conn.execute(
        "CREATE TABLE IF NOT EXISTS photo_events (
            photo_id TEXT NOT NULL,
            event_id TEXT NOT NULL,
            title TEXT NOT NULL,
            date TEXT NOT NULL,
            PRIMARY KEY (photo_id, event_id)
        )",
        [],
    )?;

    Ok(conn)
}

pub fn get_tags() -> Result<Vec<PhotoEventTag>> {
    let conn = open()?;

    let mut stmt = conn.prepare("SELECT photo_id, event_id, title, date FROM photo_events")?;

    let rows = stmt.query_map([], |row| {
        Ok(PhotoEventTag {
            photo_id: row.get(0)?,
            event_id: row.get(1)?,
            title: row.get(2)?,
            date: row.get(3)?,
        })
    })?;

    Ok(rows.filter_map(Result::ok).collect())
}

// Title and date are copied, because online events are not stored and can drop out of the list.
pub fn add_tag(photo_id: String, event_id: String, title: String, date: String) -> Result<()> {
    let conn = open()?;

    conn.execute(
        "INSERT OR REPLACE INTO photo_events (photo_id, event_id, title, date) VALUES (?1, ?2, ?3, ?4)",
        params![photo_id, event_id, title, date],
    )?;

    Ok(())
}

pub fn remove_tag(photo_id: String, event_id: String) -> Result<()> {
    let conn = open()?;

    conn.execute(
        "DELETE FROM photo_events WHERE photo_id = ?1 AND event_id = ?2",
        params![photo_id, event_id],
    )?;

    Ok(())
}
