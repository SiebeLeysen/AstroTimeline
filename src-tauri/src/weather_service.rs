use reqwest::Client;
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

#[derive(Serialize)]
pub struct WeatherHour {
    pub time: i64,
    pub cloud_cover: Option<f64>,
    pub cloud_low: Option<f64>,
    pub cloud_mid: Option<f64>,
    pub cloud_high: Option<f64>,
    pub humidity: Option<f64>,
    pub wind_speed: Option<f64>,
    pub weather_code: Option<f64>,
    pub temperature: Option<f64>,
    pub dew_point: Option<f64>,
    pub visibility: Option<f64>,
    pub precipitation_probability: Option<f64>,
}

#[derive(Serialize)]
pub struct WeatherForecast {
    pub timezone: String,
    pub hours: Vec<WeatherHour>,
}

fn series(hourly: &Value, key: &str) -> Vec<Option<f64>> {
    hourly[key]
        .as_array()
        .map(|values| values.iter().map(|v| v.as_f64()).collect())
        .unwrap_or_default()
}

// Open-Meteo, free for non-commercial use without a key.
pub async fn fetch_weather(latitude: f64, longitude: f64) -> Result<WeatherForecast, String> {
    let client = Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("AstroTimeline")
        .build()
        .map_err(|e| e.to_string())?;

    let json: Value = client
        .get("https://api.open-meteo.com/v1/forecast")
        .query(&[
            ("latitude", latitude.to_string()),
            ("longitude", longitude.to_string()),
            (
                "hourly",
                "cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,relative_humidity_2m,wind_speed_10m,temperature_2m,dew_point_2m,visibility,precipitation_probability,weather_code"
                    .to_string(),
            ),
            ("timezone", "auto".to_string()),
            ("timeformat", "unixtime".to_string()),
            ("wind_speed_unit", "ms".to_string()),
            ("forecast_days", "7".to_string()),
        ])
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;

    let hourly = &json["hourly"];

    let times: Vec<i64> = hourly["time"]
        .as_array()
        .map(|t| t.iter().filter_map(|v| v.as_i64()).collect())
        .unwrap_or_default();

    if times.is_empty() {
        return Err("The weather service returned no hourly data".to_string());
    }

    let cloud_cover = series(hourly, "cloud_cover");
    let cloud_low = series(hourly, "cloud_cover_low");
    let cloud_mid = series(hourly, "cloud_cover_mid");
    let cloud_high = series(hourly, "cloud_cover_high");
    let humidity = series(hourly, "relative_humidity_2m");
    let wind_speed = series(hourly, "wind_speed_10m");
    let weather_code = series(hourly, "weather_code");
    let temperature = series(hourly, "temperature_2m");
    let dew_point = series(hourly, "dew_point_2m");
    let visibility = series(hourly, "visibility");
    let precipitation = series(hourly, "precipitation_probability");

    let at = |values: &Vec<Option<f64>>, i: usize| values.get(i).copied().flatten();

    let hours = times
        .iter()
        .enumerate()
        .map(|(i, time)| WeatherHour {
            time: *time,
            cloud_cover: at(&cloud_cover, i),
            cloud_low: at(&cloud_low, i),
            cloud_mid: at(&cloud_mid, i),
            cloud_high: at(&cloud_high, i),
            humidity: at(&humidity, i),
            wind_speed: at(&wind_speed, i),
            weather_code: at(&weather_code, i),
            temperature: at(&temperature, i),
            dew_point: at(&dew_point, i),
            visibility: at(&visibility, i),
            precipitation_probability: at(&precipitation, i),
        })
        .collect();

    Ok(WeatherForecast {
        timezone: json["timezone"].as_str().unwrap_or("").to_string(),
        hours,
    })
}
