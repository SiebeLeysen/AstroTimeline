use crate::database::{self, LATEST_VERSION};
use rusqlite::{Connection, DatabaseName, OpenFlags, params};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct MissingPhoto {
    pub id: String,
    pub file_path: String,
}

// VACUUM INTO writes a consistent copy even while the database is in use.
pub fn backup(conn: &Connection, dest: String) -> Result<(), String> {
    let dest_path = PathBuf::from(&dest);

    if dest_path.exists() {
        fs::remove_file(&dest_path).map_err(|e| e.to_string())?;
    }

    conn.execute("VACUUM INTO ?1", params![dest])
        .map_err(|e| e.to_string())?;

    Ok(())
}

// Copies the backup into the live connection (SQLite's backup API), then upgrades it,
// so backups from older versions come back with the current schema.
pub fn restore(conn: &mut Connection, source: String, keep_current_at: &Path) -> Result<(), String> {
    let check = Connection::open_with_flags(&source, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| e.to_string())?;

    check
        .query_row("SELECT COUNT(*) FROM photos", [], |row| row.get::<_, i64>(0))
        .map_err(|_| "That file is not an AstroTimeline backup.".to_string())?;

    let version: i64 = check
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;

    if version > LATEST_VERSION {
        return Err("That backup was made by a newer AstroTimeline. Update the app first.".to_string());
    }

    drop(check);

    // Keeps the current data recoverable if the restored file turns out to be wrong.
    if keep_current_at.exists() {
        fs::remove_file(keep_current_at).map_err(|e| e.to_string())?;
    }

    conn.execute("VACUUM INTO ?1", params![keep_current_at.to_string_lossy()])
        .map_err(|e| e.to_string())?;

    conn.restore(DatabaseName::Main, &source, None::<fn(rusqlite::backup::Progress)>)
        .map_err(|e| e.to_string())?;

    database::migrate(conn).map_err(|e| e.to_string())?;

    Ok(())
}

pub fn missing_photos(conn: &Connection) -> Result<Vec<MissingPhoto>, String> {
    let mut stmt = conn
        .prepare("SELECT id, file_path FROM photos")
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map([], |row| {
            Ok(MissingPhoto {
                id: row.get(0)?,
                file_path: row.get(1)?,
            })
        })
        .map_err(|e| e.to_string())?;

    Ok(rows
        .filter_map(Result::ok)
        .filter(|p| !Path::new(&p.file_path).exists())
        .collect())
}

fn index_folder(dir: &Path, depth: u32, found: &mut HashMap<String, PathBuf>) {
    if depth > 8 {
        return;
    }

    let Ok(entries) = fs::read_dir(dir) else { return };

    for entry in entries.flatten() {
        let path = entry.path();

        if path.is_dir() {
            index_folder(&path, depth + 1, found);
        } else if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            found.entry(name.to_lowercase()).or_insert(path);
        }
    }
}

// Matches missing photos to files of the same name under a folder.
pub fn relink(conn: &Connection, folder: String) -> Result<usize, String> {
    let missing = missing_photos(conn)?;

    if missing.is_empty() {
        return Ok(0);
    }

    let mut index = HashMap::new();

    index_folder(Path::new(&folder), 0, &mut index);

    let mut relinked = 0;

    for photo in missing {
        let Some(name) = Path::new(&photo.file_path).file_name().and_then(|n| n.to_str()) else {
            continue;
        };

        if let Some(path) = index.get(&name.to_lowercase()) {
            conn.execute(
                "UPDATE photos SET file_path = ?1 WHERE id = ?2",
                params![path.to_string_lossy(), photo.id],
            )
            .map_err(|e| e.to_string())?;

            relinked += 1;
        }
    }

    Ok(relinked)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::Db;

    #[test]
    fn restoring_an_old_backup_upgrades_it_and_keeps_the_current_data() {
        let dir = std::env::temp_dir().join(format!("astrotimeline-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let old_backup = dir.join("old.db");
        let kept = dir.join("before-restore.db");

        // A backup from before versioning: photos only, user_version 0.
        Connection::open(&old_backup)
            .unwrap()
            .execute_batch(
                "CREATE TABLE photos (id TEXT PRIMARY KEY, file_path TEXT NOT NULL, imported_at TEXT NOT NULL, target_name TEXT);
                 INSERT INTO photos VALUES ('old', '/old.jpg', '2023-01-01', 'M42');",
            )
            .unwrap();

        let db = Db::open_in_memory();
        db.lock()
            .execute("INSERT INTO photos (id, file_path, imported_at) VALUES ('current', '/new.jpg', 'now')", [])
            .unwrap();

        restore(&mut db.lock(), old_backup.to_string_lossy().into(), &kept).unwrap();

        let conn = db.lock();
        let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(version, LATEST_VERSION);
        let linked: String = conn
            .query_row("SELECT t.name FROM photos p JOIN targets t ON t.id = p.target_id WHERE p.id = 'old'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(linked, "M42");

        let previous = Connection::open(&kept).unwrap();
        let current: i64 = previous.query_row("SELECT COUNT(*) FROM photos WHERE id = 'current'", [], |r| r.get(0)).unwrap();
        assert_eq!(current, 1);

        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_file_that_is_not_a_backup_is_refused_without_touching_the_library() {
        let dir = std::env::temp_dir().join(format!("astrotimeline-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let other = dir.join("other.db");
        Connection::open(&other).unwrap().execute_batch("CREATE TABLE notes (x TEXT);").unwrap();

        let db = Db::open_in_memory();
        db.lock().execute("INSERT INTO photos (id, file_path, imported_at) VALUES ('p', '/p.jpg', 'now')", []).unwrap();

        assert!(restore(&mut db.lock(), other.to_string_lossy().into(), &dir.join("kept.db")).is_err());
        let count: i64 = db.lock().query_row("SELECT COUNT(*) FROM photos", [], |r| r.get(0)).unwrap();
        assert_eq!(count, 1);

        fs::remove_dir_all(&dir).unwrap();
    }
}
