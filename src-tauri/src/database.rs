use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use rusqlite::{Connection, Result, Transaction, params};

use crate::gear_repository::same_name;

/// The one connection the app uses, shared through Tauri state.
/// Cloning is cheap and shares the same connection, so async commands can move it into blocking tasks.
#[derive(Clone)]
pub struct Db(Arc<Mutex<Connection>>);

impl Db {
    pub fn open(path: &Path) -> Result<Self, String> {
        let mut conn = Connection::open(path).map_err(|e| e.to_string())?;

        if pending_migrations(&conn).map_err(|e| e.to_string())? > 0 && has_user_tables(&conn).map_err(|e| e.to_string())? {
            backup_before_migration(&conn, path)?;
        }

        migrate(&mut conn).map_err(|e| e.to_string())?;
        configure(&conn).map_err(|e| e.to_string())?;

        Ok(Db(Arc::new(Mutex::new(conn))))
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Self {
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn).unwrap();
        configure(&conn).unwrap();
        Db(Arc::new(Mutex::new(conn)))
    }

    // A panic while the lock was held leaves the connection usable (open transactions roll back on drop).
    pub fn lock(&self) -> MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn configure(conn: &Connection) -> Result<()> {
    conn.pragma_update(None, "foreign_keys", true)?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    Ok(())
}

// The platform's per-user data folder: ~/Library/Application Support on macOS (where earlier
// releases already kept the library, so nothing moves), ~/.local/share on Linux, %APPDATA% on Windows.
// This is the same base folder Tauri's path resolver uses.
pub fn app_data_dir() -> Result<PathBuf, String> {
    let base = dirs::data_dir().ok_or("Could not find a data folder for this user")?;
    let dir = app_data_dir_in(&base);

    fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create the data folder {}: {}", dir.display(), e))?;

    Ok(dir)
}

fn app_data_dir_in(base: &Path) -> PathBuf {
    base.join("AstroTimeline")
}

pub fn database_path() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join("astrotimeline.db"))
}

// ---------------------------------------------------------------------------
// Migrations
//
// Each entry moves the schema up by one version, recorded in PRAGMA user_version.
// Never edit a migration that has shipped: add a new one at the end instead.
// ---------------------------------------------------------------------------

type Migration = fn(&Transaction) -> Result<()>;

const MIGRATIONS: &[Migration] = &[
    baseline_v1,
    foreign_keys_and_indexes_v2,
    gear_sessions_and_subs_v3,
    drop_astronomy_api_keys_v4,
    equipment_text_and_presets_v5,
];

pub const LATEST_VERSION: i64 = MIGRATIONS.len() as i64;

fn user_version(conn: &Connection) -> Result<i64> {
    conn.query_row("PRAGMA user_version", [], |row| row.get(0))
}

fn pending_migrations(conn: &Connection) -> Result<i64> {
    Ok((LATEST_VERSION - user_version(conn)?).max(0))
}

fn has_user_tables(conn: &Connection) -> Result<bool> {
    conn.query_row(
        "SELECT COUNT(*) > 0 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
        [],
        |row| row.get(0),
    )
}

// A copy of the database as it was, kept next to it, so a failed upgrade never costs data.
fn backup_before_migration(conn: &Connection, path: &Path) -> Result<(), String> {
    let version = user_version(conn).map_err(|e| e.to_string())?;
    let dest = path.with_extension(format!("db.pre-migration-v{}", version));

    if dest.exists() {
        fs::remove_file(&dest).map_err(|e| e.to_string())?;
    }

    conn.execute("VACUUM INTO ?1", params![dest.to_string_lossy()])
        .map_err(|e| format!("Could not back up the database before upgrading it: {}", e))?;

    Ok(())
}

pub fn migrate(conn: &mut Connection) -> Result<()> {
    let current = user_version(conn)?;

    if current > LATEST_VERSION {
        return Err(rusqlite::Error::SqliteFailure(
            rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_MISUSE),
            Some(format!(
                "This database was written by a newer AstroTimeline (schema v{}, this version knows v{}). Update the app.",
                current, LATEST_VERSION
            )),
        ));
    }

    if current == LATEST_VERSION {
        return Ok(());
    }

    // Table rebuilds need foreign key enforcement off; it cannot change inside a transaction.
    conn.pragma_update(None, "foreign_keys", false)?;

    let result = (|| {
        for (index, migration) in MIGRATIONS.iter().enumerate().skip(current as usize) {
            let version = index as i64 + 1;
            let tx = conn.transaction()?;

            migration(&tx)?;

            let violations: i64 =
                tx.query_row("SELECT COUNT(*) FROM pragma_foreign_key_check", [], |row| row.get(0))?;

            if violations > 0 {
                return Err(rusqlite::Error::SqliteFailure(
                    rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CONSTRAINT),
                    Some(format!("Migration to v{} left {} broken references", version, violations)),
                ));
            }

            tx.pragma_update(None, "user_version", version)?;
            tx.commit()?;
        }

        Ok(())
    })();

    conn.pragma_update(None, "foreign_keys", true)?;

    result
}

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

// v1: whatever an unversioned database looks like (any release before migrations), bring it to one known shape.
// This is the only place that may probe for columns; later migrations can rely on this shape.
fn baseline_v1(conn: &Transaction) -> Result<()> {
    conn.execute_batch(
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
    );

    CREATE TABLE IF NOT EXISTS targets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        description TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS equipment_setups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        focal_length_mm REAL NOT NULL,
        aperture_mm REAL NOT NULL,
        camera_name TEXT NOT NULL,
        sensor_width_mm REAL NOT NULL,
        sensor_height_mm REAL NOT NULL
    );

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
    );

    CREATE TABLE IF NOT EXISTS custom_events (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        description TEXT NOT NULL,
        has_time INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS photo_events (
        photo_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        PRIMARY KEY (photo_id, event_id)
    );

    CREATE TABLE IF NOT EXISTS favorite_events (
        event_id TEXT PRIMARY KEY
    );

    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS planned_sessions (
        id TEXT PRIMARY KEY,
        night TEXT NOT NULL,
        target_name TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS session_notes (
        night TEXT PRIMARY KEY,
        notes TEXT NOT NULL DEFAULT '',
        rating INTEGER NOT NULL DEFAULT 0
    );
    ",
    )?;

    for (column, declaration) in [
        ("thumbnail_path", "TEXT"),
        ("capture_date", "TEXT"),
        ("capture_date_source", "TEXT"),
        ("target_name", "TEXT"),
        ("target_source", "TEXT"),
        ("location_name", "TEXT"),
        ("location_source", "TEXT"),
        ("description", "TEXT"),
        ("metadata_status", "TEXT"),
        ("notes", "TEXT"),
        ("exposure_seconds", "REAL"),
        ("exposure_count", "INTEGER"),
        ("equipment", "TEXT"),
        ("target_id", "TEXT"),
        ("ra_deg", "REAL"),
        ("dec_deg", "REAL"),
        ("field_deg", "REAL"),
        ("rotation_deg", "REAL"),
        ("group_id", "TEXT"),
        ("stage", "TEXT"),
    ] {
        add_column_if_missing(conn, "photos", column, declaration)?;
    }

    add_column_if_missing(conn, "targets", "goal_hours", "REAL")?;
    add_column_if_missing(conn, "catalog_objects", "designations", "TEXT NOT NULL DEFAULT '[]'")?;

    link_target_names(conn)?;
    seed_default_equipment(conn)?;

    Ok(())
}

// Turns free-text target names (from before the targets table, or left dangling) into linked targets.
fn link_target_names(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "
    UPDATE photos SET target_id = NULL
    WHERE target_id IS NOT NULL AND target_id NOT IN (SELECT id FROM targets);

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
    )
}

// v2: SQLite cannot add a foreign key to an existing table, so photos and photo_events are rebuilt
// (https://www.sqlite.org/lang_altertable.html#otheralter). Every column and row is copied.
fn foreign_keys_and_indexes_v2(conn: &Transaction) -> Result<()> {
    // Repair what the new constraints would reject, before they exist.
    link_target_names(conn)?;

    // Tags of photos that were deleted earlier (deleting a photo never removed its tags).
    conn.execute("DELETE FROM photo_events WHERE photo_id NOT IN (SELECT id FROM photos)", [])?;

    conn.execute_batch(
        "
    CREATE TABLE photos_new (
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
        metadata_status TEXT,
        notes TEXT,
        exposure_seconds REAL,
        exposure_count INTEGER,
        equipment TEXT,
        target_id TEXT REFERENCES targets(id) ON DELETE SET NULL,
        ra_deg REAL,
        dec_deg REAL,
        field_deg REAL,
        rotation_deg REAL,
        group_id TEXT,
        stage TEXT
    );

    INSERT INTO photos_new (
        id, file_path, thumbnail_path, imported_at, capture_date, capture_date_source,
        target_name, target_source, location_name, location_source, description, metadata_status,
        notes, exposure_seconds, exposure_count, equipment, target_id,
        ra_deg, dec_deg, field_deg, rotation_deg, group_id, stage
    )
    SELECT
        id, file_path, thumbnail_path, imported_at, capture_date, capture_date_source,
        target_name, target_source, location_name, location_source, description, metadata_status,
        notes, exposure_seconds, exposure_count, equipment, target_id,
        ra_deg, dec_deg, field_deg, rotation_deg, group_id, stage
    FROM photos;

    DROP TABLE photos;
    ALTER TABLE photos_new RENAME TO photos;

    CREATE TABLE photo_events_new (
        photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        event_id TEXT NOT NULL,
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        PRIMARY KEY (photo_id, event_id)
    );

    INSERT INTO photo_events_new (photo_id, event_id, title, date)
    SELECT photo_id, event_id, title, date FROM photo_events;

    DROP TABLE photo_events;
    ALTER TABLE photo_events_new RENAME TO photo_events;

    CREATE INDEX idx_photos_target_id ON photos(target_id);
    CREATE INDEX idx_photos_capture_date ON photos(capture_date);
    CREATE INDEX idx_photos_group_id ON photos(group_id);
    CREATE INDEX idx_photos_file_path ON photos(file_path);
    CREATE INDEX idx_photo_events_event_id ON photo_events(event_id);
    CREATE INDEX idx_custom_events_date ON custom_events(date);
    CREATE INDEX idx_planned_sessions_night ON planned_sessions(night);
    ",
    )
}

// v3: one gear inventory, sessions as stored records, and subframes read from FITS/XISF headers.
// Session notes and ratings move into sessions; each equipment setup gets its telescope and camera as gear.
fn gear_sessions_and_subs_v3(conn: &Transaction) -> Result<()> {
    conn.execute_batch(
        "
    CREATE TABLE gear (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('telescope', 'camera', 'mount', 'filter', 'accessory')),
        name TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        focal_length_mm REAL,
        aperture_mm REAL,
        sensor_width_mm REAL,
        sensor_height_mm REAL,
        pixel_size_um REAL,
        -- Other spellings of this item in file headers, as a JSON list.
        header_names TEXT NOT NULL DEFAULT '[]',
        retired INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE (kind, name COLLATE NOCASE)
    );

    ALTER TABLE equipment_setups ADD COLUMN telescope_id TEXT REFERENCES gear(id) ON DELETE SET NULL;
    ALTER TABLE equipment_setups ADD COLUMN camera_id TEXT REFERENCES gear(id) ON DELETE SET NULL;

    CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        night TEXT NOT NULL UNIQUE,
        location_name TEXT NOT NULL DEFAULT '',
        latitude REAL,
        longitude REAL,
        notes TEXT NOT NULL DEFAULT '',
        seeing INTEGER NOT NULL DEFAULT 0 CHECK (seeing BETWEEN 0 AND 5),
        rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
        final_photo_id TEXT REFERENCES photos(id) ON DELETE SET NULL,
        weather TEXT,
        created_at TEXT NOT NULL
    );

    INSERT INTO sessions (id, night, notes, rating, created_at)
    SELECT lower(hex(randomblob(16))), night, notes, MIN(MAX(rating, 0), 5), datetime('now')
    FROM session_notes;

    DROP TABLE session_notes;

    CREATE TABLE session_gear (
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        gear_id TEXT NOT NULL REFERENCES gear(id) ON DELETE CASCADE,
        PRIMARY KEY (session_id, gear_id)
    );

    CREATE TABLE photo_gear (
        photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        gear_id TEXT NOT NULL REFERENCES gear(id) ON DELETE CASCADE,
        PRIMARY KEY (photo_id, gear_id)
    );

    CREATE TABLE subs (
        id TEXT PRIMARY KEY,
        file_path TEXT NOT NULL UNIQUE,
        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
        format TEXT NOT NULL,
        frame_type TEXT NOT NULL DEFAULT 'light',
        captured_at TEXT,
        exposure_seconds REAL,
        filter_name TEXT,
        filter_id TEXT REFERENCES gear(id) ON DELETE SET NULL,
        telescope_id TEXT REFERENCES gear(id) ON DELETE SET NULL,
        camera_id TEXT REFERENCES gear(id) ON DELETE SET NULL,
        gain REAL,
        offset REAL,
        sensor_temp_c REAL,
        binning INTEGER,
        object_name TEXT,
        target_id TEXT REFERENCES targets(id) ON DELETE SET NULL,
        ra_deg REAL,
        dec_deg REAL,
        width INTEGER,
        height INTEGER,
        imported_at TEXT NOT NULL
    );

    CREATE INDEX idx_subs_session_id ON subs(session_id);
    CREATE INDEX idx_subs_target_id ON subs(target_id);
    CREATE INDEX idx_subs_filter_id ON subs(filter_id);
    CREATE INDEX idx_session_gear_gear_id ON session_gear(gear_id);
    CREATE INDEX idx_photo_gear_gear_id ON photo_gear(gear_id);
    ",
    )?;

    // Each setup's telescope and camera become gear, shared between setups with the same names.
    let setups: Vec<(String, String, f64, f64, String, f64, f64)> = {
        let mut stmt = conn.prepare(
            "SELECT id, name, focal_length_mm, aperture_mm, camera_name, sensor_width_mm, sensor_height_mm FROM equipment_setups",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)))?;
        rows.collect::<Result<_>>()?
    };

    for (id, name, focal, aperture, camera, width, height) in setups {
        let telescope_id = upsert_gear(conn, "telescope", &name, |g| {
            g.execute(
                "UPDATE gear SET focal_length_mm = COALESCE(focal_length_mm, ?2), aperture_mm = COALESCE(aperture_mm, NULLIF(?3, 0)) WHERE id = ?1",
                params![g_id(g, "telescope", &name)?, focal, aperture],
            )
            .map(|_| ())
        })?;

        let camera_id = if camera.trim().is_empty() {
            None
        } else {
            Some(upsert_gear(conn, "camera", &camera, |g| {
                g.execute(
                    "UPDATE gear SET sensor_width_mm = COALESCE(sensor_width_mm, ?2), sensor_height_mm = COALESCE(sensor_height_mm, ?3) WHERE id = ?1",
                    params![g_id(g, "camera", &camera)?, width, height],
                )
                .map(|_| ())
            })?)
        };

        conn.execute(
            "UPDATE equipment_setups SET telescope_id = ?2, camera_id = ?3 WHERE id = ?1",
            params![id, telescope_id, camera_id],
        )?;
    }

    Ok(())
}

fn g_id(conn: &Connection, kind: &str, name: &str) -> Result<String> {
    conn.query_row(
        "SELECT id FROM gear WHERE kind = ?1 AND name = ?2 COLLATE NOCASE",
        params![kind, name.trim()],
        |r| r.get(0),
    )
}

// Finds gear by kind and name, creating it if needed, then lets the caller fill in empty fields.
fn upsert_gear(conn: &Connection, kind: &str, name: &str, fill: impl Fn(&Connection) -> Result<()>) -> Result<String> {
    conn.execute(
        "INSERT OR IGNORE INTO gear (id, kind, name, created_at) VALUES (lower(hex(randomblob(16))), ?1, ?2, datetime('now'))",
        params![kind, name.trim()],
    )?;
    fill(conn)?;
    g_id(conn, kind, name)
}

// Eclipses are now computed locally, so the AstronomyAPI credentials have no use left.
fn drop_astronomy_api_keys_v4(conn: &Transaction) -> Result<()> {
    conn.execute(
        "DELETE FROM settings WHERE key IN ('astronomy_api_id', 'astronomy_api_secret')",
        [],
    )?;
    Ok(())
}

// v5: free-text equipment gives way to the gear inventory, and the Seestar presets, which v3 also
// listed as the person's own gear, leave the inventory unless they are in use.
fn equipment_text_and_presets_v5(conn: &Transaction) -> Result<()> {
    link_equipment_text(conn)?;
    remove_unused_preset_gear(conn)
}

// Links photos to the gear their equipment text names. The text is cleared only when every part of
// it matched; otherwise all of it stays on the photo, so nothing typed is lost.
fn link_equipment_text(conn: &Connection) -> Result<()> {
    let gear: Vec<(String, String, Vec<String>)> = {
        let mut stmt = conn.prepare("SELECT id, name, header_names FROM gear")?;
        let rows = stmt.query_map([], |r| {
            Ok((r.get(0)?, r.get(1)?, serde_json::from_str(&r.get::<_, String>(2)?).unwrap_or_default()))
        })?;
        rows.collect::<Result<_>>()?
    };
    let photos: Vec<(String, String)> = {
        let mut stmt = conn.prepare("SELECT id, equipment FROM photos WHERE TRIM(COALESCE(equipment, '')) <> ''")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<Result<_>>()?
    };

    for (photo_id, text) in photos {
        let mut all_matched = true;

        for part in text.split([',', ';', '+', '|', '\n', '\u{b7}']).map(str::trim).filter(|p| !p.is_empty()) {
            let mut matched = false;

            for (gear_id, name, aliases) in &gear {
                if same_name(name, part) || aliases.iter().any(|a| same_name(a, part)) {
                    matched = true;
                    conn.execute(
                        "INSERT OR IGNORE INTO photo_gear (photo_id, gear_id) VALUES (?1, ?2)",
                        params![photo_id, gear_id],
                    )?;
                }
            }

            all_matched &= matched;
        }

        if all_matched {
            conn.execute("UPDATE photos SET equipment = NULL WHERE id = ?1", [&photo_id])?;
        }
    }

    Ok(())
}

// A preset stays when it is linked to a photo, session, sub or a setup of the person's own, or was edited.
fn remove_unused_preset_gear(conn: &Connection) -> Result<()> {
    for (_, scope, focal, aperture, camera, width, height) in DEFAULT_SETUPS {
        for (kind, name, specs) in [
            ("telescope", scope, [Some(focal), Some(aperture), None, None]),
            ("camera", camera, [None, None, Some(width), Some(height)]),
        ] {
            conn.execute(
                "
                DELETE FROM gear
                WHERE kind = ?1 AND name = ?2
                  AND focal_length_mm IS ?3 AND aperture_mm IS ?4
                  AND sensor_width_mm IS ?5 AND sensor_height_mm IS ?6
                  AND pixel_size_um IS NULL AND notes = '' AND header_names = '[]' AND retired = 0
                  AND id NOT IN (SELECT gear_id FROM photo_gear)
                  AND id NOT IN (SELECT gear_id FROM session_gear)
                  AND NOT EXISTS (SELECT 1 FROM subs WHERE gear.id IN (filter_id, telescope_id, camera_id))
                  AND NOT EXISTS (
                      SELECT 1 FROM equipment_setups s
                      WHERE gear.id IN (s.telescope_id, s.camera_id) AND s.id NOT IN (?7, ?8, ?9, ?10)
                  )
                ",
                params![
                    kind, name, specs[0], specs[1], specs[2], specs[3],
                    DEFAULT_SETUPS[0].0, DEFAULT_SETUPS[1].0, DEFAULT_SETUPS[2].0, DEFAULT_SETUPS[3].0
                ],
            )?;
        }
    }

    // Foreign keys are off during migrations, so the presets' links are cleared here.
    conn.execute_batch(
        "
        UPDATE equipment_setups SET telescope_id = NULL WHERE telescope_id NOT IN (SELECT id FROM gear);
        UPDATE equipment_setups SET camera_id = NULL WHERE camera_id NOT IN (SELECT id FROM gear);
        ",
    )
}

/// Focal length, aperture, sensor width and sensor height of a built-in preset, by gear name.
pub fn preset_specs(kind: &str, name: &str) -> (Option<f64>, Option<f64>, Option<f64>, Option<f64>) {
    for (_, scope, focal, aperture, camera, width, height) in DEFAULT_SETUPS {
        if kind == "telescope" && same_name(scope, name) {
            return (Some(focal), Some(aperture), None, None);
        }
        if kind == "camera" && same_name(camera, name) {
            return (None, None, Some(width), Some(height));
        }
    }

    (None, None, None, None)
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
            params![id, name, focal, aperture, camera, width, height],
        )?;
    }

    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('default_equipment_seeded', '1')",
        [],
    )?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn migrated() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        migrate(&mut conn).unwrap();
        conn.pragma_update(None, "foreign_keys", true).unwrap();
        conn
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |row| row.get(0)).unwrap()
    }

    fn foreign_keys(conn: &Connection, table: &str) -> Vec<(String, String, String)> {
        let mut stmt = conn
            .prepare(&format!("SELECT \"from\", \"table\", on_delete FROM pragma_foreign_key_list('{}')", table))
            .unwrap();
        stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect()
    }

    #[test]
    fn fresh_database_reaches_latest_version_with_constraints_and_indexes() {
        let conn = migrated();

        assert_eq!(user_version(&conn).unwrap(), LATEST_VERSION);
        assert_eq!(
            foreign_keys(&conn, "photos"),
            [("target_id".to_string(), "targets".to_string(), "SET NULL".to_string())]
        );
        assert_eq!(
            foreign_keys(&conn, "photo_events"),
            [("photo_id".to_string(), "photos".to_string(), "CASCADE".to_string())]
        );
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'"),
            12
        );
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM equipment_setups"), 4);
        // The presets are for the planner only; a new inventory holds no gear the person never added.
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM gear"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM equipment_setups WHERE telescope_id IS NOT NULL OR camera_id IS NOT NULL"), 0);
    }

    // A library as v1.0.5 left it.
    fn library_at_v4() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        let tx = conn.transaction().unwrap();
        for migration in &MIGRATIONS[..4] {
            migration(&tx).unwrap();
        }
        tx.pragma_update(None, "user_version", 4).unwrap();
        tx.commit().unwrap();
        conn
    }

    #[test]
    fn v5_keeps_preset_gear_that_is_used_or_edited() {
        let mut conn = library_at_v4();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM gear"), 8);
        conn.execute_batch(
            "
            INSERT INTO sessions (id, night, created_at) VALUES ('n1', '2026-01-01', 'now');
            INSERT INTO subs (id, file_path, session_id, format, camera_id, imported_at)
                SELECT 'sub1', '/a.fit', 'n1', 'fits', id, 'now' FROM gear WHERE name = 'Sony IMX462 (built in)';
            INSERT INTO session_gear SELECT 'n1', id FROM gear WHERE name = 'Seestar S50';
            UPDATE gear SET notes = 'Borrowed' WHERE name = 'Seestar S30';
            ",
        )
        .unwrap();

        migrate(&mut conn).unwrap();

        let mut stmt = conn.prepare("SELECT name FROM gear ORDER BY name").unwrap();
        let names: Vec<String> = stmt.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        assert_eq!(names, ["Seestar S30", "Seestar S50", "Sony IMX462 (built in)"]);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM equipment_setups"), 4);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM session_gear"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pragma_foreign_key_check"), 0);
    }

    #[test]
    fn v5_links_equipment_text_to_gear_and_keeps_what_it_cannot_match() {
        let mut conn = library_at_v4();
        conn.execute_batch(
            "
            INSERT INTO gear (id, kind, name, header_names, created_at) VALUES
                ('g1', 'telescope', 'RedCat 51', '[]', 'now'),
                ('g2', 'camera', 'ASI2600MC', '[\"ZWO ASI2600MC Pro\"]', 'now');
            INSERT INTO photos (id, file_path, imported_at, equipment) VALUES
                ('all', '/a.jpg', 'now', 'redcat51 \u{b7} ZWO ASI2600MC PRO'),
                ('some', '/b.jpg', 'now', 'RedCat 51, borrowed mount'),
                ('none', '/c.jpg', 'now', 'Canon EOS 6D'),
                ('empty', '/d.jpg', 'now', '');
            ",
        )
        .unwrap();

        migrate(&mut conn).unwrap();

        let note = |id: &str| -> Option<String> {
            conn.query_row("SELECT equipment FROM photos WHERE id = ?1", [id], |r| r.get(0)).unwrap()
        };
        assert_eq!(note("all"), None);
        assert_eq!(note("some").as_deref(), Some("RedCat 51, borrowed mount"));
        assert_eq!(note("none").as_deref(), Some("Canon EOS 6D"));
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM photo_gear WHERE photo_id = 'all'"), 2);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM photo_gear WHERE photo_id = 'some' AND gear_id = 'g1'"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM photo_gear"), 3);
    }

    #[test]
    fn migrating_twice_changes_nothing() {
        let mut conn = migrated();
        conn.execute("DELETE FROM equipment_setups", []).unwrap();

        migrate(&mut conn).unwrap();

        assert_eq!(user_version(&conn).unwrap(), LATEST_VERSION);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM equipment_setups"), 0);
    }

    // The shape of a database from an early release: no versioning, few photo columns,
    // free-text target names, and leftovers that would break the new constraints.
    #[test]
    fn legacy_database_keeps_its_data_and_gets_repaired() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "
            CREATE TABLE photos (
                id TEXT PRIMARY KEY, file_path TEXT NOT NULL, thumbnail_path TEXT,
                imported_at TEXT NOT NULL, capture_date TEXT, capture_date_source TEXT,
                target_name TEXT, target_source TEXT, location_name TEXT, location_source TEXT,
                description TEXT, metadata_status TEXT, notes TEXT, target_id TEXT
            );
            CREATE TABLE targets (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, description TEXT NOT NULL DEFAULT '');
            CREATE TABLE photo_events (photo_id TEXT NOT NULL, event_id TEXT NOT NULL, title TEXT NOT NULL, date TEXT NOT NULL, PRIMARY KEY (photo_id, event_id));
            CREATE TABLE catalog_objects (name TEXT PRIMARY KEY, common_name TEXT NOT NULL, kind TEXT NOT NULL, constellation TEXT NOT NULL, ra_hours REAL NOT NULL, dec_degrees REAL NOT NULL, major_arcmin REAL NOT NULL, minor_arcmin REAL NOT NULL, magnitude REAL);
            CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

            INSERT INTO settings VALUES ('default_equipment_seeded', '1'), ('latitude', '51.2');
            INSERT INTO catalog_objects VALUES ('M42', 'Orion Nebula', 'Neb', 'Ori', 5.58, -5.39, 90, 60, 4.0);
            INSERT INTO targets VALUES ('t-m31', 'M31', 'Andromeda');

            INSERT INTO photos (id, file_path, imported_at, capture_date, target_name, notes, target_id) VALUES
                ('p1', '/img/m31.jpg', '2024-01-01', '2023-12-30', 'M31', 'first light', 't-m31'),
                ('p2', '/img/orion.jpg', '2024-01-02', '2023-12-31', ' Orion Nebula ', NULL, NULL),
                ('p3', '/img/lost.jpg', '2024-01-03', NULL, 'Pleiades', NULL, 'deleted-target'),
                ('p4', '/img/none.jpg', '2024-01-04', NULL, NULL, NULL, NULL);

            INSERT INTO photo_events VALUES
                ('p1', 'eclipse-1', 'Eclipse', '2024-04-08'),
                ('gone', 'eclipse-1', 'Eclipse', '2024-04-08');
            ",
        )
        .unwrap();

        migrate(&mut conn).unwrap();
        conn.pragma_update(None, "foreign_keys", true).unwrap();

        assert_eq!(user_version(&conn).unwrap(), LATEST_VERSION);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM photos"), 4);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pragma_foreign_key_check"), 0);

        // Existing values survive the rebuild.
        let p1: (String, String, Option<String>, String) = conn
            .query_row(
                "SELECT file_path, capture_date, notes, target_id FROM photos WHERE id = 'p1'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();
        assert_eq!(p1, ("/img/m31.jpg".into(), "2023-12-30".into(), Some("first light".into()), "t-m31".into()));

        // Free-text and dangling target names become linked targets.
        let linked = |id: &str| -> String {
            conn.query_row(
                "SELECT t.name FROM photos p JOIN targets t ON t.id = p.target_id WHERE p.id = ?1",
                [id],
                |row| row.get(0),
            )
            .unwrap()
        };
        assert_eq!(linked("p2"), "Orion Nebula");
        assert_eq!(linked("p3"), "Pleiades");
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM photos WHERE id = 'p4' AND target_id IS NULL"), 1);

        // Only the tag of a photo that no longer exists is dropped.
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM photo_events"), 1);

        // Settings and catalogue are untouched; the setups seed does not re-run.
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM settings WHERE key = 'latitude' AND value = '51.2'"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM catalog_objects WHERE designations = '[]'"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM equipment_setups"), 0);
    }

    // A library at v2 with session notes and setups that share a camera.
    #[test]
    fn v2_library_moves_notes_into_sessions_and_setups_into_gear() {
        let mut conn = Connection::open_in_memory().unwrap();
        {
            let tx = conn.transaction().unwrap();
            baseline_v1(&tx).unwrap();
            foreign_keys_and_indexes_v2(&tx).unwrap();
            tx.pragma_update(None, "user_version", 2).unwrap();
            tx.commit().unwrap();
        }
        conn.execute_batch(
            "
            DELETE FROM equipment_setups;
            INSERT INTO equipment_setups VALUES ('s1', 'RedCat 51', 250, 51, 'ASI2600MM', 23.5, 15.7);
            INSERT INTO equipment_setups VALUES ('s2', 'Esprit 100', 550, 100, 'asi2600mm', 23.5, 15.7);
            INSERT INTO equipment_setups VALUES ('s3', 'Lens', 135, 0, '', 23.5, 15.7);
            INSERT INTO session_notes VALUES ('2024-03-01', 'Good seeing', 4);
            INSERT INTO session_notes VALUES ('2024-03-02', '', 7);
            ",
        )
        .unwrap();

        migrate(&mut conn).unwrap();

        assert_eq!(user_version(&conn).unwrap(), LATEST_VERSION);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM sqlite_master WHERE name = 'session_notes'"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM sessions WHERE night = '2024-03-01' AND notes = 'Good seeing' AND rating = 4"), 1);
        // An out-of-range rating is clamped rather than lost.
        assert_eq!(count(&conn, "SELECT rating FROM sessions WHERE night = '2024-03-02'"), 5);

        // Two setups with the same camera share one camera; a setup with no camera gets none.
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM gear WHERE kind = 'camera'"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(DISTINCT camera_id) FROM equipment_setups WHERE id IN ('s1', 's2')"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM equipment_setups WHERE id = 's3' AND camera_id IS NULL"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM gear WHERE kind = 'telescope' AND name = 'Lens' AND aperture_mm IS NULL"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pragma_foreign_key_check"), 0);
    }

    #[test]
    fn deleting_rows_keeps_references_consistent() {
        let conn = migrated();
        conn.execute_batch(
            "
            INSERT INTO targets (id, name) VALUES ('t1', 'M42');
            INSERT INTO photos (id, file_path, imported_at, target_id) VALUES ('p1', '/a.jpg', 'now', 't1');
            INSERT INTO photo_events VALUES ('p1', 'e1', 'Event', '2024-01-01');
            ",
        )
        .unwrap();

        conn.execute("DELETE FROM targets WHERE id = 't1'", []).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM photos WHERE target_id IS NULL"), 1);

        conn.execute("DELETE FROM photos WHERE id = 'p1'", []).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM photo_events"), 0);

        let orphan = conn.execute(
            "INSERT INTO photo_events VALUES ('missing', 'e1', 'Event', '2024-01-01')",
            [],
        );
        assert!(orphan.is_err());
    }

    #[test]
    fn database_from_a_newer_version_is_refused() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "user_version", LATEST_VERSION + 1).unwrap();

        assert!(migrate(&mut conn).is_err());
    }

    #[test]
    fn a_failing_migration_leaves_the_database_as_it_was() {
        let mut conn = Connection::open_in_memory().unwrap();
        // A NULL file_path passes v1 but breaks the NOT NULL rule of the v2 rebuild.
        conn.execute_batch(
            "CREATE TABLE photos (id TEXT PRIMARY KEY, file_path TEXT, imported_at TEXT NOT NULL);
             INSERT INTO photos VALUES ('p1', NULL, 'now');",
        )
        .unwrap();

        assert!(migrate(&mut conn).is_err());
        assert_eq!(user_version(&conn).unwrap(), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM photos WHERE id = 'p1'"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM sqlite_master WHERE name = 'photos_new'"), 0);
    }

    // Checks the migrations against a real library without touching it:
    // ASTROTIMELINE_DB_COPY=/path/to/copy.db cargo test real_database -- --ignored
    #[test]
    #[ignore]
    fn real_database_copy_migrates_without_losing_rows() {
        let path = std::env::var("ASTROTIMELINE_DB_COPY").expect("set ASTROTIMELINE_DB_COPY");
        let mut conn = Connection::open(&path).unwrap();
        let tables = ["photos", "targets", "equipment_setups", "custom_events", "favorite_events", "settings"];
        let from = user_version(&conn).unwrap();
        let before: Vec<i64> = tables.iter().map(|t| count(&conn, &format!("SELECT COUNT(*) FROM {}", t))).collect();

        migrate(&mut conn).unwrap();

        let after: Vec<i64> = tables.iter().map(|t| count(&conn, &format!("SELECT COUNT(*) FROM {}", t))).collect();
        println!("schema v{} -> v{}; rows per table {:?}: {:?} -> {:?}", from, user_version(&conn).unwrap(), tables, before, after);
        assert_eq!(before[0], after[0]);
        assert!(after[1] >= before[1]);
        assert_eq!(&before[2..], &after[2..]);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pragma_foreign_key_check"), 0);
    }

    #[test]
    fn data_folder_on_macos_is_the_one_earlier_releases_used() {
        let home = PathBuf::from("/Users/someone");
        let base = home.join("Library").join("Application Support");

        assert_eq!(app_data_dir_in(&base), home.join("Library/Application Support/AstroTimeline"));

        #[cfg(target_os = "macos")]
        assert_eq!(dirs::data_dir(), dirs::home_dir().map(|h| h.join("Library/Application Support")));
    }

    #[test]
    fn open_backs_up_an_existing_database_before_upgrading() {
        let dir = std::env::temp_dir().join(format!("astrotimeline-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("astrotimeline.db");

        Connection::open(&path)
            .unwrap()
            .execute_batch("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); INSERT INTO settings VALUES ('k', 'v');")
            .unwrap();

        Db::open(&path).unwrap();

        let backup = Connection::open(dir.join("astrotimeline.db.pre-migration-v0")).unwrap();
        assert_eq!(count(&backup, "SELECT COUNT(*) FROM settings WHERE key = 'k'"), 1);
        assert_eq!(user_version(&backup).unwrap(), 0);

        fs::remove_dir_all(&dir).unwrap();
    }
}
