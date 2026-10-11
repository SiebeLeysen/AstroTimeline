use rusqlite::{Connection, Result, params};
use serde::Serialize;
use uuid::Uuid;

use crate::database::database_path;

#[derive(Serialize)]
pub struct Setup {
    pub id: String,
    pub name: String,
    pub focal_length_mm: f64,
    pub aperture_mm: f64,
    pub camera_name: String,
    pub sensor_width_mm: f64,
    pub sensor_height_mm: f64,
}

pub fn get_setups() -> Result<Vec<Setup>> {
    let conn = Connection::open(database_path())?;

    let mut stmt = conn.prepare(
        "
        SELECT id, name, focal_length_mm, aperture_mm, camera_name,
               sensor_width_mm, sensor_height_mm
        FROM equipment_setups
        ORDER BY name
        ",
    )?;

    let rows = stmt.query_map([], |row| {
        Ok(Setup {
            id: row.get(0)?,
            name: row.get(1)?,
            focal_length_mm: row.get(2)?,
            aperture_mm: row.get(3)?,
            camera_name: row.get(4)?,
            sensor_width_mm: row.get(5)?,
            sensor_height_mm: row.get(6)?,
        })
    })?;

    Ok(rows.filter_map(Result::ok).collect())
}

fn validate(name: &str, focal: f64, width: f64, height: f64) -> Result<(), String> {
    if name.trim().is_empty() {
        return Err("A setup needs a name".to_string());
    }

    if focal <= 0.0 || width <= 0.0 || height <= 0.0 {
        return Err("Focal length and sensor size must be greater than zero".to_string());
    }

    Ok(())
}

pub fn create_setup(
    name: String,
    focal_length_mm: f64,
    aperture_mm: f64,
    camera_name: String,
    sensor_width_mm: f64,
    sensor_height_mm: f64,
) -> Result<Setup, String> {
    validate(&name, focal_length_mm, sensor_width_mm, sensor_height_mm)?;

    let conn = Connection::open(database_path()).map_err(|e| e.to_string())?;

    let id = Uuid::new_v4().to_string();

    conn.execute(
        "
        INSERT INTO equipment_setups
            (id, name, focal_length_mm, aperture_mm, camera_name, sensor_width_mm, sensor_height_mm)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
        ",
        params![
            id,
            name.trim(),
            focal_length_mm,
            aperture_mm,
            camera_name.trim(),
            sensor_width_mm,
            sensor_height_mm
        ],
    )
    .map_err(|e| e.to_string())?;

    Ok(Setup {
        id,
        name: name.trim().to_string(),
        focal_length_mm,
        aperture_mm,
        camera_name: camera_name.trim().to_string(),
        sensor_width_mm,
        sensor_height_mm,
    })
}

pub fn update_setup(
    id: String,
    name: String,
    focal_length_mm: f64,
    aperture_mm: f64,
    camera_name: String,
    sensor_width_mm: f64,
    sensor_height_mm: f64,
) -> Result<(), String> {
    validate(&name, focal_length_mm, sensor_width_mm, sensor_height_mm)?;

    let conn = Connection::open(database_path()).map_err(|e| e.to_string())?;

    conn.execute(
        "
        UPDATE equipment_setups
        SET name = ?2, focal_length_mm = ?3, aperture_mm = ?4, camera_name = ?5,
            sensor_width_mm = ?6, sensor_height_mm = ?7
        WHERE id = ?1
        ",
        params![
            id,
            name.trim(),
            focal_length_mm,
            aperture_mm,
            camera_name.trim(),
            sensor_width_mm,
            sensor_height_mm
        ],
    )
    .map_err(|e| e.to_string())?;

    Ok(())
}

pub fn delete_setup(id: String) -> Result<()> {
    let conn = Connection::open(database_path())?;

    conn.execute("DELETE FROM equipment_setups WHERE id = ?1", [&id])?;

    Ok(())
}
