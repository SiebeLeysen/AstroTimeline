use rusqlite::{Connection, Result, params};
use serde::Serialize;

#[derive(Serialize)]
pub struct PlannedSession {
    pub id: String,
    pub night: String,
    pub target_name: String,
    pub notes: String,
}

pub fn get_planned(conn: &Connection) -> Result<Vec<PlannedSession>> {
    let mut stmt = conn.prepare(
        "SELECT id, night, target_name, notes FROM planned_sessions ORDER BY night, target_name",
    )?;

    let rows = stmt.query_map([], |row| {
        Ok(PlannedSession {
            id: row.get(0)?,
            night: row.get(1)?,
            target_name: row.get(2)?,
            notes: row.get(3)?,
        })
    })?;

    Ok(rows.filter_map(Result::ok).collect())
}

pub fn create_planned(conn: &Connection, night: String, target_name: String, notes: String) -> Result<PlannedSession> {
    let id = uuid::Uuid::new_v4().to_string();

    conn.execute(
        "INSERT INTO planned_sessions (id, night, target_name, notes) VALUES (?1, ?2, ?3, ?4)",
        params![id, night, target_name, notes],
    )?;

    Ok(PlannedSession { id, night, target_name, notes })
}

pub fn delete_planned(conn: &Connection, id: String) -> Result<()> {
    conn.execute("DELETE FROM planned_sessions WHERE id = ?1", params![id])?;

    Ok(())
}
