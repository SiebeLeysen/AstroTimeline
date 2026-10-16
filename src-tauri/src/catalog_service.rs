use rusqlite::{Connection, Result, params};
use serde::Serialize;
use std::time::Duration;

use crate::database::database_path;

#[derive(Serialize, Clone)]
pub struct CatalogObject {
    pub name: String,
    pub common_name: String,
    pub kind: String,
    pub constellation: String,
    pub ra_hours: f64,
    pub dec_degrees: f64,
    pub major_arcmin: f64,
    pub minor_arcmin: f64,
    pub magnitude: Option<f64>,
}

const URL: &str =
    "https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv";

fn parse_sexagesimal(value: &str) -> Option<f64> {
    let value = value.trim();
    let negative = value.starts_with('-');

    let mut parts = value.trim_start_matches(['+', '-']).split(':');

    let a: f64 = parts.next()?.parse().ok()?;
    let b: f64 = parts.next()?.parse().ok()?;
    let c: f64 = parts.next()?.parse().ok()?;

    let total = a + b / 60.0 + c / 3600.0;

    Some(if negative { -total } else { total })
}

fn kind_label(code: &str) -> Option<&'static str> {
    Some(match code {
        "G" => "Galaxy",
        "OCl" => "Open cluster",
        "GCl" => "Globular cluster",
        "PN" => "Planetary nebula",
        "Neb" => "Nebula",
        "HII" | "EmN" => "Emission nebula",
        "Cl+N" => "Cluster and nebula",
        "RfN" => "Reflection nebula",
        "SNR" => "Supernova remnant",
        _ => return None,
    })
}

fn display_name(raw: &str, messier: &str) -> String {
    let messier = messier.trim().trim_start_matches('0');

    if !messier.is_empty() {
        return format!("M{}", messier);
    }

    let split = raw.find(|c: char| c.is_ascii_digit()).unwrap_or(raw.len());
    let (letters, digits) = raw.split_at(split);
    let digits = digits.trim_start_matches('0');

    if digits.is_empty() {
        raw.to_string()
    } else {
        format!("{} {}", letters, digits)
    }
}

// Columns follow the OpenNGC header: Name;Type;RA;Dec;Const;MajAx;MinAx;...;B-Mag;V-Mag;...;M;...;Common names.
fn parse_catalog(text: &str) -> Vec<CatalogObject> {
    let mut objects = Vec::new();

    for line in text.lines().skip(1) {
        let fields: Vec<&str> = line.split(';').collect();

        if fields.len() < 29 {
            continue;
        }

        let Some(kind) = kind_label(fields[1]) else { continue };

        let (Some(ra), Some(dec)) = (parse_sexagesimal(fields[2]), parse_sexagesimal(fields[3]))
        else {
            continue;
        };

        let major: f64 = fields[5].trim().parse().unwrap_or(0.0);

        if major <= 0.0 {
            continue;
        }

        let minor: f64 = fields[6].trim().parse().unwrap_or(major);

        let magnitude = fields[9]
            .trim()
            .parse::<f64>()
            .ok()
            .or_else(|| fields[8].trim().parse::<f64>().ok());

        let messier = fields[23];
        let common_name = fields[28].split(',').next().unwrap_or("").trim().to_string();

        // Keep the list to well-known or reasonably bright, large objects.
        let notable = !messier.trim().is_empty()
            || !common_name.is_empty()
            || (major >= 10.0 && magnitude.map_or(false, |m| m <= 10.5));

        if !notable {
            continue;
        }

        objects.push(CatalogObject {
            name: display_name(fields[0], messier),
            common_name,
            kind: kind.to_string(),
            constellation: fields[4].trim().to_string(),
            ra_hours: ra,
            dec_degrees: dec,
            major_arcmin: major,
            minor_arcmin: minor,
            magnitude,
        });
    }

    objects
}

pub fn load_cached() -> Result<Vec<CatalogObject>> {
    let conn = Connection::open(database_path())?;

    let mut stmt = conn.prepare(
        "
        SELECT name, common_name, kind, constellation, ra_hours, dec_degrees,
               major_arcmin, minor_arcmin, magnitude
        FROM catalog_objects
        ",
    )?;

    let rows = stmt.query_map([], |row| {
        Ok(CatalogObject {
            name: row.get(0)?,
            common_name: row.get(1)?,
            kind: row.get(2)?,
            constellation: row.get(3)?,
            ra_hours: row.get(4)?,
            dec_degrees: row.get(5)?,
            major_arcmin: row.get(6)?,
            minor_arcmin: row.get(7)?,
            magnitude: row.get(8)?,
        })
    })?;

    Ok(rows.filter_map(Result::ok).collect())
}

fn store(objects: &[CatalogObject]) -> Result<()> {
    let mut conn = Connection::open(database_path())?;
    let tx = conn.transaction()?;

    tx.execute("DELETE FROM catalog_objects", [])?;

    for o in objects {
        tx.execute(
            "
            INSERT OR REPLACE INTO catalog_objects
                (name, common_name, kind, constellation, ra_hours, dec_degrees,
                 major_arcmin, minor_arcmin, magnitude)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
            ",
            params![
                o.name,
                o.common_name,
                o.kind,
                o.constellation,
                o.ra_hours,
                o.dec_degrees,
                o.major_arcmin,
                o.minor_arcmin,
                o.magnitude
            ],
        )?;
    }

    tx.commit()
}

// Downloaded once from OpenNGC, then served from the local database.
pub async fn get_catalog() -> Result<Vec<CatalogObject>, String> {
    let cached = load_cached().map_err(|e| e.to_string())?;

    if !cached.is_empty() {
        return Ok(cached);
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .user_agent("AstroTimeline")
        .build()
        .map_err(|e| e.to_string())?;

    let text = client
        .get(URL)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;

    let objects = parse_catalog(&text);

    if objects.is_empty() {
        return Err("The catalogue download contained no usable objects".to_string());
    }

    store(&objects).map_err(|e| e.to_string())?;

    Ok(objects)
}
