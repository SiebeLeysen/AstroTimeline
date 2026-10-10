use chrono::{DateTime, Datelike, NaiveDate, Utc};
use reqwest::Client;
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

use crate::settings_repository::{self, Settings};

#[derive(Serialize, Clone)]
pub struct CelestialEvent {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub date: String,
    pub description: String,
    pub source: String,
    // False when only the day is known and the time is a placeholder.
    pub has_time: bool,
    pub visible: Option<bool>,
    pub visibility_note: String,
}

const USNO: &str = "https://aa.usno.navy.mil/api";
const ASTRONOMY_API: &str = "https://api.astronomyapi.com/api/v2";

// Typical annual peaks (month, day, name, ZHR, radiant declination in degrees).
// Dates vary by about a day per year.
const METEOR_SHOWERS: &[(u32, u32, &str, u32, f64)] = &[
    (1, 3, "Quadrantids", 110, 49.0),
    (4, 22, "Lyrids", 18, 34.0),
    (5, 6, "Eta Aquariids", 50, -1.0),
    (7, 30, "Southern Delta Aquariids", 25, -16.0),
    (8, 12, "Perseids", 100, 58.0),
    (10, 8, "Draconids", 10, 54.0),
    (10, 21, "Orionids", 20, 16.0),
    (11, 5, "Southern Taurids", 5, 13.0),
    (11, 12, "Northern Taurids", 5, 22.0),
    (11, 17, "Leonids", 15, 22.0),
    (12, 14, "Geminids", 150, 33.0),
    (12, 22, "Ursids", 10, 76.0),
];

fn make_event(
    kind: &str,
    title: String,
    date: DateTime<Utc>,
    description: String,
    source: &str,
) -> CelestialEvent {
    CelestialEvent {
        id: format!("event-{}-{}", kind, date.timestamp()),
        kind: kind.to_string(),
        title,
        date: date.to_rfc3339(),
        description,
        source: source.to_string(),
        has_time: true,
        visible: None,
        visibility_note: String::new(),
    }
}

fn month_name(month: u32) -> &'static str {
    [
        "January", "February", "March", "April", "May", "June", "July",
        "August", "September", "October", "November", "December",
    ]
    .get(month.saturating_sub(1) as usize)
    .copied()
    .unwrap_or("")
}

fn title_case(s: &str) -> String {
    s.split(|c: char| c == '_' || c.is_whitespace())
        .filter(|w| !w.is_empty())
        .map(|w| {
            let mut chars = w.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn usno_datetime(item: &Value) -> Option<DateTime<Utc>> {
    let year = item["year"].as_i64()? as i32;
    let month = item["month"].as_u64()? as u32;
    let day = item["day"].as_u64()? as u32;

    // Items without a time (eclipse lists) are placed at noon UT.
    let (hour, minute) = item["time"]
        .as_str()
        .and_then(|t| t.split_once(':'))
        .and_then(|(h, m)| Some((h.trim().parse().ok()?, m.trim().parse().ok()?)))
        .unwrap_or((12, 0));

    Some(
        NaiveDate::from_ymd_opt(year, month, day)?
            .and_hms_opt(hour, minute, 0)?
            .and_utc(),
    )
}

async fn get_json(request: reqwest::RequestBuilder) -> Result<Value, String> {
    request
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json::<Value>()
        .await
        .map_err(|e| e.to_string())
}

fn meteor_showers(now: DateTime<Utc>, latitude: Option<f64>) -> Vec<CelestialEvent> {
    let mut events = Vec::new();

    for year in [now.year(), now.year() + 1] {
        for (month, day, name, zhr, declination) in METEOR_SHOWERS {
            let Some(date) = NaiveDate::from_ymd_opt(year, *month, *day)
                .and_then(|d| d.and_hms_opt(12, 0, 0))
                .map(|d| d.and_utc())
            else {
                continue;
            };

            if date < now {
                continue;
            }

            let mut event = make_event(
                "meteor_shower",
                format!("{} Peak", name),
                date,
                format!(
                    "Meteor shower maximum, ZHR about {}. Typical peak date, may shift by a day.",
                    zhr
                ),
                "Typical annual peak dates",
            );

            event.has_time = false;

            match latitude {
                // The radiant climbs above the horizon at some hour of the night.
                Some(lat) => {
                    let max_altitude = 90.0 - (lat - declination).abs();

                    event.visible = Some(max_altitude > 0.0);
                    event.visibility_note = if max_altitude > 0.0 {
                        format!("Radiant reaches {:.0}\u{b0} altitude at your latitude", max_altitude)
                    } else {
                        "Radiant stays below the horizon at your latitude".to_string()
                    };
                }
                None => {
                    event.visibility_note =
                        "Set your location in Settings to check visibility".to_string();
                }
            }

            events.push(event);
        }
    }

    events
}

async fn usno_moon_phases(
    client: &Client,
    now: DateTime<Utc>,
) -> Result<Vec<CelestialEvent>, String> {
    let url = format!(
        "{}/moon/phases/date?date={}-{}-{}&nump=48",
        USNO,
        now.year(),
        now.month(),
        now.day()
    );

    let json = get_json(client.get(url)).await?;
    let mut events = Vec::new();

    for item in json["phasedata"].as_array().into_iter().flatten() {
        let phase = item["phase"]
            .as_str()
            .unwrap_or_default()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");

        if phase != "Full Moon" && phase != "New Moon" {
            continue;
        }

        let Some(date) = usno_datetime(item) else { continue };

        if date < now {
            continue;
        }

        let description = if phase == "Full Moon" {
            "Bright sky, best for narrowband imaging."
        } else {
            "Darkest skies, best for deep sky imaging."
        };

        events.push(make_event(
            "moon_phase",
            phase,
            date,
            description.to_string(),
            "US Naval Observatory",
        ));
    }

    Ok(events)
}

async fn usno_seasons(
    client: &Client,
    now: DateTime<Utc>,
) -> Result<Vec<CelestialEvent>, String> {
    let mut events = Vec::new();

    for year in [now.year(), now.year() + 1] {
        let json = get_json(client.get(format!("{}/seasons?year={}", USNO, year))).await?;

        for item in json["data"].as_array().into_iter().flatten() {
            let Some(date) = usno_datetime(item) else { continue };

            if date < now {
                continue;
            }

            let phenom = item["phenom"].as_str().unwrap_or_default();

            let title = match phenom {
                "Equinox" | "Solstice" => {
                    format!("{} {}", month_name(date.month()), phenom)
                }
                other => other.to_string(),
            };

            events.push(make_event(
                "season",
                title,
                date,
                "Earth's seasons and apsides.".to_string(),
                "US Naval Observatory",
            ));
        }
    }

    Ok(events)
}

// Global list, used when no AstronomyAPI credentials are configured.
async fn usno_solar_eclipses(
    client: &Client,
    now: DateTime<Utc>,
) -> Result<Vec<CelestialEvent>, String> {
    let mut events = Vec::new();

    for year in [now.year(), now.year() + 1] {
        let json = get_json(client.get(format!("{}/eclipses/solar/year?year={}", USNO, year))).await?;

        for item in json["eclipses_in_year"].as_array().into_iter().flatten() {
            let Some(date) = usno_datetime(item) else { continue };

            if date < now {
                continue;
            }

            let full = item["event"].as_str().unwrap_or("Solar Eclipse");
            let title = full.split(" of ").next().unwrap_or(full).to_string();

            let mut event = make_event(
                "eclipse",
                title,
                date,
                format!("{}.", full),
                "US Naval Observatory",
            );

            event.has_time = false;
            event.visibility_note =
                "Global event. Add AstronomyAPI keys in Settings to check your location".to_string();

            events.push(event);
        }
    }

    Ok(events)
}

async fn astronomy_api_eclipses(
    client: &Client,
    settings: &Settings,
    now: DateTime<Utc>,
) -> Result<Vec<CelestialEvent>, String> {
    let from = now.format("%Y-%m-%d").to_string();
    let to = (now + chrono::Duration::days(365)).format("%Y-%m-%d").to_string();
    let mut events = Vec::new();

    for body in ["sun", "moon"] {
        let request = client
            .get(format!("{}/bodies/events/{}", ASTRONOMY_API, body))
            .basic_auth(&settings.astronomy_api_id, Some(&settings.astronomy_api_secret))
            .query(&[
                ("latitude", settings.latitude.as_str()),
                ("longitude", settings.longitude.as_str()),
                ("elevation", settings.elevation.as_str()),
                ("from_date", from.as_str()),
                ("to_date", to.as_str()),
                ("time", "00:00:00"),
                ("output", "rows"),
            ]);

        let json = get_json(request).await?;

        for row in json["data"]["rows"].as_array().into_iter().flatten() {
            for raw in row["events"].as_array().into_iter().flatten() {
                let kind = raw["type"].as_str().unwrap_or("eclipse");

                let Some(date) = raw["eventHighlights"]["peak"]["date"]
                    .as_str()
                    .and_then(|d| DateTime::parse_from_rfc3339(d).ok())
                    .map(|d| d.with_timezone(&Utc))
                else {
                    continue;
                };

                if date < now {
                    continue;
                }

                let mut description = String::from("Peak as seen from your location.");

                if let Some(obscuration) = raw["extraInfo"]["obscuration"].as_f64() {
                    description = format!(
                        "Peak as seen from your location, obscuration {:.0}%.",
                        obscuration * 100.0
                    );
                }

                let mut event = make_event(
                    "eclipse",
                    title_case(kind),
                    date,
                    description,
                    "AstronomyAPI",
                );

                if let Some(altitude) = raw["eventHighlights"]["peak"]["altitude"].as_f64() {
                    event.visible = Some(altitude > 0.0);
                    event.visibility_note = if altitude > 0.0 {
                        format!("{:.0}\u{b0} above the horizon at peak", altitude)
                    } else {
                        format!("{:.0}\u{b0} below the horizon at peak", -altitude)
                    };
                }

                events.push(event);
            }
        }
    }

    Ok(events)
}

pub async fn fetch_events() -> Result<Vec<CelestialEvent>, String> {
    // Read before any await: the SQLite connection must not live across one.
    let settings = settings_repository::load().map_err(|e| e.to_string())?;

    let client = Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("AstroTimeline")
        .build()
        .map_err(|e| e.to_string())?;

    let now = Utc::now();

    let mut events = meteor_showers(now, settings.latitude.trim().parse::<f64>().ok());
    let mut errors: Vec<String> = Vec::new();

    let mut collect = |source: &str, result: Result<Vec<CelestialEvent>, String>| match result {
        Ok(found) => events.extend(found),
        Err(e) => errors.push(format!("{}: {}", source, e)),
    };

    collect("Moon phases", usno_moon_phases(&client, now).await);
    collect("Seasons", usno_seasons(&client, now).await);

    let has_astronomy_api = !settings.astronomy_api_id.is_empty()
        && !settings.astronomy_api_secret.is_empty()
        && !settings.latitude.is_empty()
        && !settings.longitude.is_empty();

    if has_astronomy_api {
        collect(
            "AstronomyAPI",
            astronomy_api_eclipses(&client, &settings, now).await,
        );
    } else {
        collect("Solar eclipses", usno_solar_eclipses(&client, now).await);
    }

    // Meteor showers are bundled, so a failure of every online source is not fatal.
    if !errors.is_empty() {
        eprintln!("Event sources failed: {}", errors.join("; "));
    }

    events.sort_by(|a, b| a.date.cmp(&b.date));

    Ok(events)
}
