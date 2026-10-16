use rusqlite::{Connection, OptionalExtension, Result, params};
use serde::Serialize;

use crate::database::database_path;

pub struct Settings {
    pub latitude: String,
    pub longitude: String,
    pub elevation: String,
    pub astronomy_api_id: String,
    pub astronomy_api_secret: String,
}

// The secret is never sent back to the frontend.
#[derive(Serialize)]
pub struct SettingsView {
    pub latitude: String,
    pub longitude: String,
    pub elevation: String,
    pub astronomy_api_id: String,
    pub has_astronomy_api_secret: bool,
}

impl Settings {
    pub fn into_view(self) -> SettingsView {
        SettingsView {
            latitude: self.latitude,
            longitude: self.longitude,
            elevation: self.elevation,
            astronomy_api_id: self.astronomy_api_id,
            has_astronomy_api_secret: !self.astronomy_api_secret.is_empty(),
        }
    }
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

pub fn get_value(key: &str) -> Result<String> {
    let conn = Connection::open(database_path())?;

    get(&conn, key)
}

pub fn set_value(key: &str, value: &str) -> Result<()> {
    let conn = Connection::open(database_path())?;

    set(&conn, key, value.trim())
}

pub fn load() -> Result<Settings> {
    let conn = Connection::open(database_path())?;

    Ok(Settings {
        latitude: get(&conn, "latitude")?,
        longitude: get(&conn, "longitude")?,
        elevation: get(&conn, "elevation")?,
        astronomy_api_id: get(&conn, "astronomy_api_id")?,
        astronomy_api_secret: get(&conn, "astronomy_api_secret")?,
    })
}

// A None or empty secret keeps the stored one.
pub fn save(
    latitude: String,
    longitude: String,
    elevation: String,
    astronomy_api_id: String,
    astronomy_api_secret: Option<String>,
) -> Result<()> {
    let conn = Connection::open(database_path())?;

    set(&conn, "latitude", latitude.trim())?;
    set(&conn, "longitude", longitude.trim())?;
    set(&conn, "elevation", elevation.trim())?;
    set(&conn, "astronomy_api_id", astronomy_api_id.trim())?;

    if let Some(secret) = astronomy_api_secret {
        if !secret.trim().is_empty() {
            set(&conn, "astronomy_api_secret", secret.trim())?;
        }
    }

    Ok(())
}
