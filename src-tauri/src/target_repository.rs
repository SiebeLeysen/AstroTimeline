use rusqlite::{Connection, OptionalExtension, Result, params};
use serde::Serialize;
use uuid::Uuid;

use crate::database::database_path;

#[derive(Serialize)]
pub struct Target {
    pub id: String,
    pub name: String,
    pub description: String,
    pub goal_hours: f64,
}

pub fn get_targets() -> Result<Vec<Target>> {
    let conn = Connection::open(database_path())?;

    let mut stmt =
        conn.prepare("SELECT id, name, description, COALESCE(goal_hours, 0) FROM targets ORDER BY name")?;

    let rows = stmt.query_map([], |row| {
        Ok(Target {
            id: row.get(0)?,
            name: row.get(1)?,
            description: row.get(2)?,
            goal_hours: row.get(3)?,
        })
    })?;

    Ok(rows.filter_map(Result::ok).collect())
}

pub fn find_by_name(conn: &Connection, name: &str) -> Result<Option<String>> {
    conn.query_row(
        "SELECT id FROM targets WHERE name = ?1 COLLATE NOCASE",
        [name],
        |row| row.get(0),
    )
    .optional()
}

pub fn get_or_create(conn: &Connection, name: &str) -> Result<String> {
    if let Some(id) = find_by_name(conn, name)? {
        return Ok(id);
    }

    let id = Uuid::new_v4().to_string();

    conn.execute(
        "INSERT INTO targets (id, name, description) VALUES (?1, ?2, '')",
        params![id, name],
    )?;

    Ok(id)
}

pub fn create_target(name: String, description: String) -> Result<Target, String> {
    let conn = Connection::open(database_path()).map_err(|e| e.to_string())?;

    let name = name.trim().to_string();

    if name.is_empty() {
        return Err("A target needs a name".to_string());
    }

    if find_by_name(&conn, &name).map_err(|e| e.to_string())?.is_some() {
        return Err(format!("A target named \"{}\" already exists", name));
    }

    let id = Uuid::new_v4().to_string();

    conn.execute(
        "INSERT INTO targets (id, name, description) VALUES (?1, ?2, ?3)",
        params![id, name, description.trim()],
    )
    .map_err(|e| e.to_string())?;

    Ok(Target {
        id,
        name,
        description: description.trim().to_string(),
        goal_hours: 0.0,
    })
}

pub fn update_target(id: String, name: String, description: String) -> Result<(), String> {
    let conn = Connection::open(database_path()).map_err(|e| e.to_string())?;

    let name = name.trim().to_string();

    if name.is_empty() {
        return Err("A target needs a name".to_string());
    }

    if let Some(existing) = find_by_name(&conn, &name).map_err(|e| e.to_string())? {
        if existing != id {
            return Err(format!("A target named \"{}\" already exists", name));
        }
    }

    conn.execute(
        "UPDATE targets SET name = ?2, description = ?3 WHERE id = ?1",
        params![id, name, description.trim()],
    )
    .map_err(|e| e.to_string())?;

    // Photos keep a copy of the name for display.
    conn.execute(
        "UPDATE photos SET target_name = ?2 WHERE target_id = ?1",
        params![id, name],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

pub fn set_goal(id: String, hours: f64) -> Result<()> {
    let conn = Connection::open(database_path())?;

    conn.execute(
        "UPDATE targets SET goal_hours = ?2 WHERE id = ?1",
        params![id, hours.max(0.0)],
    )?;

    Ok(())
}

pub fn delete_target(id: String) -> Result<()> {
    let conn = Connection::open(database_path())?;

    conn.execute(
        "UPDATE photos SET target_id = NULL, target_name = NULL, target_source = NULL WHERE target_id = ?1",
        [&id],
    )?;

    conn.execute("DELETE FROM targets WHERE id = ?1", [&id])?;

    Ok(())
}
