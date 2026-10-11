use rusqlite::{Connection, Result, params};
use uuid::Uuid;

use crate::events_service::CelestialEvent;
use crate::database::database_path;

pub fn get_custom_events() -> Result<Vec<CelestialEvent>> {
    let conn = Connection::open(database_path())?;

    let mut stmt = conn.prepare(
        "
        SELECT id, title, date, description, has_time
        FROM custom_events
        ORDER BY date
        ",
    )?;

    let rows = stmt.query_map([], |row| {
        Ok(CelestialEvent {
            id: row.get(0)?,
            kind: "custom".to_string(),
            title: row.get(1)?,
            date: row.get(2)?,
            description: row.get(3)?,
            source: "Added manually".to_string(),
            has_time: row.get(4)?,
            visible: None,
            visibility_note: String::new(),
        })
    })?;

    Ok(rows.filter_map(Result::ok).collect())
}

pub fn create_custom_event(
    title: String,
    date: String,
    description: String,
    has_time: bool,
) -> Result<CelestialEvent> {
    let conn = Connection::open(database_path())?;

    let id = format!("custom-{}", Uuid::new_v4());

    conn.execute(
        "
        INSERT INTO custom_events (id, title, date, description, has_time)
        VALUES (?1, ?2, ?3, ?4, ?5)
        ",
        params![id, title, date, description, has_time],
    )?;

    Ok(CelestialEvent {
        id,
        kind: "custom".to_string(),
        title,
        date,
        description,
        source: "Added manually".to_string(),
        has_time,
        visible: None,
        visibility_note: String::new(),
    })
}

pub fn delete_custom_event(id: String) -> Result<()> {
    let conn = Connection::open(database_path())?;

    conn.execute("DELETE FROM custom_events WHERE id = ?1", [&id])?;
    conn.execute("DELETE FROM favorite_events WHERE event_id = ?1", [&id])?;

    Ok(())
}

pub fn get_favorite_event_ids() -> Result<Vec<String>> {
    let conn = Connection::open(database_path())?;

    let mut stmt = conn.prepare("SELECT event_id FROM favorite_events")?;

    let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;

    Ok(rows.filter_map(Result::ok).collect())
}

pub fn set_event_favorite(event_id: String, favorite: bool) -> Result<()> {
    let conn = Connection::open(database_path())?;

    if favorite {
        conn.execute(
            "INSERT OR IGNORE INTO favorite_events (event_id) VALUES (?1)",
            [&event_id],
        )?;
    } else {
        conn.execute("DELETE FROM favorite_events WHERE event_id = ?1", [&event_id])?;
    }

    Ok(())
}
