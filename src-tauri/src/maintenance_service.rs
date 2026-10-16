use crate::database::database_path;
use rusqlite::{Connection, params};
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct MissingPhoto {
    pub id: String,
    pub file_path: String,
}

fn open() -> Result<Connection, String> {
    Connection::open(database_path()).map_err(|e| e.to_string())
}

// VACUUM INTO writes a consistent copy even while the database is in use.
pub fn backup(dest: String) -> Result<(), String> {
    let dest_path = PathBuf::from(&dest);

    if dest_path.exists() {
        fs::remove_file(&dest_path).map_err(|e| e.to_string())?;
    }

    open()?
        .execute("VACUUM INTO ?1", params![dest])
        .map_err(|e| e.to_string())?;

    Ok(())
}

pub fn restore(source: String) -> Result<(), String> {
    let check = Connection::open(&source).map_err(|e| e.to_string())?;

    check
        .query_row("SELECT COUNT(*) FROM photos", [], |row| row.get::<_, i64>(0))
        .map_err(|_| "That file is not an AstroTimeline backup.".to_string())?;

    drop(check);

    let db = database_path();

    // Keeps the current data recoverable if the restored file turns out to be wrong.
    if db.exists() {
        fs::copy(&db, db.with_extension("db.before-restore")).map_err(|e| e.to_string())?;
    }

    fs::copy(&source, &db).map_err(|e| e.to_string())?;

    Ok(())
}

pub fn missing_photos() -> Result<Vec<MissingPhoto>, String> {
    let conn = open()?;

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
pub fn relink(folder: String) -> Result<usize, String> {
    let missing = missing_photos()?;

    if missing.is_empty() {
        return Ok(0);
    }

    let mut index = HashMap::new();

    index_folder(Path::new(&folder), 0, &mut index);

    let conn = open()?;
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
