use chrono::NaiveDateTime;
use exif::{Exif, In, Reader, Tag, Value};
use std::{fs::File, io::BufReader};

#[derive(Default)]
pub struct ExifData {
    pub capture_date: Option<String>,
    pub exposure_seconds: Option<f64>,
    pub equipment: Option<String>,
    pub location: Option<String>,
}

fn ascii(exif: &Exif, tag: Tag) -> Option<String> {
    let field = exif.get_field(tag, In::PRIMARY)?;

    let Value::Ascii(parts) = &field.value else {
        return None;
    };

    let text = String::from_utf8_lossy(parts.first()?)
        .trim_matches(char::from(0))
        .trim()
        .to_string();

    (!text.is_empty()).then_some(text)
}

fn rationals(exif: &Exif, tag: Tag) -> Option<Vec<f64>> {
    let field = exif.get_field(tag, In::PRIMARY)?;

    let Value::Rational(values) = &field.value else {
        return None;
    };

    Some(values.iter().map(|r| r.to_f64()).collect())
}

fn gps_coordinate(exif: &Exif, value: Tag, reference: Tag, negative: &str) -> Option<f64> {
    let parts = rationals(exif, value)?;

    if parts.len() < 3 {
        return None;
    }

    let degrees = parts[0] + parts[1] / 60.0 + parts[2] / 3600.0;

    Some(if ascii(exif, reference).as_deref() == Some(negative) {
        -degrees
    } else {
        degrees
    })
}

fn capture_date(exif: &Exif) -> Option<String> {
    let raw = ascii(exif, Tag::DateTimeOriginal).or_else(|| ascii(exif, Tag::DateTime))?;

    NaiveDateTime::parse_from_str(&raw, "%Y:%m:%d %H:%M:%S")
        .ok()
        .map(|d| d.format("%Y-%m-%dT%H:%M:%S").to_string())
}

fn equipment(exif: &Exif) -> Option<String> {
    let make = ascii(exif, Tag::Make);
    let model = ascii(exif, Tag::Model);
    let lens = ascii(exif, Tag::LensModel);

    // Many cameras repeat the make inside the model name.
    let camera = match (make, model) {
        (Some(make), Some(model)) if model.starts_with(&make) => Some(model),
        (Some(make), Some(model)) => Some(format!("{} {}", make, model)),
        (make, model) => make.or(model),
    };

    let parts: Vec<String> = [camera, lens].into_iter().flatten().collect();

    (!parts.is_empty()).then(|| parts.join(", "))
}

fn location(exif: &Exif) -> Option<String> {
    let lat = gps_coordinate(exif, Tag::GPSLatitude, Tag::GPSLatitudeRef, "S")?;
    let lon = gps_coordinate(exif, Tag::GPSLongitude, Tag::GPSLongitudeRef, "W")?;

    Some(format!("{:.4}, {:.4}", lat, lon))
}

// Returns empty data for files without EXIF (common for stacked PNG/TIFF output).
pub fn read(path: &str) -> ExifData {
    let Ok(file) = File::open(path) else {
        return ExifData::default();
    };

    let Ok(exif) = Reader::new().read_from_container(&mut BufReader::new(file)) else {
        return ExifData::default();
    };

    ExifData {
        capture_date: capture_date(&exif),
        exposure_seconds: rationals(&exif, Tag::ExposureTime)
            .and_then(|v| v.first().copied())
            .filter(|s| *s > 0.0),
        equipment: equipment(&exif),
        location: location(&exif),
    }
}
