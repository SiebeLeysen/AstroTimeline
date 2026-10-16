// src-tauri/src/image_service.rs

use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::time::UNIX_EPOCH;
use base64::{engine::general_purpose, Engine};

use crate::database::database_path;

// Resized copies are cached on disk, keyed by path, size, modification time and length.
fn thumbnail(path: &str, size: u32) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;

    let modified = meta
        .modified()
        .ok()
        .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let mut hasher = DefaultHasher::new();
    (path, size, modified, meta.len()).hash(&mut hasher);

    let dir = database_path()
        .parent()
        .map(|p| p.join("thumbnails"))
        .ok_or("No data directory")?;

    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let file = dir.join(format!("{:016x}.jpg", hasher.finish()));

    if !file.exists() {
        let img = image::open(path).map_err(|e| e.to_string())?;

        img.thumbnail(size, size)
            .to_rgb8()
            .save(&file)
            .map_err(|e| e.to_string())?;
    }

    let bytes = fs::read(&file).map_err(|e| e.to_string())?;

    Ok(general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
pub async fn load_thumbnail(path: String, size: u32) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || thumbnail(&path, size))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn write_binary_file(path: String, data: String) -> Result<(), String> {
    let bytes = general_purpose::STANDARD
        .decode(data)
        .map_err(|e| e.to_string())?;

    fs::write(path, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_image(path: String) -> Result<String, String> {
    let bytes =
        fs::read(path)
            .map_err(|e| e.to_string())?;

    Ok(
        general_purpose::STANDARD
            .encode(bytes)
    )
}