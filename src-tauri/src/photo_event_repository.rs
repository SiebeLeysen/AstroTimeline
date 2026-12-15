use rusqlite::{Connection, Result, params};
use serde::Serialize;

#[derive(Serialize)]
pub struct PhotoEventTag {
    pub photo_id: String,
    pub event_id: String,
    pub title: String,
    pub date: String,
}

pub fn get_tags(conn: &Connection) -> Result<Vec<PhotoEventTag>> {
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
pub fn add_tag(conn: &Connection, photo_id: String, event_id: String, title: String, date: String) -> Result<()> {
    conn.execute(
        "INSERT OR REPLACE INTO photo_events (photo_id, event_id, title, date) VALUES (?1, ?2, ?3, ?4)",
        params![photo_id, event_id, title, date],
    )?;

    Ok(())
}

pub fn remove_tag(conn: &Connection, photo_id: String, event_id: String) -> Result<()> {
    conn.execute(
        "DELETE FROM photo_events WHERE photo_id = ?1 AND event_id = ?2",
        params![photo_id, event_id],
    )?;

    Ok(())
}
