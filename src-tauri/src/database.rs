use std::fs;
use std::path::PathBuf;

use rusqlite::{Connection, Result};

fn add_column_if_missing(
    conn: &Connection,
    table: &str,
    column: &str,
    declaration: &str,
) -> Result<()> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({})", table))?;

    let exists = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .filter_map(Result::ok)
        .any(|name| name == column);

    if !exists {
        conn.execute(
            &format!("ALTER TABLE {} ADD COLUMN {} {}", table, column, declaration),
            [],
        )?;
    }

    Ok(())
}

pub fn database_path() -> PathBuf {
    let home =
        std::env::var("HOME")
            .expect("HOME not set");

    let app_dir = PathBuf::from(home)
        .join("Library")
        .join("Application Support")
        .join("AstroTimeline");

    fs::create_dir_all(&app_dir)
        .expect("Failed to create app data directory");

    app_dir.join("astrotimeline.db")
}

pub fn initialize_database() -> Result<()> {
    let conn = Connection::open(database_path())?;

    conn.execute(
        "
    CREATE TABLE IF NOT EXISTS photos (
        id TEXT PRIMARY KEY,

        file_path TEXT NOT NULL,
        thumbnail_path TEXT,

        imported_at TEXT NOT NULL,

        capture_date TEXT,
        capture_date_source TEXT,

        target_name TEXT,
        target_source TEXT,

        location_name TEXT,
        location_source TEXT,

        description TEXT,

        metadata_status TEXT
    )
    ",
        [],
    )?;

    // Older databases lack these columns, and CREATE TABLE IF NOT EXISTS won't add them.
    for (column, declaration) in [
        ("notes", "TEXT"),
        ("exposure_seconds", "REAL"),
        ("exposure_count", "INTEGER"),
        ("equipment", "TEXT"),
        ("target_id", "TEXT"),
    ] {
        add_column_if_missing(&conn, "photos", column, declaration)?;
    }

    conn.execute(
        "
    CREATE TABLE IF NOT EXISTS targets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        description TEXT NOT NULL DEFAULT ''
    )
    ",
        [],
    )?;

    // Turn target names from before the targets table into linked targets.
    conn.execute_batch(
        "
    INSERT OR IGNORE INTO targets (id, name, description)
    SELECT lower(hex(randomblob(16))), TRIM(target_name), ''
    FROM photos
    WHERE target_id IS NULL AND TRIM(COALESCE(target_name, '')) <> ''
    GROUP BY LOWER(TRIM(target_name));

    UPDATE photos
    SET target_id = (
        SELECT id FROM targets
        WHERE name = TRIM(photos.target_name) COLLATE NOCASE
    )
    WHERE target_id IS NULL AND TRIM(COALESCE(target_name, '')) <> '';
    ",
    )?;

    conn.execute(
        "
    CREATE TABLE IF NOT EXISTS equipment_setups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        focal_length_mm REAL NOT NULL,
        aperture_mm REAL NOT NULL,
        camera_name TEXT NOT NULL,
        sensor_width_mm REAL NOT NULL,
        sensor_height_mm REAL NOT NULL
    )
    ",
        [],
    )?;

    conn.execute(
        "
    CREATE TABLE IF NOT EXISTS catalog_objects (
        name TEXT PRIMARY KEY,
        common_name TEXT NOT NULL,
        kind TEXT NOT NULL,
        constellation TEXT NOT NULL,
        ra_hours REAL NOT NULL,
        dec_degrees REAL NOT NULL,
        major_arcmin REAL NOT NULL,
        minor_arcmin REAL NOT NULL,
        magnitude REAL
    )
    ",
        [],
    )?;

    add_column_if_missing(
        &conn,
        "catalog_objects",
        "designations",
        "TEXT NOT NULL DEFAULT '[]'",
    )?;

    conn.execute(
        "
    CREATE TABLE IF NOT EXISTS custom_events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        description TEXT NOT NULL,
        has_time INTEGER NOT NULL
    )
    ",
        [],
    )?;

    conn.execute(
        "
    CREATE TABLE IF NOT EXISTS photo_events (
        photo_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        PRIMARY KEY (photo_id, event_id)
    )
    ",
        [],
    )?;

    conn.execute(
        "
    CREATE TABLE IF NOT EXISTS favorite_events (
        event_id TEXT PRIMARY KEY
    )
    ",
        [],
    )?;

    conn.execute(
        "
    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )
    ",
        [],
    )?;

    seed_default_equipment(&conn)?;

    for (column, declaration) in [
        ("ra_deg", "REAL"),
        ("dec_deg", "REAL"),
        ("field_deg", "REAL"),
        ("rotation_deg", "REAL"),
        ("group_id", "TEXT"),
        ("stage", "TEXT"),
    ] {
        add_column_if_missing(&conn, "photos", column, declaration)?;
    }

    add_column_if_missing(&conn, "targets", "goal_hours", "REAL")?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn existing_catalog_rows_gain_empty_designations_without_losing_data() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE catalog_objects (name TEXT PRIMARY KEY, common_name TEXT NOT NULL);
             INSERT INTO catalog_objects VALUES ('M42', 'Orion Nebula');",
        )
        .unwrap();

        for _ in 0..2 {
            add_column_if_missing(
                &conn,
                "catalog_objects",
                "designations",
                "TEXT NOT NULL DEFAULT '[]'",
            )
            .unwrap();
        }

        let row: (String, String, String) = conn
            .query_row(
                "SELECT name, common_name, designations FROM catalog_objects",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(row, ("M42".into(), "Orion Nebula".into(), "[]".into()));
    }
}

// Sensor sizes are the 1/2.8" and 1/1.2" sensors at 2.9 um pixels, using the telephoto camera.
const DEFAULT_SETUPS: [(&str, &str, f64, f64, &str, f64, f64); 4] = [
    ("seestar-s50", "Seestar S50", 250.0, 50.0, "Sony IMX462 (built in)", 5.568, 3.132),
    ("seestar-s30", "Seestar S30", 150.0, 30.0, "Sony IMX662 (built in)", 5.568, 3.132),
    ("seestar-s30-pro", "Seestar S30 Pro", 160.0, 30.0, "Sony IMX585 (built in)", 11.136, 6.264),
    ("seestar-s50-pro", "Seestar S50 Pro", 260.0, 50.0, "1/1.2\" 4K (built in)", 11.136, 6.264),
];

// Runs once, so setups deleted later stay deleted.
fn seed_default_equipment(conn: &Connection) -> Result<()> {
    let already_seeded: bool = conn.query_row(
        "SELECT COUNT(*) > 0 FROM settings WHERE key = 'default_equipment_seeded'",
        [],
        |row| row.get(0),
    )?;

    if already_seeded {
        return Ok(());
    }

    for (id, name, focal, aperture, camera, width, height) in DEFAULT_SETUPS {
        conn.execute(
            "
            INSERT OR IGNORE INTO equipment_setups
                (id, name, focal_length_mm, aperture_mm, camera_name, sensor_width_mm, sensor_height_mm)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ",
            rusqlite::params![id, name, focal, aperture, camera, width, height],
        )?;
    }

    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('default_equipment_seeded', '1')",
        [],
    )?;

    Ok(())
}
