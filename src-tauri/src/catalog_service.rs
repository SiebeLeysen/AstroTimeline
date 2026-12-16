use rusqlite::{Connection, Result, params};
use serde::Serialize;
use std::time::Duration;

use crate::database::Db;

#[derive(Serialize, Clone)]
pub struct CatalogObject {
    pub name: String,
    pub common_name: String,
    pub designations: Vec<String>,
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
// Objects outside NGC/IC, such as M45 (the Pleiades), the Hyades and the Horsehead (B33).
const ADDENDUM_URL: &str =
    "https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/addendum.csv";
// Raised when the catalogue's contents change, so a cached copy is downloaded again.
const CATALOG_VERSION: &str = "2";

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
        "DrkN" => "Dark nebula",
        "*Ass" => "Star cluster",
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
        let mut designations = vec![fields[0].trim().to_string()];

        for (prefix, values) in [("M", messier), ("NGC", fields[24]), ("IC", fields[25])] {
            for value in values.split(',').map(str::trim).filter(|value| !value.is_empty()) {
                let designation = format!("{prefix}{value}");

                if !designations.contains(&designation) {
                    designations.push(designation);
                }
            }
        }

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
            designations,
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

fn load(conn: &Connection) -> Result<Vec<CatalogObject>> {
    let mut stmt = conn.prepare(
        "
        SELECT name, common_name, kind, constellation, ra_hours, dec_degrees,
               major_arcmin, minor_arcmin, magnitude, designations
        FROM catalog_objects
        ",
    )?;

    let rows = stmt.query_map([], |row| {
        let raw_designations: String = row.get(9)?;
        let designations = serde_json::from_str(&raw_designations).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                9,
                rusqlite::types::Type::Text,
                Box::new(error),
            )
        })?;

        Ok(CatalogObject {
            name: row.get(0)?,
            common_name: row.get(1)?,
            designations,
            kind: row.get(2)?,
            constellation: row.get(3)?,
            ra_hours: row.get(4)?,
            dec_degrees: row.get(5)?,
            major_arcmin: row.get(6)?,
            minor_arcmin: row.get(7)?,
            magnitude: row.get(8)?,
        })
    })?;

    rows.collect()
}

pub fn load_cached(conn: &Connection) -> Result<Vec<CatalogObject>> {
    load(conn)
}

fn store_in(conn: &mut Connection, objects: &[CatalogObject]) -> Result<()> {
    let tx = conn.transaction()?;

    tx.execute("DELETE FROM catalog_objects", [])?;

    for o in objects {
        let designations = serde_json::to_string(&o.designations)
            .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?;

        tx.execute(
            "
            INSERT OR REPLACE INTO catalog_objects
                (name, common_name, kind, constellation, ra_hours, dec_degrees,
                 major_arcmin, minor_arcmin, magnitude, designations)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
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
                o.magnitude,
                designations
            ],
        )?;
    }

    tx.commit()
}

fn store(db: &Db, objects: &[CatalogObject]) -> Result<()> {
    let mut conn = db.lock();
    store_in(&mut conn, objects)?;
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value) VALUES ('catalog_version', ?1)",
        [CATALOG_VERSION],
    )?;
    Ok(())
}

fn cached_version(conn: &Connection) -> Option<String> {
    conn.query_row("SELECT value FROM settings WHERE key = 'catalog_version'", [], |row| row.get(0))
        .ok()
}

// Downloaded once from OpenNGC, then served from the local database. An older cached
// catalogue is replaced when possible, and still served when the download fails.
pub async fn get_catalog(db: Db) -> Result<Vec<CatalogObject>, String> {
    let (cached, current) = {
        let conn = db.lock();
        let cached = load_cached(&conn).map_err(|e| e.to_string())?;
        (cached, cached_version(&conn).as_deref() == Some(CATALOG_VERSION))
    };

    if !cached.is_empty() && current {
        return Ok(cached);
    }

    match refresh_catalog(db).await {
        Err(error) if !cached.is_empty() => {
            eprintln!("Could not update the catalogue, keeping the cached copy: {error}");
            Ok(cached)
        }
        result => result,
    }
}

async fn download(client: &reqwest::Client, url: &str) -> Result<String, String> {
    client
        .get(url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())
}

// The lock is only taken to store, so the download never blocks other commands.
pub async fn refresh_catalog(db: Db) -> Result<Vec<CatalogObject>, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .user_agent("AstroTimeline")
        .build()
        .map_err(|e| e.to_string())?;

    let text = download(&client, URL).await?;
    let mut objects = parse_catalog(&text);

    // The addendum only adds objects; without it the main catalogue is still usable.
    match download(&client, ADDENDUM_URL).await {
        Ok(addendum) => {
            let known: std::collections::HashSet<String> = objects.iter().map(|o| o.name.clone()).collect();
            objects.extend(parse_catalog(&addendum).into_iter().filter(|o| !known.contains(&o.name)));
        }
        Err(error) => eprintln!("Could not download the catalogue addendum: {error}"),
    }

    if objects.is_empty() {
        return Err("The catalogue download contained no usable objects".to_string());
    }

    store(&db, &objects).map_err(|e| e.to_string())?;

    Ok(objects)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn catalog_row(
        name: &str,
        messier: &str,
        ngc: &str,
        ic: &str,
        common_name: &str,
    ) -> String {
        let mut fields = vec![""; 32];
        fields[0] = name;
        fields[1] = "Neb";
        fields[2] = "05:35:16";
        fields[3] = "-05:23:22";
        fields[4] = "Ori";
        fields[5] = "90";
        fields[6] = "60";
        fields[23] = messier;
        fields[24] = ngc;
        fields[25] = ic;
        fields[28] = common_name;

        fields.join(";")
    }

    #[test]
    fn reads_addendum_objects_such_as_the_pleiades() {
        let row = "Mel022;OCl;03:47:28.6;+24:06:19;Tau;150.00;150.00;90;;1.20;;;;;;7.3640;19.997;-45.548;6;0.000020;;;;045;;;;MWSC 0305;Pleiades;;;Type:2";
        let objects = parse_catalog(&format!("header\n{row}"));

        assert_eq!(objects.len(), 1);
        assert_eq!(objects[0].name, "M45");
        assert_eq!(objects[0].common_name, "Pleiades");
        assert_eq!(objects[0].kind, "Open cluster");
        assert_eq!(objects[0].designations, ["Mel022", "M045"]);
    }

    #[test]
    fn preserves_primary_messier_and_cross_catalog_designations() {
        let input = format!(
            "header\n{}\n{}",
            catalog_row("NGC1976", "042", "", "", "Orion Nebula,Other name"),
            catalog_row("NGC1909", "", "1909", "2118,2119", "Example Nebula")
        );
        let objects = parse_catalog(&input);

        assert_eq!(objects.len(), 2);
        assert_eq!(objects[0].name, "M42");
        assert_eq!(objects[0].common_name, "Orion Nebula");
        assert_eq!(objects[0].designations, ["NGC1976", "M042"]);
        assert_eq!(
            objects[1].designations,
            ["NGC1909", "IC2118", "IC2119"]
        );
    }

    #[test]
    fn catalogue_designations_round_trip_through_the_cache() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE catalog_objects (
                name TEXT PRIMARY KEY, common_name TEXT NOT NULL,
                kind TEXT NOT NULL, constellation TEXT NOT NULL,
                ra_hours REAL NOT NULL, dec_degrees REAL NOT NULL,
                major_arcmin REAL NOT NULL, minor_arcmin REAL NOT NULL,
                magnitude REAL, designations TEXT NOT NULL DEFAULT '[]'
            );",
        )
        .unwrap();
        let input = format!(
            "header\n{}",
            catalog_row("NGC1976", "042", "", "", "Orion Nebula")
        );
        let objects = parse_catalog(&input);

        store_in(&mut conn, &objects).unwrap();
        let cached = load(&conn).unwrap();

        assert_eq!(cached.len(), 1);
        assert_eq!(cached[0].name, "M42");
        assert_eq!(cached[0].common_name, "Orion Nebula");
        assert_eq!(cached[0].designations, ["NGC1976", "M042"]);

        conn.execute("UPDATE catalog_objects SET designations = '[]'", []).unwrap();
        let legacy = load(&conn).unwrap();
        assert_eq!(legacy[0].common_name, "Orion Nebula");
        assert!(legacy[0].designations.is_empty());

        conn.execute("UPDATE catalog_objects SET designations = 'invalid'", []).unwrap();
        assert!(load(&conn).is_err());
    }
}
