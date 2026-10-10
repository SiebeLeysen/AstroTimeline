// src-tauri/src/image_service.rs

use std::fs;
use base64::{engine::general_purpose, Engine};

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