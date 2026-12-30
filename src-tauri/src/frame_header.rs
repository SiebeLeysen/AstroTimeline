//! Reads the metadata of FITS and XISF subframes: headers only, never pixel data.
//!
//! FITS headers are fixed 80-character cards in 2880-byte blocks, ended by an END card
//! (https://fits.gsfc.nasa.gov/fits_standard.html), so they are read here directly rather than
//! through cfitsio, a C library. XISF starts with a 16-byte signature block followed by an XML
//! header (https://pixinsight.com/doc/docs/XISF-1.0-spec/XISF-1.0-spec.html), read with quick-xml.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;

use chrono::{DateTime, Local, NaiveDate, NaiveDateTime, TimeZone, Utc};
use serde::Serialize;

const FITS_BLOCK: usize = 2880;
const FITS_CARD: usize = 80;
// A header longer than this is not a camera sub; stop rather than read pixel data.
const MAX_HEADER_BLOCKS: usize = 64;
const MAX_XISF_HEADER: usize = 4 * 1024 * 1024;

pub const FRAME_EXTENSIONS: [&str; 4] = ["fits", "fit", "fts", "xisf"];

pub fn is_frame_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| FRAME_EXTENSIONS.contains(&e.to_lowercase().as_str()))
        .unwrap_or(false)
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct FrameInfo {
    pub format: String,
    pub frame_type: String,
    /// UTC, RFC 3339.
    pub captured_at: Option<String>,
    pub exposure_seconds: Option<f64>,
    pub filter: Option<String>,
    pub gain: Option<f64>,
    pub offset: Option<f64>,
    pub sensor_temp_c: Option<f64>,
    pub binning: Option<i64>,
    pub object: Option<String>,
    pub telescope: Option<String>,
    pub camera: Option<String>,
    pub focal_length_mm: Option<f64>,
    pub ra_deg: Option<f64>,
    pub dec_deg: Option<f64>,
    pub width: Option<i64>,
    pub height: Option<i64>,
}

/// Header keywords, upper-case, with string values unquoted.
type Keywords = HashMap<String, String>;

pub fn read_frame(path: &Path) -> Result<FrameInfo, String> {
    let file = File::open(path).map_err(|e| format!("{}: {}", path.display(), e))?;
    let mut reader = BufReader::new(file);
    let mut signature = [0u8; 8];

    reader
        .read_exact(&mut signature)
        .map_err(|_| format!("{} is too short to be a FITS or XISF file", path.display()))?;

    if &signature == b"XISF0100" {
        read_xisf(&mut reader)
    } else if signature.starts_with(b"SIMPLE") {
        read_fits(&mut reader, &signature)
    } else {
        Err(format!("{} is not a FITS or XISF file", path.display()))
    }
}

// ---------------------------------------------------------------------------
// FITS
// ---------------------------------------------------------------------------

fn read_fits(reader: &mut impl Read, start: &[u8; 8]) -> Result<FrameInfo, String> {
    let mut keywords = Keywords::new();
    let mut block = vec![0u8; FITS_BLOCK];

    block[..8].copy_from_slice(start);
    reader.read_exact(&mut block[8..]).map_err(|_| "The FITS header is cut short".to_string())?;

    for index in 0..MAX_HEADER_BLOCKS {
        if index > 0 {
            reader.read_exact(&mut block).map_err(|_| "The FITS header has no END".to_string())?;
        }

        for card in block.chunks(FITS_CARD) {
            let card = String::from_utf8_lossy(card);
            let name = card.get(..8).unwrap_or("").trim().to_uppercase();

            if name == "END" {
                return Ok(interpret(&keywords, "fits", None));
            }

            if card.get(8..10) == Some("= ") {
                if let Some(value) = fits_value(&card[10..]) {
                    keywords.entry(name).or_insert(value);
                }
            }
        }
    }

    Err("The FITS header is too long to be a subframe".to_string())
}

// A value is a quoted string (with '' for a quote) or a literal, either followed by an optional /comment.
fn fits_value(raw: &str) -> Option<String> {
    let raw = raw.trim_start();

    if let Some(rest) = raw.strip_prefix('\'') {
        let mut out = String::new();
        let mut chars = rest.chars().peekable();

        while let Some(c) = chars.next() {
            if c == '\'' {
                if chars.peek() == Some(&'\'') {
                    chars.next();
                    out.push('\'');
                } else {
                    break;
                }
            } else {
                out.push(c);
            }
        }

        let out = out.trim_end().to_string();

        return (!out.is_empty()).then_some(out);
    }

    let value = raw.split('/').next().unwrap_or("").trim();

    (!value.is_empty()).then(|| value.to_string())
}

// ---------------------------------------------------------------------------
// XISF
// ---------------------------------------------------------------------------

fn read_xisf(reader: &mut impl Read) -> Result<FrameInfo, String> {
    let mut sizes = [0u8; 8];
    reader.read_exact(&mut sizes).map_err(|_| "The XISF header is cut short".to_string())?;

    let length = u32::from_le_bytes([sizes[0], sizes[1], sizes[2], sizes[3]]) as usize;

    if length == 0 || length > MAX_XISF_HEADER {
        return Err("The XISF header has an impossible length".to_string());
    }

    let mut xml = vec![0u8; length];
    reader.read_exact(&mut xml).map_err(|_| "The XISF header is cut short".to_string())?;

    let (keywords, properties) = parse_xisf_xml(&xml)?;

    Ok(interpret(&keywords, "xisf", Some(&properties)))
}

struct XisfProperties {
    values: HashMap<String, String>,
    image_type: Option<String>,
    geometry: Option<(i64, i64)>,
}

fn parse_xisf_xml(xml: &[u8]) -> Result<(Keywords, XisfProperties), String> {
    use quick_xml::events::Event;
    use quick_xml::reader::Reader;
    use quick_xml::{XmlVersion, escape::resolve_predefined_entity};

    // XISF headers are UTF-8; a stray byte in one keyword should not cost the whole header.
    let xml = String::from_utf8_lossy(xml);
    let mut reader = Reader::from_str(&xml);
    let mut keywords = Keywords::new();
    let mut props = XisfProperties { values: HashMap::new(), image_type: None, geometry: None };
    // A String property may hold its value as element text rather than an attribute. The text can
    // arrive in pieces (an entity such as &amp; is one of its own), so it is gathered until the tag closes.
    let mut open_property: Option<(String, String)> = None;
    let mut image_seen = false;

    loop {
        let event = reader.read_event().map_err(|e| format!("The XISF header is not valid XML: {}", e))?;

        match event {
            Event::Start(ref e) | Event::Empty(ref e) => {
                let is_start = matches!(event, Event::Start(_));
                let attrs: HashMap<String, String> = e
                    .attributes()
                    .flatten()
                    .filter_map(|a| {
                        let key = a.key.local_name().as_ref().to_string();
                        let value = a.normalized_value(XmlVersion::Implicit1_0).ok()?.to_string();
                        Some((key, value))
                    })
                    .collect();

                match e.local_name().as_ref() {
                    // Only the first image describes the frame; later ones are thumbnails or masks.
                    "Image" if !image_seen => {
                        image_seen = true;
                        props.image_type = attrs.get("imageType").cloned();
                        props.geometry = attrs.get("geometry").and_then(|g| {
                            let mut parts = g.split(':').map(|p| p.trim().parse::<i64>().ok());
                            Some((parts.next()??, parts.next()??))
                        });
                    }
                    "FITSKeyword" => {
                        if let (Some(name), Some(value)) = (attrs.get("name"), attrs.get("value")) {
                            if let Some(value) = fits_value(value) {
                                keywords.entry(name.trim().to_uppercase()).or_insert(value);
                            }
                        }
                    }
                    "Property" => {
                        if let Some(id) = attrs.get("id") {
                            if let Some(value) = attrs.get("value") {
                                props.values.insert(id.clone(), value.trim().to_string());
                            } else if is_start {
                                open_property = Some((id.clone(), String::new()));
                            }
                        }
                    }
                    _ => {}
                }
            }
            Event::Text(ref t) => {
                if let Some((_, text)) = &mut open_property {
                    text.push_str(&t.xml10_content());
                }
            }
            Event::CData(ref t) => {
                if let Some((_, text)) = &mut open_property {
                    text.push_str(&t.xml10_content());
                }
            }
            Event::GeneralRef(ref r) => {
                if let Some((_, text)) = &mut open_property {
                    if let Ok(Some(c)) = r.resolve_char_ref() {
                        text.push(c);
                    } else if let Some(known) = resolve_predefined_entity(r) {
                        text.push_str(known);
                    }
                }
            }
            Event::End(_) => {
                if let Some((id, text)) = open_property.take() {
                    props.values.insert(id, text.trim().to_string());
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }

    Ok((keywords, props))
}

// ---------------------------------------------------------------------------
// Turning keywords into a frame
// ---------------------------------------------------------------------------

fn interpret(k: &Keywords, format: &str, xisf: Option<&XisfProperties>) -> FrameInfo {
    let prop = |id: &str| xisf.and_then(|x| x.values.get(id)).filter(|v| !v.is_empty()).cloned();
    let text = |names: &[&str]| names.iter().find_map(|n| k.get(*n)).map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let number = |names: &[&str]| names.iter().find_map(|n| k.get(*n)?.trim().parse::<f64>().ok());

    let frame_type = text(&["IMAGETYP", "FRAME", "FRAMETYP"])
        .or_else(|| xisf.and_then(|x| x.image_type.clone()))
        .map(|t| normalize_frame_type(&t))
        .unwrap_or_else(|| "light".to_string());

    let captured_at = prop("Observation:Time:Start")
        .and_then(|v| parse_utc(&v))
        .or_else(|| text(&["DATE-OBS", "DATE_OBS"]).and_then(|v| parse_utc(&v)))
        .or_else(|| text(&["DATE-LOC"]).and_then(|v| parse_local(&v)))
        .map(|d| d.to_rfc3339_opts(chrono::SecondsFormat::Secs, true));

    let ra = number(&["RA", "OBJCTRA_DEG"])
        .or_else(|| text(&["OBJCTRA"]).and_then(|v| sexagesimal(&v)).map(|h| h * 15.0))
        .or_else(|| prop("Observation:Object:RA").and_then(|v| v.parse().ok()));
    let dec = number(&["DEC"])
        .or_else(|| text(&["OBJCTDEC"]).and_then(|v| sexagesimal(&v)))
        .or_else(|| prop("Observation:Object:Dec").and_then(|v| v.parse().ok()));

    let geometry = xisf.and_then(|x| x.geometry);

    FrameInfo {
        format: format.to_string(),
        frame_type,
        captured_at,
        exposure_seconds: number(&["EXPTIME", "EXPOSURE"])
            .or_else(|| prop("Instrument:ExposureTime").and_then(|v| v.parse().ok()))
            .filter(|s| *s >= 0.0),
        filter: text(&["FILTER", "FILTER1"]).or_else(|| prop("Instrument:Filter:Name")),
        gain: number(&["GAIN", "EGAIN_SETTING"]).or_else(|| prop("Instrument:Camera:Gain").and_then(|v| v.parse().ok())),
        offset: number(&["OFFSET", "BLKLEVEL"]),
        sensor_temp_c: number(&["CCD-TEMP", "CCD_TEMP", "SENSOR-TEMP"])
            .or_else(|| prop("Instrument:Sensor:Temperature").and_then(|v| v.parse().ok())),
        binning: number(&["XBINNING", "BINNING"]).map(|b| b as i64),
        object: text(&["OBJECT"]).or_else(|| prop("Observation:Object:Name")),
        telescope: text(&["TELESCOP"]).or_else(|| prop("Instrument:Telescope:Name")),
        camera: text(&["INSTRUME"]).or_else(|| prop("Instrument:Camera:Name")),
        focal_length_mm: number(&["FOCALLEN"])
            .or_else(|| prop("Instrument:Telescope:FocalLength").and_then(|v| v.parse::<f64>().ok()).map(|m| if m < 20.0 { m * 1000.0 } else { m }))
            .filter(|f| *f > 0.0),
        ra_deg: ra,
        dec_deg: dec,
        width: number(&["NAXIS1"]).map(|v| v as i64).or(geometry.map(|g| g.0)),
        height: number(&["NAXIS2"]).map(|v| v as i64).or(geometry.map(|g| g.1)),
    }
}

pub fn normalize_frame_type(raw: &str) -> String {
    let t = raw.to_lowercase().replace(['_', '-'], " ");

    let kind = if t.contains("flat") && t.contains("dark") {
        "dark flat"
    } else if t.contains("flat") {
        "flat"
    } else if t.contains("dark") {
        "dark"
    } else if t.contains("bias") || t.contains("zero") || t == "offset" {
        "bias"
    } else {
        "light"
    };

    kind.to_string()
}

const DATE_FORMATS: [&str; 3] = ["%Y-%m-%dT%H:%M:%S%.f", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S%.f"];

// FITS DATE-OBS is UTC; an explicit zone, if any, is respected.
fn parse_utc(value: &str) -> Option<DateTime<Utc>> {
    let value = value.trim();

    if let Ok(d) = DateTime::parse_from_rfc3339(value) {
        return Some(d.with_timezone(&Utc));
    }

    let bare = value.trim_end_matches('Z');

    DATE_FORMATS
        .iter()
        .find_map(|f| NaiveDateTime::parse_from_str(bare, f).ok())
        .or_else(|| NaiveDate::parse_from_str(bare, "%Y-%m-%d").ok()?.and_hms_opt(0, 0, 0))
        .map(|n| Utc.from_utc_datetime(&n))
}

fn parse_local(value: &str) -> Option<DateTime<Utc>> {
    let naive = DATE_FORMATS.iter().find_map(|f| NaiveDateTime::parse_from_str(value.trim(), f).ok())?;

    Local.from_local_datetime(&naive).earliest().map(|d| d.with_timezone(&Utc))
}

// "05 35 17.3", "+22:00:52" or "-05 23 28" to a decimal value.
fn sexagesimal(value: &str) -> Option<f64> {
    let value = value.trim();
    let negative = value.starts_with('-');
    let parts: Vec<f64> = value
        .trim_start_matches(['+', '-'])
        .split([' ', ':'])
        .filter(|p| !p.is_empty())
        .map(|p| p.parse::<f64>())
        .collect::<Result<_, _>>()
        .ok()?;

    if parts.is_empty() || parts.len() > 3 {
        return None;
    }

    let total = parts.iter().enumerate().map(|(i, p)| p / 60f64.powi(i as i32)).sum::<f64>();

    Some(if negative { -total } else { total })
}

/// The observing night a moment belongs to, as YYYY-MM-DD in local time.
/// A night runs noon to noon, so frames after midnight belong to the evening before.
pub fn night_of(captured_at: &str) -> Option<String> {
    let utc = DateTime::parse_from_rfc3339(captured_at).ok()?.with_timezone(&Local);

    Some((utc - chrono::Duration::hours(12)).format("%Y-%m-%d").to_string())
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::io::Write;

    pub fn fits_bytes(cards: &[&str]) -> Vec<u8> {
        let mut header = String::from(&format!("{:<80}", "SIMPLE  =                    T"));

        for card in cards {
            header.push_str(&format!("{:<80}", card));
        }

        header.push_str(&format!("{:<80}", "END"));

        while header.len() % FITS_BLOCK != 0 {
            header.push(' ');
        }

        let mut bytes = header.into_bytes();
        // Pixel data that must never be read as header.
        bytes.extend(std::iter::repeat_n(0xABu8, FITS_BLOCK));
        bytes
    }

    pub fn xisf_bytes(xml: &str) -> Vec<u8> {
        let mut bytes = b"XISF0100".to_vec();
        bytes.extend((xml.len() as u32).to_le_bytes());
        bytes.extend([0u8; 4]);
        bytes.extend(xml.as_bytes());
        bytes
    }

    pub fn write_temp(name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("astrotimeline-frames-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        std::fs::File::create(&path).unwrap().write_all(bytes).unwrap();
        path
    }

    #[test]
    fn reads_a_typical_nina_light_frame() {
        let path = write_temp(
            "M31_Ha_300s.fits",
            &fits_bytes(&[
                "BITPIX  =                   16 / Number of bits per data pixel",
                "NAXIS1  =                 6248",
                "NAXIS2  =                 4176",
                "IMAGETYP= 'LIGHT'              / Type of exposure",
                "EXPTIME =                300.0 / [s] Exposure duration",
                "DATE-OBS= '2024-10-05T22:13:51.123' / Time of observation (UTC)",
                "FILTER  = 'Ha      '",
                "GAIN    =                  100",
                "OFFSET  =                   50",
                "CCD-TEMP=                -10.2",
                "XBINNING=                    1",
                "OBJECT  = 'M 31'",
                "TELESCOP= 'RedCat 51'",
                "INSTRUME= 'ZWO ASI2600MM Pro'",
                "FOCALLEN=                  250",
                "OBJCTRA = '00 42 44'",
                "OBJCTDEC= '+41 16 09'",
                "COMMENT this card has no value",
            ]),
        );

        let f = read_frame(&path).unwrap();

        assert_eq!(f.format, "fits");
        assert_eq!(f.frame_type, "light");
        assert_eq!(f.exposure_seconds, Some(300.0));
        assert_eq!(f.captured_at.as_deref(), Some("2024-10-05T22:13:51Z"));
        assert_eq!(f.filter.as_deref(), Some("Ha"));
        assert_eq!((f.gain, f.offset, f.sensor_temp_c, f.binning), (Some(100.0), Some(50.0), Some(-10.2), Some(1)));
        assert_eq!(f.object.as_deref(), Some("M 31"));
        assert_eq!(f.telescope.as_deref(), Some("RedCat 51"));
        assert_eq!(f.camera.as_deref(), Some("ZWO ASI2600MM Pro"));
        assert_eq!((f.width, f.height), (Some(6248), Some(4176)));
        assert!((f.ra_deg.unwrap() - 10.6833).abs() < 0.01);
        assert!((f.dec_deg.unwrap() - 41.269).abs() < 0.01);
    }

    #[test]
    fn quotes_inside_strings_and_slashes_in_comments() {
        assert_eq!(fits_value("'O''Neil' / name"), Some("O'Neil".to_string()));
        assert_eq!(fits_value("   -3.5 / a/b"), Some("-3.5".to_string()));
        assert_eq!(fits_value("''"), None);
    }

    #[test]
    fn frame_types_from_different_capture_programs() {
        for (raw, kind) in [
            ("Light Frame", "light"),
            ("LIGHT", "light"),
            ("Dark Frame", "dark"),
            ("Flat Field", "flat"),
            ("DARKFLAT", "dark flat"),
            ("Bias Frame", "bias"),
            ("Offset", "bias"),
        ] {
            assert_eq!(normalize_frame_type(raw), kind, "{}", raw);
        }
    }

    #[test]
    fn a_header_without_end_is_refused_instead_of_reading_pixels() {
        let mut bytes = fits_bytes(&["EXPTIME =  10"]);
        let text = String::from_utf8_lossy(&bytes[..FITS_BLOCK]).replace("END ", "XXX ");
        bytes.splice(..FITS_BLOCK, text.into_bytes());
        let path = write_temp("broken.fits", &bytes);

        assert!(read_frame(&path).is_err());
    }

    #[test]
    fn not_a_frame_is_refused() {
        let path = write_temp("photo.fits", b"\x89PNG\r\n\x1a\n not fits at all");

        assert!(read_frame(&path).is_err());
    }

    #[test]
    fn reads_an_xisf_frame_from_keywords_and_properties() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<xisf version="1.0" xmlns="http://www.pixinsight.com/xisf">
  <Image geometry="4144:2822:1" sampleFormat="UInt16" imageType="Light" location="attachment:4096:23390336">
    <Property id="Instrument:ExposureTime" type="Float32" value="120"/>
    <Property id="Instrument:Filter:Name" type="String">OIII &amp; H&#946;</Property>
    <Property id="Observation:Time:Start" type="TimePoint" value="2024-03-02T01:10:00Z"/>
    <Property id="Observation:Object:Name" type="String">NGC 2244</Property>
    <FITSKeyword name="GAIN" value="139" comment="Sensor gain"/>
    <FITSKeyword name="TELESCOP" value="'Esprit 100'" comment=""/>
    <FITSKeyword name="INSTRUME" value="'ASI294MM &amp; EFW'" comment=""/>
    <FITSKeyword name="CCD-TEMP" value="-15" comment=""/>
  </Image>
  <Image geometry="100:50:1" imageType="Flat" location="attachment:1:1"/>
</xisf>"#;
        let path = write_temp("frame.xisf", &xisf_bytes(xml));

        let f = read_frame(&path).unwrap();

        assert_eq!(f.format, "xisf");
        assert_eq!(f.frame_type, "light");
        assert_eq!(f.exposure_seconds, Some(120.0));
        assert_eq!(f.filter.as_deref(), Some("OIII & Hβ"));
        assert_eq!(f.captured_at.as_deref(), Some("2024-03-02T01:10:00Z"));
        assert_eq!(f.object.as_deref(), Some("NGC 2244"));
        assert_eq!(f.gain, Some(139.0));
        assert_eq!(f.telescope.as_deref(), Some("Esprit 100"));
        assert_eq!(f.camera.as_deref(), Some("ASI294MM & EFW"));
        assert_eq!(f.sensor_temp_c, Some(-15.0));
        assert_eq!((f.width, f.height), (Some(4144), Some(2822)));
    }

    #[test]
    fn frames_after_midnight_belong_to_the_evening_before() {
        let evening = Local.with_ymd_and_hms(2024, 3, 1, 22, 0, 0).unwrap().with_timezone(&Utc).to_rfc3339();
        let small_hours = Local.with_ymd_and_hms(2024, 3, 2, 3, 0, 0).unwrap().with_timezone(&Utc).to_rfc3339();

        assert_eq!(night_of(&evening).as_deref(), Some("2024-03-01"));
        assert_eq!(night_of(&small_hours).as_deref(), Some("2024-03-01"));
    }
}
