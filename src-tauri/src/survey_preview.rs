use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

use base64::{Engine, engine::general_purpose};
use serde::{Deserialize, Serialize};

use crate::database::app_data_dir;

const MAX_IMAGE_BYTES: u64 = 2_000_000;
// Over wide fields DSS2 is resampled so coarsely that faint stars average into the sky and
// star clusters come out black. The Mellinger mosaic, made for wide fields, keeps them; it is
// fainter on nebulae, so the frontend asks for it (wide_field) only for clusters.
const MAX_CACHE_BYTES: u64 = ((MAX_IMAGE_BYTES + 2) / 3) * 4 + 4096;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum SurveySource {
    Cds,
    Skyview,
    Unwise,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct SurveyPreview {
    pub data: String,
    pub source: SurveySource,
}

#[derive(Deserialize, Serialize)]
struct CachedPreview {
    request: String,
    preview: SurveyPreview,
}

struct SurveyRequest {
    ra_deg: f64,
    dec_deg: f64,
    fov_arcmin: f64,
    size: u32,
    wide_field: bool,
}

impl SurveyRequest {
    fn new(ra_deg: f64, dec_deg: f64, fov_arcmin: f64, size: u32) -> Result<Self, String> {
        if !ra_deg.is_finite() || !(0.0..=360.0).contains(&ra_deg) {
            return Err("Invalid survey right ascension".into());
        }
        if !dec_deg.is_finite() || !(-90.0..=90.0).contains(&dec_deg) {
            return Err("Invalid survey declination".into());
        }
        if !fov_arcmin.is_finite() || !(20.0..=600.0).contains(&fov_arcmin) {
            return Err("Invalid survey field of view".into());
        }
        if !(32..=1024).contains(&size) {
            return Err("Invalid survey image size".into());
        }

        Ok(Self { ra_deg, dec_deg, fov_arcmin, size, wide_field: false })
    }

    fn wide(mut self, wide_field: Option<bool>) -> Self {
        self.wide_field = wide_field.unwrap_or(false);
        self
    }

    fn key(&self) -> String {
        let key = format!(
            "{:.5}:{:.5}:{:.4}:{}",
            self.ra_deg, self.dec_deg, self.fov_arcmin / 60.0, self.size
        );
        // Earlier DSS2 keys stay as they were, so their cached copies remain valid.
        if self.wide_field { format!("{key}:mellinger") } else { key }
    }

    fn colour_hips(&self) -> &'static str {
        if self.wide_field { "CDS/P/Mellinger/color" } else { "CDS/P/DSS2/color" }
    }

    fn url(&self, source: SurveySource) -> Result<reqwest::Url, String> {
        let url = match source {
            SurveySource::Cds => "https://alasky.cds.unistra.fr/hips-image-services/hips2fits",
            SurveySource::Skyview => "https://skyview.gsfc.nasa.gov/current/cgi/runquery.pl",
            SurveySource::Unwise => return Err("Infrared survey previews are disabled".into()),
        };
        let mut url = reqwest::Url::parse(url).map_err(|error| error.to_string())?;
        let ra = format!("{:.5}", self.ra_deg);
        let dec = format!("{:.5}", self.dec_deg);
        let fov = format!("{:.4}", self.fov_arcmin / 60.0);
        let size = self.size.to_string();

        match source {
            SurveySource::Cds => {
                url.query_pairs_mut()
                    .append_pair("hips", self.colour_hips())
                    .append_pair("width", &size)
                    .append_pair("height", &size)
                    .append_pair("fov", &fov)
                    .append_pair("projection", "TAN")
                    .append_pair("coordsys", "icrs")
                    .append_pair("ra", &ra)
                    .append_pair("dec", &dec)
                    .append_pair("format", "jpg");
            }
            SurveySource::Skyview => {
                url.query_pairs_mut()
                    .append_pair("Position", &format!("{ra},{dec}"))
                    .append_pair("Survey", "DSS2 Red")
                    .append_pair("pixels", &size)
                    .append_pair("size", &fov)
                    .append_pair("Return", "JPEG");
            }
            SurveySource::Unwise => return Err("Infrared survey previews are disabled".into()),
        }
        Ok(url)
    }
}

fn cache_dir() -> Result<PathBuf, String> {
    Ok(app_data_dir()?.join("survey_previews"))
}

fn cache_file(dir: &Path, request: &SurveyRequest, source: SurveySource) -> PathBuf {
    let mut hasher = DefaultHasher::new();
    request.key().hash(&mut hasher);
    source.hash(&mut hasher);
    dir.join(format!("{:016x}.json", hasher.finish()))
}

fn validate_image(bytes: &[u8], size: u32) -> Result<(), String> {
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err("Survey image is too large".into());
    }
    if image::guess_format(bytes).map_err(|error| error.to_string())? != image::ImageFormat::Jpeg {
        return Err("Survey response is not a JPEG image".into());
    }
    let dimensions = image::ImageReader::with_format(Cursor::new(bytes), image::ImageFormat::Jpeg)
        .into_dimensions()
        .map_err(|error| error.to_string())?;
    if dimensions != (size, size) {
        return Err(format!("Unexpected survey image dimensions: {dimensions:?}"));
    }
    image::load_from_memory_with_format(bytes, image::ImageFormat::Jpeg)
        .map_err(|error| format!("Could not decode survey image: {error}"))?;
    Ok(())
}

fn read_source(
    dir: &Path,
    request: &SurveyRequest,
    source: SurveySource,
) -> Result<Option<SurveyPreview>, String> {
    let file = cache_file(dir, request, source);
    let metadata = match fs::metadata(&file) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("Could not inspect survey cache: {error}")),
    };
    if metadata.len() > MAX_CACHE_BYTES {
        return Err("Survey cache is too large".into());
    }
    let bytes = match fs::read(file) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("Could not read survey cache: {error}")),
    };
    let cached: CachedPreview = serde_json::from_slice(&bytes)
        .map_err(|error| format!("Invalid survey cache: {error}"))?;
    if cached.request != request.key() {
        return Err("Survey cache does not match the requested field".into());
    }
    if cached.preview.source != source {
        return Err("Survey cache does not match the requested source".into());
    }
    let image = general_purpose::STANDARD
        .decode(&cached.preview.data)
        .map_err(|error| format!("Invalid cached survey image: {error}"))?;
    validate_image(&image, request.size)?;
    Ok(Some(cached.preview))
}

fn read_cached(dir: &Path, request: &SurveyRequest) -> Result<Option<SurveyPreview>, String> {
    let mut last_error = None;
    for source in [SurveySource::Cds, SurveySource::Skyview] {
        match read_source(dir, request, source) {
            Ok(Some(preview)) => return Ok(Some(preview)),
            Ok(None) => {}
            Err(error) => {
                eprintln!("Could not read {source:?} survey cache: {error}");
                last_error = Some(error);
            }
        }
    }
    match last_error {
        Some(error) => Err(error),
        None => Ok(None),
    }
}

fn write_cached(dir: &Path, request: &SurveyRequest, preview: &SurveyPreview) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|error| format!("Could not create survey cache: {error}"))?;
    let bytes = serde_json::to_vec(&CachedPreview {
        request: request.key(),
        preview: preview.clone(),
    })
    .map_err(|error| format!("Could not encode survey cache: {error}"))?;
    let temporary = dir.join(format!("{}.tmp", uuid::Uuid::new_v4()));
    fs::write(&temporary, bytes).map_err(|error| format!("Could not write survey cache: {error}"))?;
    if let Err(error) = fs::rename(&temporary, cache_file(dir, request, preview.source)) {
        if let Err(cleanup_error) = fs::remove_file(&temporary) {
            eprintln!("Could not remove temporary survey cache: {cleanup_error}");
        }
        return Err(format!("Could not finish survey cache: {error}"));
    }
    Ok(())
}

fn remove_cached(dir: &Path, request: &SurveyRequest, source: SurveySource) -> Result<(), String> {
    match fs::remove_file(cache_file(dir, request, source)) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("Could not remove survey cache: {error}")),
    }
}

fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(3))
                .timeout(Duration::from_secs(8))
                .user_agent("AstroTimeline")
                .build()
                .map_err(|error| error.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

async fn download(
    client: &reqwest::Client,
    url: reqwest::Url,
    request: &SurveyRequest,
    source: SurveySource,
) -> Result<SurveyPreview, String> {
    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|error| {
            if error.is_timeout() {
                format!("Survey request timed out: {error}")
            } else {
                format!("Survey request failed: {error}")
            }
        })?
        .error_for_status()
        .map_err(|error| format!("Survey request failed: {error}"))?;
    if response.content_length().is_some_and(|length| length > MAX_IMAGE_BYTES) {
        return Err("Survey image is too large".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await
        .map_err(|error| {
            if error.is_timeout() {
                format!("Survey request timed out: {error}")
            } else {
                format!("Could not read survey image: {error}")
            }
        })?
    {
        if bytes.len() + chunk.len() > MAX_IMAGE_BYTES as usize {
            return Err("Survey image is too large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let size = request.size;
    tauri::async_runtime::spawn_blocking(move || {
        validate_image(&bytes, size)?;
        Ok(SurveyPreview { data: general_purpose::STANDARD.encode(bytes), source })
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn get_cached_survey_preview(
    ra_deg: f64,
    dec_deg: f64,
    fov_arcmin: f64,
    size: u32,
    wide_field: Option<bool>,
) -> Result<Option<SurveyPreview>, String> {
    let request = SurveyRequest::new(ra_deg, dec_deg, fov_arcmin, size)?.wide(wide_field);
    tauri::async_runtime::spawn_blocking(move || read_cached(&cache_dir()?, &request))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn delete_cached_survey_preview(
    ra_deg: f64,
    dec_deg: f64,
    fov_arcmin: f64,
    size: u32,
    wide_field: Option<bool>,
    source: SurveySource,
) -> Result<(), String> {
    let request = SurveyRequest::new(ra_deg, dec_deg, fov_arcmin, size)?.wide(wide_field);
    tauri::async_runtime::spawn_blocking(move || remove_cached(&cache_dir()?, &request, source))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn download_survey_preview(
    ra_deg: f64,
    dec_deg: f64,
    fov_arcmin: f64,
    size: u32,
    wide_field: Option<bool>,
    source: SurveySource,
) -> Result<SurveyPreview, String> {
    let request = SurveyRequest::new(ra_deg, dec_deg, fov_arcmin, size)?.wide(wide_field);
    let preview = download(client()?, request.url(source)?, &request, source).await?;
    let dir = cache_dir()?;
    let cached = preview.clone();
    match tauri::async_runtime::spawn_blocking(move || write_cached(&dir, &request, &cached)).await {
        Ok(Ok(())) => {}
        Ok(Err(error)) => eprintln!("{error}"),
        Err(error) => eprintln!("Could not finish writing survey cache: {error}"),
    }
    Ok(preview)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn jpeg(size: u32) -> Vec<u8> {
        let mut bytes = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgb8(image::RgbImage::from_pixel(size, size, image::Rgb([7, 42, 91])))
            .write_to(&mut bytes, image::ImageFormat::Jpeg)
            .unwrap();
        bytes.into_inner()
    }

    #[test]
    fn validates_requests_and_constructs_fixed_survey_urls() {
        let request = SurveyRequest::new(83.82, -5.391, 168.0, 192).unwrap();
        let cds = request.url(SurveySource::Cds).unwrap();
        let skyview = request.url(SurveySource::Skyview).unwrap();
        assert_eq!(cds.host_str(), Some("alasky.cds.unistra.fr"));
        assert_eq!(skyview.host_str(), Some("skyview.gsfc.nasa.gov"));
        assert!(request.url(SurveySource::Unwise).is_err());
        let cds_params: Vec<_> = cds.query_pairs().collect();
        assert!(cds_params.iter().any(|(key, value)| key == "fov" && value == "2.8000"));
        assert!(cds_params.iter().any(|(key, value)| key == "hips" && value == "CDS/P/DSS2/color"));
        let wide = SurveyRequest::new(83.82, -5.391, 168.0, 192).unwrap().wide(Some(true));
        assert!(wide.url(SurveySource::Cds).unwrap().query_pairs().any(|(key, value)| key == "hips" && value == "CDS/P/Mellinger/color"));
        assert_ne!(wide.key(), request.key(), "wide-field previews are cached apart");
        let sky_params: Vec<_> = skyview.query_pairs().collect();
        assert!(sky_params.iter().any(|(key, value)| key == "Position" && value == "83.82000,-5.39100"));
        assert!(sky_params.iter().any(|(key, value)| key == "Survey" && value == "DSS2 Red"));
        assert!(SurveyRequest::new(f64::NAN, 0.0, 20.0, 192).is_err());
        assert!(SurveyRequest::new(0.0, 91.0, 20.0, 192).is_err());
        assert!(SurveyRequest::new(0.0, 0.0, 19.0, 192).is_err());
        assert!(SurveyRequest::new(0.0, 0.0, 20.0, 2048).is_err());
    }

    #[test]
    fn caches_valid_images_and_rejects_corruption_or_wrong_size() {
        let dir = std::env::temp_dir().join(format!("astrotimeline-survey-{}", uuid::Uuid::new_v4()));
        let request = SurveyRequest::new(83.82, -5.391, 168.0, 32).unwrap();
        let preview = SurveyPreview {
            data: general_purpose::STANDARD.encode(jpeg(32)),
            source: SurveySource::Skyview,
        };
        assert!(read_cached(&dir, &request).unwrap().is_none());
        let infrared = SurveyPreview { source: SurveySource::Unwise, ..preview.clone() };
        write_cached(&dir, &request, &infrared).unwrap();
        assert!(read_cached(&dir, &request).unwrap().is_none());
        assert!(read_source(&dir, &request, SurveySource::Unwise).unwrap().is_some());
        write_cached(&dir, &request, &preview).unwrap();
        let cached = read_cached(&dir, &request).unwrap().unwrap();
        assert_eq!(cached.source, SurveySource::Skyview);
        assert_eq!(cached.data, preview.data);
        let replacement = SurveyPreview { source: SurveySource::Cds, ..preview.clone() };
        write_cached(&dir, &request, &replacement).unwrap();
        assert_eq!(read_cached(&dir, &request).unwrap().unwrap().source, SurveySource::Cds);
        write_cached(&dir, &request, &replacement).unwrap();
        assert_eq!(read_cached(&dir, &request).unwrap().unwrap().source, SurveySource::Cds);
        assert!(validate_image(&jpeg(33), 32).is_err());
        let image = jpeg(32);
        assert!(validate_image(&image[..image.len() / 2], 32).is_err());
        let truncated = SurveyPreview {
            data: general_purpose::STANDARD.encode(&image[..image.len() / 2]),
            source: SurveySource::Cds,
        };
        write_cached(&dir, &request, &truncated).unwrap();
        assert_eq!(read_cached(&dir, &request).unwrap().unwrap().source, SurveySource::Skyview);
        fs::write(cache_file(&dir, &request, SurveySource::Skyview), b"not-json").unwrap();
        assert!(read_cached(&dir, &request).is_err());
        remove_cached(&dir, &request, SurveySource::Unwise).unwrap();
        assert!(read_cached(&dir, &request).is_err());
        remove_cached(&dir, &request, SurveySource::Cds).unwrap();
        remove_cached(&dir, &request, SurveySource::Cds).unwrap();
        remove_cached(&dir, &request, SurveySource::Skyview).unwrap();
        let oversized = cache_file(&dir, &request, SurveySource::Cds);
        fs::File::create(&oversized).unwrap().set_len(MAX_CACHE_BYTES + 1).unwrap();
        assert!(read_cached(&dir, &request).unwrap_err().contains("too large"));
        remove_cached(&dir, &request, SurveySource::Cds).unwrap();
        write_cached(&dir, &request, &preview).unwrap();
        assert_eq!(read_cached(&dir, &request).unwrap().unwrap().source, SurveySource::Skyview);
        remove_cached(&dir, &request, SurveySource::Skyview).unwrap();
        fs::remove_dir(&dir).unwrap();
    }

    #[test]
    fn downloads_and_validates_an_image_from_a_local_server() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let bytes = jpeg(32);
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0; 1024];
            let _ = stream.read(&mut request).unwrap();
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", bytes.len()).unwrap();
            stream.write_all(&bytes).unwrap();
        });
        let request = SurveyRequest::new(83.82, -5.391, 168.0, 32).unwrap();
        let url = reqwest::Url::parse(&format!("http://{address}/image")).unwrap();
        let preview = tauri::async_runtime::block_on(download(
            &reqwest::Client::new(), url, &request, SurveySource::Cds,
        )).unwrap();
        server.join().unwrap();
        assert_eq!(preview.source, SurveySource::Cds);
        assert!(validate_image(&general_purpose::STANDARD.decode(preview.data).unwrap(), 32).is_ok());
    }

    #[test]
    fn limits_responses_without_a_content_length() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = [0; 1024];
            let _ = stream.read(&mut request).unwrap();
            stream.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n").unwrap();
            let _ = stream.write_all(&vec![0; MAX_IMAGE_BYTES as usize + 1]);
        });
        let request = SurveyRequest::new(83.82, -5.391, 168.0, 32).unwrap();
        let url = reqwest::Url::parse(&format!("http://{address}/large")).unwrap();
        let error = tauri::async_runtime::block_on(download(
            &reqwest::Client::new(), url, &request, SurveySource::Cds,
        )).unwrap_err();
        server.join().unwrap();
        assert!(error.contains("too large"), "{error}");
    }

    #[test]
    fn times_out_when_a_survey_server_does_not_respond() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            let (_stream, _) = listener.accept().unwrap();
            std::thread::sleep(Duration::from_millis(8500));
        });
        let request = SurveyRequest::new(83.82, -5.391, 168.0, 32).unwrap();
        let url = reqwest::Url::parse(&format!("http://{address}/slow")).unwrap();
        let start = std::time::Instant::now();
        let error = tauri::async_runtime::block_on(download(
            client().unwrap(), url, &request, SurveySource::Cds,
        )).unwrap_err();
        let elapsed = start.elapsed();
        server.join().unwrap();
        assert!(error.contains("timed out"), "{error}");
        assert!(elapsed < Duration::from_secs(10), "{elapsed:?}");
    }
}
