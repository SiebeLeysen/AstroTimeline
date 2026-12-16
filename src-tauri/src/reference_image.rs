// Reference photo lookups and thumbnails from Wikimedia, fetched here rather than by the web
// view: in the macOS web view these requests took from 12 s to most of a minute, while the
// same ones finish in a fraction of a second over a plain HTTPS client.
use std::sync::OnceLock;
use std::time::Duration;

use base64::{Engine, engine::general_purpose};

const MAX_BYTES: usize = 3_000_000;
const HOSTS: [&str; 2] = ["upload.wikimedia.org", "thumb.wikimedia.org"];

fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(4))
                .timeout(Duration::from_secs(10))
                // Wikimedia asks automated clients for a descriptive agent.
                .user_agent("AstroTimeline/1.0 (https://github.com/SiebeLeysen/AstroTimeline)")
                .build()
                .map_err(|error| error.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

// Only Wikimedia's image hosts over HTTPS, so the page cannot use this to fetch anything else.
fn checked_url(url: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url).map_err(|_| "Invalid reference image address".to_string())?;
    if parsed.scheme() != "https" || !parsed.host_str().is_some_and(|host| HOSTS.contains(&host)) {
        return Err("Reference images may only come from Wikimedia".into());
    }
    Ok(parsed)
}

fn data_url(bytes: &[u8]) -> Result<String, String> {
    let mime = match image::guess_format(bytes) {
        Ok(image::ImageFormat::Jpeg) => "image/jpeg",
        Ok(image::ImageFormat::Png) => "image/png",
        Ok(image::ImageFormat::WebP) => "image/webp",
        _ => return Err("The reference image is not a JPEG, PNG or WebP".into()),
    };
    Ok(format!("data:{mime};base64,{}", general_purpose::STANDARD.encode(bytes)))
}

#[tauri::command]
pub async fn load_reference_image(url: String) -> Result<String, String> {
    let url = checked_url(&url)?;
    let response = client()?
        .get(url)
        .send()
        .await
        .map_err(|error| error.to_string())?
        .error_for_status()
        .map_err(|error| error.to_string())?;
    if response.content_length().is_some_and(|length| length as usize > MAX_BYTES) {
        return Err("The reference image is too large".into());
    }
    let bytes = response.bytes().await.map_err(|error| error.to_string())?;
    if bytes.len() > MAX_BYTES {
        return Err("The reference image is too large".into());
    }
    data_url(&bytes)
}

#[derive(serde::Serialize)]
pub struct CommonsReply {
    status: u16,
    retry_after: Option<String>,
    body: String,
}

// The Wikimedia Commons API, for the reference photo lookup. The host is fixed; the page only
// supplies the query string.
#[tauri::command]
pub async fn commons_query(query: String) -> Result<CommonsReply, String> {
    let mut url = reqwest::Url::parse("https://commons.wikimedia.org/w/api.php").map_err(|e| e.to_string())?;
    url.set_query(Some(&query));
    let response = client()?.get(url).send().await.map_err(|error| error.to_string())?;
    let status = response.status().as_u16();
    let retry_after = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let bytes = response.bytes().await.map_err(|error| error.to_string())?;
    if bytes.len() > MAX_BYTES {
        return Err("The Wikimedia Commons answer is too large".into());
    }
    Ok(CommonsReply { status, retry_after, body: String::from_utf8_lossy(&bytes).into_owned() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_https_wikimedia_image_hosts_are_fetched() {
        assert!(checked_url("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/M44.jpg/250px-M44.jpg").is_ok());
        assert!(checked_url("http://upload.wikimedia.org/x.jpg").is_err());
        assert!(checked_url("https://upload.wikimedia.org.example.com/x.jpg").is_err());
        assert!(checked_url("https://localhost/x.jpg").is_err());
        assert!(checked_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn hands_back_only_real_images() {
        let mut png = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgb8(2, 2).write_to(&mut png, image::ImageFormat::Png).unwrap();
        assert!(data_url(png.get_ref()).unwrap().starts_with("data:image/png;base64,"));
        assert!(data_url(b"<html>").is_err());
    }
}
