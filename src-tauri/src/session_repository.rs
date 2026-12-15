use rusqlite::{Connection, Result, params};
use serde::Serialize;

#[derive(Serialize)]
pub struct SessionNote {
    pub night: String,
    pub notes: String,
    pub rating: i64,
}

pub fn get_notes(conn: &Connection) -> Result<Vec<SessionNote>> {
    let mut stmt = conn.prepare("SELECT night, notes, rating FROM session_notes")?;

    let rows = stmt.query_map([], |row| {
        Ok(SessionNote {
            night: row.get(0)?,
            notes: row.get(1)?,
            rating: row.get(2)?,
        })
    })?;

    Ok(rows.filter_map(Result::ok).collect())
}

pub fn save_note(conn: &Connection, night: String, notes: String, rating: i64) -> Result<()> {
    conn.execute(
        "INSERT OR REPLACE INTO session_notes (night, notes, rating) VALUES (?1, ?2, ?3)",
        params![night, notes, rating],
    )?;

    Ok(())
}
