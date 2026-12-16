use rusqlite::params;
use serde::Serialize;
use std::process::Command;

use crate::{catalog_service, database::Db, settings_repository, target_repository};

#[derive(Serialize)]
pub struct SolveResult {
    pub ra_deg: f64,
    pub dec_deg: f64,
    pub field_deg: Option<f64>,
    pub rotation_deg: Option<f64>,
    pub target: Option<String>,
}

fn ini_value(ini: &str, key: &str) -> Option<f64> {
    ini.lines().find_map(|line| {
        let (k, v) = line.split_once('=')?;

        if k.trim() == key {
            v.trim().parse::<f64>().ok()
        } else {
            None
        }
    })
}

// Great-circle distance in degrees (haversine).
fn separation(ra1: f64, dec1: f64, ra2: f64, dec2: f64) -> f64 {
    let (d1, d2) = (dec1.to_radians(), dec2.to_radians());
    let dra = (ra1 - ra2).to_radians();

    let a = ((d1 - d2) / 2.0).sin().powi(2) + d1.cos() * d2.cos() * (dra / 2.0).sin().powi(2);

    (2.0 * a.sqrt().asin()).to_degrees()
}

// The database lock is released while ASTAP runs, which can take a while.
fn solve_blocking(db: Db, id: String) -> Result<SolveResult, String> {
    let (astap, fov, file_path, target_id) = {
        let conn = db.lock();

        let astap = settings_repository::get_value(&conn, "astap_path").map_err(|e| e.to_string())?;


        if astap.trim().is_empty() {
            return Err("Set the ASTAP path in Settings first".to_string());
        }

        let fov: f64 = settings_repository::get_value(&conn, "solve_fov")
            .unwrap_or_default()
            .trim()
            .parse()
            .unwrap_or(0.0);

        let (file_path, target_id): (String, Option<String>) = conn
            .query_row(
                "SELECT file_path, target_id FROM photos WHERE id = ?1",
                [&id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(|e| e.to_string())?;

        (astap, fov, file_path, target_id)
    };

    if !std::path::Path::new(astap.trim()).is_file() {
        return Err("The ASTAP program set in Settings was not found. Choose it again.".to_string());
    }

    // A fresh name, never built from the photo id, so a crafted id cannot point outside the temp folder.
    let out_base = std::env::temp_dir().join(format!("astrotimeline_{}", uuid::Uuid::new_v4().simple()));
    let ini_path = out_base.with_extension("ini");

    let _ = std::fs::remove_file(&ini_path);

    // ASTAP writes its solution next to -o as an .ini file.
    Command::new(astap.trim())
        .arg("-f")
        .arg(&file_path)
        .arg("-fov")
        .arg(fov.to_string())
        .arg("-r")
        .arg("180")
        .arg("-o")
        .arg(&out_base)
        .output()
        .map_err(|e| format!("Could not run ASTAP: {}", e))?;

    let ini = std::fs::read_to_string(&ini_path)
        .map_err(|_| "ASTAP gave no solution. Check its path and the field of view.".to_string())?;

    let _ = std::fs::remove_file(&ini_path);
    let _ = std::fs::remove_file(out_base.with_extension("wcs"));

    if !ini.contains("PLTSOLVD=T") {
        return Err("No star pattern matched. Try a larger field of view or a sharper image.".to_string());
    }

    let ra = ini_value(&ini, "CRVAL1").ok_or("The solution has no position")?;
    let dec = ini_value(&ini, "CRVAL2").ok_or("The solution has no position")?;

    // The reference pixel sits at the image centre, so twice it is the image width.
    let field_deg = match (ini_value(&ini, "CDELT1"), ini_value(&ini, "CRPIX1")) {
        (Some(scale), Some(centre)) => Some(scale.abs() * centre * 2.0),
        _ => None,
    };

    let rotation_deg = ini_value(&ini, "CROTA2");

    let conn = db.lock();

    // The nearest catalogue object whose extent covers the solved centre.
    let target = catalog_service::load_cached(&conn)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|o| {
            let sep = separation(ra, dec, o.ra_hours * 15.0, o.dec_degrees);
            let limit = (o.major_arcmin * 0.6).max(20.0) / 60.0;

            (sep <= limit).then(|| (sep, o.name))
        })
        .min_by(|a, b| a.0.total_cmp(&b.0))
        .map(|(_, name)| name);

    conn.execute(
        "UPDATE photos SET ra_deg = ?2, dec_deg = ?3, field_deg = ?4, rotation_deg = ?5 WHERE id = ?1",
        params![id, ra, dec, field_deg, rotation_deg],
    )
    .map_err(|e| e.to_string())?;

    // Only fills a missing target; one you chose yourself is kept.
    if let (Some(name), None) = (&target, &target_id) {
        let new_id = target_repository::get_or_create(&conn, name).map_err(|e| e.to_string())?;

        conn.execute(
            "UPDATE photos SET target_id = ?2, target_name = ?3, target_source = 'plate solve' WHERE id = ?1",
            params![id, new_id, name],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(SolveResult {
        ra_deg: ra,
        dec_deg: dec,
        field_deg,
        rotation_deg,
        target,
    })
}

pub async fn solve_photo(db: Db, id: String) -> Result<SolveResult, String> {
    tauri::async_runtime::spawn_blocking(move || solve_blocking(db, id))
        .await
        .map_err(|e| e.to_string())?
}
