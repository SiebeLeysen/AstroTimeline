//! One inventory of telescopes, cameras, mounts, filters and accessories,
//! linked to photos, sessions, subframes and planner setups.

use rusqlite::{Connection, OptionalExtension, Result, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub const KINDS: [&str; 5] = ["telescope", "camera", "mount", "filter", "accessory"];

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct Gear {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub notes: String,
    pub focal_length_mm: Option<f64>,
    pub aperture_mm: Option<f64>,
    pub sensor_width_mm: Option<f64>,
    pub sensor_height_mm: Option<f64>,
    pub pixel_size_um: Option<f64>,
    pub header_names: Vec<String>,
    pub retired: bool,
    // How often it is used, so the inventory can show it and warn before deleting.
    pub photo_count: i64,
    pub session_count: i64,
    pub sub_count: i64,
}

#[derive(Debug, Deserialize, Default, Clone)]
pub struct GearInput {
    pub kind: String,
    pub name: String,
    #[serde(default)]
    pub notes: String,
    pub focal_length_mm: Option<f64>,
    pub aperture_mm: Option<f64>,
    pub sensor_width_mm: Option<f64>,
    pub sensor_height_mm: Option<f64>,
    pub pixel_size_um: Option<f64>,
    #[serde(default)]
    pub header_names: Vec<String>,
    #[serde(default)]
    pub retired: bool,
}

fn positive(value: Option<f64>) -> Option<f64> {
    value.filter(|v| v.is_finite() && *v > 0.0)
}

fn validate(input: &GearInput) -> Result<(), String> {
    if !KINDS.contains(&input.kind.as_str()) {
        return Err(format!("Unknown kind of gear: {}", input.kind));
    }

    if input.name.trim().is_empty() {
        return Err("Gear needs a name".to_string());
    }

    Ok(())
}

fn clean_names(names: &[String]) -> String {
    let mut out: Vec<String> = Vec::new();

    for n in names.iter().map(|n| n.trim()).filter(|n| !n.is_empty()) {
        if !out.iter().any(|o| same_name(o, n)) {
            out.push(n.to_string());
        }
    }

    serde_json::to_string(&out).unwrap_or_else(|_| "[]".to_string())
}

/// Header spellings vary in case and spacing ("ZWO ASI2600MM Pro" vs "ZWO  ASI2600MM PRO").
pub fn same_name(a: &str, b: &str) -> bool {
    let key = |s: &str| s.chars().filter(|c| !c.is_whitespace()).flat_map(char::to_lowercase).collect::<String>();
    key(a) == key(b)
}

const SELECT: &str = "
    SELECT g.id, g.kind, g.name, g.notes, g.focal_length_mm, g.aperture_mm,
           g.sensor_width_mm, g.sensor_height_mm, g.pixel_size_um, g.header_names, g.retired,
           (SELECT COUNT(*) FROM photo_gear WHERE gear_id = g.id),
           (SELECT COUNT(DISTINCT session_id) FROM (
                SELECT session_id FROM session_gear WHERE gear_id = g.id
                UNION SELECT session_id FROM subs WHERE g.id IN (filter_id, telescope_id, camera_id))),
           (SELECT COUNT(*) FROM subs WHERE g.id IN (filter_id, telescope_id, camera_id))
    FROM gear g";

fn row_to_gear(row: &rusqlite::Row) -> Result<Gear> {
    let names: String = row.get(9)?;

    Ok(Gear {
        id: row.get(0)?,
        kind: row.get(1)?,
        name: row.get(2)?,
        notes: row.get(3)?,
        focal_length_mm: row.get(4)?,
        aperture_mm: row.get(5)?,
        sensor_width_mm: row.get(6)?,
        sensor_height_mm: row.get(7)?,
        pixel_size_um: row.get(8)?,
        header_names: serde_json::from_str(&names).unwrap_or_default(),
        retired: row.get::<_, i64>(10)? != 0,
        photo_count: row.get(11)?,
        session_count: row.get(12)?,
        sub_count: row.get(13)?,
    })
}

pub fn list_gear(conn: &Connection) -> Result<Vec<Gear>> {
    let mut stmt = conn.prepare(&format!(
        "{} ORDER BY CASE g.kind WHEN 'telescope' THEN 0 WHEN 'camera' THEN 1 WHEN 'mount' THEN 2 WHEN 'filter' THEN 3 ELSE 4 END, g.retired, g.name COLLATE NOCASE",
        SELECT
    ))?;

    stmt.query_map([], row_to_gear)?.collect()
}

pub fn get_gear(conn: &Connection, id: &str) -> Result<Option<Gear>> {
    conn.query_row(&format!("{} WHERE g.id = ?1", SELECT), [id], row_to_gear).optional()
}

fn duplicate_message(e: rusqlite::Error, input: &GearInput) -> String {
    if e.to_string().contains("UNIQUE") {
        format!("There is already a {} called {}", input.kind, input.name.trim())
    } else {
        e.to_string()
    }
}

pub fn create_gear(conn: &Connection, input: GearInput) -> Result<Gear, String> {
    validate(&input)?;

    let id = Uuid::new_v4().to_string();

    conn.execute(
        "INSERT INTO gear (id, kind, name, notes, focal_length_mm, aperture_mm, sensor_width_mm, sensor_height_mm,
                           pixel_size_um, header_names, retired, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, datetime('now'))",
        params![
            id,
            input.kind,
            input.name.trim(),
            input.notes.trim(),
            positive(input.focal_length_mm),
            positive(input.aperture_mm),
            positive(input.sensor_width_mm),
            positive(input.sensor_height_mm),
            positive(input.pixel_size_um),
            clean_names(&input.header_names),
            input.retired as i64,
        ],
    )
    .map_err(|e| duplicate_message(e, &input))?;

    get_gear(conn, &id).map_err(|e| e.to_string())?.ok_or_else(|| "The new gear was not saved".to_string())
}

pub fn update_gear(conn: &Connection, id: &str, input: GearInput) -> Result<(), String> {
    validate(&input)?;

    let changed = conn
        .execute(
            "UPDATE gear SET kind = ?2, name = ?3, notes = ?4, focal_length_mm = ?5, aperture_mm = ?6,
                 sensor_width_mm = ?7, sensor_height_mm = ?8, pixel_size_um = ?9, header_names = ?10, retired = ?11
             WHERE id = ?1",
            params![
                id,
                input.kind,
                input.name.trim(),
                input.notes.trim(),
                positive(input.focal_length_mm),
                positive(input.aperture_mm),
                positive(input.sensor_width_mm),
                positive(input.sensor_height_mm),
                positive(input.pixel_size_um),
                clean_names(&input.header_names),
                input.retired as i64,
            ],
        )
        .map_err(|e| duplicate_message(e, &input))?;

    if changed == 0 {
        return Err("That gear no longer exists".to_string());
    }

    Ok(())
}

/// Removes the item and its links; photos, sessions and subs themselves stay.
pub fn delete_gear(conn: &Connection, id: &str) -> Result<()> {
    conn.execute("DELETE FROM gear WHERE id = ?1", [id])?;
    Ok(())
}

/// The gear a header names, matched by name or a known header spelling; created when new.
pub fn match_or_create(conn: &Connection, kind: &str, header_name: &str) -> Result<Option<String>> {
    let header_name = header_name.trim();

    if header_name.is_empty() {
        return Ok(None);
    }

    let mut stmt = conn.prepare("SELECT id, name, header_names FROM gear WHERE kind = ?1")?;
    let candidates: Vec<(String, String, String)> =
        stmt.query_map([kind], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<_>>()?;

    for (id, name, names) in candidates {
        let aliases: Vec<String> = serde_json::from_str(&names).unwrap_or_default();

        if same_name(&name, header_name) || aliases.iter().any(|a| same_name(a, header_name)) {
            return Ok(Some(id));
        }
    }

    let id = Uuid::new_v4().to_string();
    // A Seestar's optics and sensor are known, so they do not need typing in.
    let specs = crate::database::preset_specs(kind, header_name);

    conn.execute(
        "INSERT INTO gear (id, kind, name, notes, focal_length_mm, aperture_mm, sensor_width_mm, sensor_height_mm, created_at)
         VALUES (?1, ?2, ?3, 'Added from file headers', ?4, ?5, ?6, ?7, datetime('now'))",
        params![id, kind, header_name, specs.0, specs.1, specs.2, specs.3],
    )?;

    Ok(Some(id))
}

#[derive(Serialize)]
pub struct PhotoGear {
    pub photo_id: String,
    pub gear_id: String,
}

pub fn get_photo_gear(conn: &Connection) -> Result<Vec<PhotoGear>> {
    let mut stmt = conn.prepare("SELECT photo_id, gear_id FROM photo_gear")?;

    stmt.query_map([], |r| Ok(PhotoGear { photo_id: r.get(0)?, gear_id: r.get(1)? }))?.collect()
}

pub fn set_photo_gear(conn: &mut Connection, photo_id: &str, gear_ids: &[String]) -> Result<()> {
    let tx = conn.transaction()?;

    tx.execute("DELETE FROM photo_gear WHERE photo_id = ?1", [photo_id])?;

    for gear_id in gear_ids {
        tx.execute("INSERT OR IGNORE INTO photo_gear (photo_id, gear_id) VALUES (?1, ?2)", params![photo_id, gear_id])?;
    }

    tx.commit()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::Db;

    fn input(kind: &str, name: &str) -> GearInput {
        GearInput { kind: kind.into(), name: name.into(), ..Default::default() }
    }

    #[test]
    fn header_names_match_regardless_of_case_and_spacing() {
        let db = Db::open_in_memory();
        let conn = db.lock();
        let mut cam = input("camera", "ASI2600MM");
        cam.header_names = vec!["ZWO ASI2600MM Pro".into(), "zwo asi2600mm pro".into()];
        let cam = create_gear(&conn, cam).unwrap();

        // Duplicate spellings collapse into one.
        assert_eq!(cam.header_names, vec!["ZWO ASI2600MM Pro".to_string()]);
        assert_eq!(match_or_create(&conn, "camera", "ZWO  ASI2600MM PRO").unwrap(), Some(cam.id.clone()));
        assert_eq!(match_or_create(&conn, "camera", "asi2600mm").unwrap(), Some(cam.id));

        // A Seestar gets its known optics, so the planner can use it straight away.
        let seestar = match_or_create(&conn, "telescope", "SEESTAR S50").unwrap().unwrap();
        assert_eq!(get_gear(&conn, &seestar).unwrap().unwrap().focal_length_mm, Some(250.0));

        // The same name as another kind is a different item.
        let filter = match_or_create(&conn, "filter", "ASI2600MM").unwrap().unwrap();
        assert_eq!(get_gear(&conn, &filter).unwrap().unwrap().kind, "filter");
        assert_eq!(match_or_create(&conn, "filter", "  ").unwrap(), None);
    }

    #[test]
    fn names_are_unique_per_kind_and_validated() {
        let db = Db::open_in_memory();
        let conn = db.lock();

        create_gear(&conn, input("filter", "Ha 3nm")).unwrap();
        assert!(create_gear(&conn, input("filter", "ha 3NM")).unwrap_err().contains("already"));
        assert!(create_gear(&conn, input("toaster", "x")).is_err());
        assert!(create_gear(&conn, input("mount", " ")).is_err());

        let mut negative = input("telescope", "Scope");
        negative.focal_length_mm = Some(-5.0);
        assert_eq!(create_gear(&conn, negative).unwrap().focal_length_mm, None);
    }

    #[test]
    fn deleting_gear_keeps_photos_and_drops_links() {
        let db = Db::open_in_memory();
        let mut conn = db.lock();
        conn.execute("INSERT INTO photos (id, file_path, imported_at) VALUES ('p1', '/a.jpg', 'now')", []).unwrap();
        let mount = create_gear(&conn, input("mount", "AM5")).unwrap();

        set_photo_gear(&mut conn, "p1", &[mount.id.clone(), mount.id.clone()]).unwrap();
        assert_eq!(get_photo_gear(&conn).unwrap().len(), 1);
        assert_eq!(get_gear(&conn, &mount.id).unwrap().unwrap().photo_count, 1);

        delete_gear(&conn, &mount.id).unwrap();
        assert_eq!(get_photo_gear(&conn).unwrap().len(), 0);
        let photos: i64 = conn.query_row("SELECT COUNT(*) FROM photos", [], |r| r.get(0)).unwrap();
        assert_eq!(photos, 1);
    }
}
