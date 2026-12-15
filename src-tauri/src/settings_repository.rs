use rusqlite::{Connection, OptionalExtension, Result, params};
use serde::Serialize;


#[derive(Serialize)]
pub struct Settings {
    pub latitude: String,
    pub longitude: String,
    pub elevation: String,
}

fn get(conn: &Connection, key: &str) -> Result<String> {
    Ok(conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |row| row.get::<_, String>(0),
        )
        .optional()?
        .unwrap_or_default())
}

fn set(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;

    Ok(())
}

pub fn get_value(conn: &Connection, key: &str) -> Result<String> {
    get(conn, key)
}

pub fn set_value(conn: &Connection, key: &str, value: &str) -> Result<()> {
    set(conn, key, value.trim())
}

pub fn load(conn: &Connection) -> Result<Settings> {
    Ok(Settings {
        latitude: get(conn, "latitude")?,
        longitude: get(conn, "longitude")?,
        elevation: get(conn, "elevation")?,
    })
}

pub fn save(conn: &Connection, latitude: String, longitude: String, elevation: String) -> Result<()> {
    set(conn, "latitude", latitude.trim())?;
    set(conn, "longitude", longitude.trim())?;
    set(conn, "elevation", elevation.trim())?;
    Ok(())
}
