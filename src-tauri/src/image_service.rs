// src-tauri/src/image_service.rs

use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use base64::{engine::general_purpose, Engine};

use crate::database::{app_data_dir, Db};
use crate::photo_repository;

pub const IMAGE_EXTENSIONS: [&str; 5] = ["jpg", "jpeg", "png", "tif", "tiff"];

pub fn is_image_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| IMAGE_EXTENSIONS.contains(&e.to_lowercase().as_str()))
        .unwrap_or(false)
}

// The page may only read image files that are in the library, so a script that got into the
// page cannot read anything else on disk through these commands.
fn ensure_library_image(db: &Db, path: &str) -> Result<(), String> {
    if !is_image_path(Path::new(path)) {
        return Err("Only image files can be opened".into());
    }

    let known = photo_repository::has_file_path(&db.lock(), path).map_err(|e| e.to_string())?;

    if !known {
        return Err("That image is not in the library".into());
    }

    Ok(())
}

// Resized copies are cached on disk, keyed by path, size, modification time and length.
fn thumbnail(path: &str, size: u32) -> Result<String, String> {
    let dir = app_data_dir()?.join("thumbnails");

    thumbnail_in_dir(path, size, &dir)
}

fn thumbnail_file(dir: &Path, path: &str, size: u32, modified: u64, length: u64) -> PathBuf {
    let mut hasher = DefaultHasher::new();
    (path, size, modified, length).hash(&mut hasher);
    dir.join(format!("{:016x}.jpg", hasher.finish()))
}

fn thumbnail_in_dir(path: &str, size: u32, dir: &Path) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;

    let modified = meta
        .modified()
        .ok()
        .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let file = thumbnail_file(dir, path, size, modified, meta.len());

    if !file.exists() {
        let mut cached = None;
        for larger in [480, 800, 1000].into_iter().filter(|larger| *larger > size) {
            let candidate = thumbnail_file(dir, path, larger, modified, meta.len());
            if candidate.exists() {
                match image::open(&candidate) {
                    Ok(image) => {
                        cached = Some(image);
                        break;
                    }
                    Err(error) => eprintln!("Could not reuse cached thumbnail {}: {error}", candidate.display()),
                }
            }
        }
        let img = match cached {
            Some(image) => image,
            None => image::open(path).map_err(|e| e.to_string())?,
        };

        img.thumbnail(size, size)
            .to_rgb8()
            .save(&file)
            .map_err(|e| e.to_string())?;
    }

    let bytes = fs::read(&file).map_err(|e| e.to_string())?;

    Ok(general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
pub async fn load_thumbnail(db: tauri::State<'_, Db>, path: String, size: u32) -> Result<String, String> {
    if !(16..=2048).contains(&size) {
        return Err("Thumbnail size must be between 16 and 2048 pixels".into());
    }

    ensure_library_image(db.inner(), &path)?;

    tauri::async_runtime::spawn_blocking(move || thumbnail(&path, size))
        .await
        .map_err(|e| e.to_string())?
}

fn export_image(path: &str, size: u32) -> Result<String, String> {
    if !(1..=4096).contains(&size) {
        return Err("Export image size must be between 1 and 4096 pixels".into());
    }

    let img = image::open(path).map_err(|e| format!("Cannot open {path}: {e}"))?;
    let mut bytes = Cursor::new(Vec::new());
    let img = if img.width() > size || img.height() > size {
        img.resize(size, size, image::imageops::FilterType::Lanczos3)
    } else {
        img
    };

    img.write_to(&mut bytes, image::ImageFormat::Png)
        .map_err(|e| format!("Cannot encode {path}: {e}"))?;

    Ok(general_purpose::STANDARD.encode(bytes.into_inner()))
}

#[tauri::command]
pub async fn load_export_image(db: tauri::State<'_, Db>, path: String, size: u32) -> Result<String, String> {
    ensure_library_image(db.inner(), &path)?;

    tauri::async_runtime::spawn_blocking(move || export_image(&path, size))
        .await
        .map_err(|e| e.to_string())?
}

fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '_' })
        .collect();
    let cleaned = cleaned.trim_matches('.').to_string();

    if cleaned.is_empty() { "AstroTimeline.png".into() } else { cleaned }
}

fn decode_png(data: &str) -> Result<Vec<u8>, String> {
    let bytes = general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;

    if image::guess_format(&bytes).ok() != Some(image::ImageFormat::Png) {
        return Err("Only PNG images can be saved".into());
    }

    Ok(bytes)
}

// The save dialog runs here, not in the page, so the page can only write where the person chose.
#[tauri::command]
pub async fn save_png(app: tauri::AppHandle, data: String, file_name: String) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;

    let bytes = decode_png(&data)?;
    let file_name = safe_file_name(&file_name);

    tauri::async_runtime::spawn_blocking(move || {
        let Some(picked) = app
            .dialog()
            .file()
            .set_file_name(file_name)
            .add_filter("PNG image", &["png"])
            .blocking_save_file()
        else {
            return Ok(false);
        };

        let path = picked.into_path().map_err(|e| e.to_string())?;

        fs::write(path, bytes).map_err(|e| e.to_string())?;

        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

// Saves a CSV or JSON export where the user picks; false when they cancel.
#[tauri::command]
pub async fn save_text(app: tauri::AppHandle, contents: String, file_name: String, kind: String) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;

    let (label, extension) = match kind.as_str() {
        "csv" => ("CSV spreadsheet", "csv"),
        "json" => ("JSON data", "json"),
        _ => return Err("Only CSV and JSON exports can be saved".into()),
    };
    let file_name = safe_file_name(&file_name);

    tauri::async_runtime::spawn_blocking(move || {
        let Some(picked) = app
            .dialog()
            .file()
            .set_file_name(file_name)
            .add_filter(label, &[extension])
            .blocking_save_file()
        else {
            return Ok(false);
        };

        let path = picked.into_path().map_err(|e| e.to_string())?;

        fs::write(path, contents).map_err(|e| e.to_string())?;

        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn is_tiff(path: &str) -> bool {
    Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("tif") || e.eq_ignore_ascii_case("tiff"))
}

// Only WebKit (macOS) can show a TIFF; the web views on Windows and Linux cannot. So a TIFF is
// sent as a full-size 8-bit PNG, with its colour profile kept.
fn tiff_as_png(path: &str) -> Result<Vec<u8>, String> {
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageReader};

    let unreadable = |e: String| format!("Cannot open {path}: {e}");

    let mut decoder = ImageReader::open(path)
        .and_then(|reader| reader.with_guessed_format())
        .map_err(|e| unreadable(e.to_string()))?
        .into_decoder()
        .map_err(|e| unreadable(e.to_string()))?;
    let profile = decoder.icc_profile().ok().flatten();
    let image = DynamicImage::from_decoder(decoder).map_err(|e| unreadable(e.to_string()))?;
    // A grey image keeps its single channel, because its profile only fits grey pixels.
    let image = match (image.color().has_color(), image.color().has_alpha()) {
        (true, true) => DynamicImage::ImageRgba8(image.into_rgba8()),
        (true, false) => DynamicImage::ImageRgb8(image.into_rgb8()),
        (false, true) => DynamicImage::ImageLumaA8(image.into_luma_alpha8()),
        (false, false) => DynamicImage::ImageLuma8(image.into_luma8()),
    };

    let mut bytes = Vec::new();
    let mut encoder = PngEncoder::new_with_quality(&mut bytes, CompressionType::Fast, FilterType::Sub);

    if let Some(profile) = profile {
        // A profile the encoder cannot store only costs exact colours, not the picture.
        let _ = encoder.set_icc_profile(profile);
    }

    image
        .write_with_encoder(encoder)
        .map_err(|e| format!("Cannot show {path}: {e}"))?;

    Ok(bytes)
}

#[tauri::command]
pub async fn load_image(db: tauri::State<'_, Db>, path: String) -> Result<String, String> {
    ensure_library_image(db.inner(), &path)?;

    tauri::async_runtime::spawn_blocking(move || {
        let bytes = if is_tiff(&path) { tiff_as_png(&path)? } else { fs::read(&path).map_err(|e| e.to_string())? };

        Ok(general_purpose::STANDARD.encode(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tiff_is_shown_as_a_full_size_png() {
        let dir = std::env::temp_dir().join(format!("astrotimeline-tiff-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let colour = dir.join("colour.TIF");
        let grey = dir.join("grey.tiff");
        image::ImageBuffer::from_pixel(50, 30, image::Rgb([65535u16, 32768, 0]))
            .save_with_format(&colour, image::ImageFormat::Tiff)
            .unwrap();
        image::ImageBuffer::from_pixel(20, 10, image::Luma([32768u16]))
            .save_with_format(&grey, image::ImageFormat::Tiff)
            .unwrap();

        let show = |path: &Path| {
            assert!(is_tiff(path.to_str().unwrap()));
            let png = tiff_as_png(path.to_str().unwrap()).unwrap();
            image::load_from_memory_with_format(&png, image::ImageFormat::Png).unwrap()
        };
        let image = show(&colour);
        assert_eq!((image.width(), image.height(), image.color()), (50, 30, image::ColorType::Rgb8));
        assert_eq!(image.to_rgb8().get_pixel(0, 0).0, [255, 128, 0]);
        assert_eq!(show(&grey).color(), image::ColorType::L8);

        fs::write(&grey, b"not an image").unwrap();
        assert!(tiff_as_png(grey.to_str().unwrap()).unwrap_err().contains("Cannot open"));
        assert!(!is_tiff("/a/photo.jpg"));

        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn smaller_thumbnails_reuse_larger_cached_images() {
        let dir = std::env::temp_dir().join(format!("astrotimeline-thumbnails-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let original = dir.join("source.tiff");
        fs::write(&original, b"not an image").unwrap();
        let meta = fs::metadata(&original).unwrap();
        let modified = meta.modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_secs();
        let path = original.to_str().unwrap();
        let larger = thumbnail_file(&dir, path, 480, modified, meta.len());
        let smaller = thumbnail_file(&dir, path, 192, modified, meta.len());
        image::RgbImage::from_pixel(120, 240, image::Rgb([30, 120, 220])).save(&larger).unwrap();

        let result = thumbnail_in_dir(path, 192, &dir).unwrap();
        let image = image::load_from_memory(&general_purpose::STANDARD.decode(result).unwrap()).unwrap();
        assert_eq!((image.width(), image.height()), (96, 192));

        fs::remove_file(smaller).unwrap();
        fs::remove_file(larger).unwrap();
        fs::remove_file(original).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn a_corrupt_cached_thumbnail_falls_back_to_the_original() {
        let dir = std::env::temp_dir().join(format!("astrotimeline-thumbnails-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let original = dir.join("source.tiff");
        image::RgbImage::from_pixel(80, 160, image::Rgb([30, 120, 220])).save(&original).unwrap();
        let meta = fs::metadata(&original).unwrap();
        let modified = meta.modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_secs();
        let path = original.to_str().unwrap();
        let larger = thumbnail_file(&dir, path, 480, modified, meta.len());
        let smaller = thumbnail_file(&dir, path, 192, modified, meta.len());
        fs::write(&larger, b"corrupt").unwrap();

        let result = thumbnail_in_dir(path, 192, &dir).unwrap();
        let image = image::load_from_memory(&general_purpose::STANDARD.decode(result).unwrap()).unwrap();
        assert_eq!((image.width(), image.height()), (96, 192));

        fs::remove_file(smaller).unwrap();
        fs::remove_file(larger).unwrap();
        fs::remove_file(original).unwrap();
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn export_decodes_tiff_and_preserves_aspect_ratio() {
        let path = std::env::temp_dir().join(format!(
            "astrotimeline-export-{}-{}.tiff",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        image::RgbImage::from_pixel(120, 60, image::Rgb([12, 34, 56]))
            .save(&path)
            .unwrap();
        let result = export_image(path.to_str().unwrap(), 80);
        let full_size = export_image(path.to_str().unwrap(), 800);
        fs::remove_file(&path).unwrap();
        let bytes = general_purpose::STANDARD.decode(result.unwrap()).unwrap();
        let img = image::load_from_memory(&bytes).unwrap();

        assert_eq!((img.width(), img.height()), (80, 40));
        assert_eq!(img.to_rgb8().get_pixel(0, 0).0, [12, 34, 56]);
        assert_eq!(image::guess_format(&bytes).unwrap(), image::ImageFormat::Png);

        let bytes = general_purpose::STANDARD.decode(full_size.unwrap()).unwrap();
        let img = image::load_from_memory(&bytes).unwrap();
        assert_eq!((img.width(), img.height()), (120, 60));
    }

    #[test]
    fn only_library_images_can_be_read() {
        let db = Db::open_in_memory();
        db.lock()
            .execute("INSERT INTO photos (id, file_path, imported_at) VALUES ('p', '/sky/m31.tif', 'now')", [])
            .unwrap();

        assert!(ensure_library_image(&db, "/sky/m31.tif").is_ok());
        assert!(ensure_library_image(&db, "/sky/m42.tif").is_err());
        assert!(ensure_library_image(&db, "/etc/passwd").is_err());
    }

    #[test]
    fn saved_files_must_be_png_and_names_stay_plain() {
        assert!(decode_png(&general_purpose::STANDARD.encode(b"#!/bin/sh")).is_err());
        let mut png = Cursor::new(Vec::new());
        image::RgbImage::new(1, 1).write_to(&mut png, image::ImageFormat::Png).unwrap();
        assert!(decode_png(&general_purpose::STANDARD.encode(png.into_inner())).is_ok());

        assert_eq!(safe_file_name("../../M 31 card.png"), "_.._M_31_card.png");
        assert_eq!(safe_file_name(".."), "AstroTimeline.png");
    }

    #[test]
    fn export_rejects_invalid_sizes_and_missing_files() {
        assert!(export_image("", 0).unwrap_err().contains("size"));
        assert!(export_image("", 4097).unwrap_err().contains("size"));
        assert!(export_image("", 800).unwrap_err().contains("Cannot open"));
    }
}