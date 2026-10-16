use crate::database::database_path;
use rusqlite::{Connection, Result, params};
use serde::Serialize;

#[derive(Serialize)]
pub struct PlannedSession {
    pub id: String,
    pub night: String,
    pub target_name: String,
    pub notes: String,
}

fn open() -> Result<Connection> {
    let conn = Connection::open(database_path())?;

    conn.execute(
        "CREATE TABLE IF NOT EXISTS planned_sessions (
            id TEXT PRIMARY KEY,
            night TEXT NOT NULL,
            target_name TEXT NOT NULL,
            notes TEXT NOT NULL DEFAULT ''
        )",
        [],
    )?;

    Ok(conn)
}

pub fn get_planned() -> Result<Vec<PlannedSession>> {
    let conn = open()?;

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

pub fn create_planned(night: String, target_name: String, notes: String) -> Result<PlannedSession> {
    let conn = open()?;
    let id = uuid::Uuid::new_v4().to_string();

    conn.execute(
        "INSERT INTO planned_sessions (id, night, target_name, notes) VALUES (?1, ?2, ?3, ?4)",
        params![id, night, target_name, notes],
    )?;

    Ok(PlannedSession { id, night, target_name, notes })
}

pub fn delete_planned(id: String) -> Result<()> {
    open()?.execute("DELETE FROM planned_sessions WHERE id = ?1", params![id])?;

    Ok(())
}
