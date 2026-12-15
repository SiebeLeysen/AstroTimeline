mod database;
mod catalog_service;
mod equipment_repository;
mod weather_service;
mod event_repository;
mod events_service;
mod exif_service;
mod filename_parser;
mod models;
mod photo_repository;
mod photo_event_repository;
mod image_service;
mod survey_preview;
mod settings_repository;
mod target_repository;
mod solve_service;
mod session_repository;
mod maintenance_service;
mod planned_session_repository;

use events_service::CelestialEvent;
use models::Photo;
use settings_repository::SettingsView;
use target_repository::Target;

// Async so window creation does not block the main thread (deadlocks on Windows).
#[tauri::command]
async fn open_image_window(
    app: tauri::AppHandle,
    path: String,
    title: String,
) -> Result<(), String> {
    // Hex keeps arbitrary file paths and titles safe inside the URL query.
    let hex = |s: &str| -> String { s.bytes().map(|b| format!("{:02x}", b)).collect() };

    let label = format!("viewer-{}", uuid::Uuid::new_v4().simple());

    let builder = tauri::WebviewWindowBuilder::new(
        &app,
        label,
        tauri::WebviewUrl::App(
            format!("index.html?viewer={}&title={}", hex(&path), hex(&title)).into(),
        ),
    )
    .title(title)
    .inner_size(1280.0, 860.0)
    .min_inner_size(640.0, 420.0)
    .center();

    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);

    builder.build().map_err(|e| e.to_string())?;

    Ok(())
}

#[tauri::command]
async fn get_catalog() -> Result<Vec<catalog_service::CatalogObject>, String> {
    catalog_service::get_catalog().await
}

#[tauri::command]
async fn refresh_catalog() -> Result<Vec<catalog_service::CatalogObject>, String> {
    catalog_service::refresh_catalog().await
}

#[tauri::command]
async fn fetch_weather(
    latitude: f64,
    longitude: f64,
) -> Result<weather_service::WeatherForecast, String> {
    weather_service::fetch_weather(latitude, longitude).await
}

#[tauri::command]
fn get_setups() -> Result<Vec<equipment_repository::Setup>, String> {
    equipment_repository::get_setups().map_err(|e| e.to_string())
}

#[tauri::command]
fn create_setup(
    name: String,
    focal_length_mm: f64,
    aperture_mm: f64,
    camera_name: String,
    sensor_width_mm: f64,
    sensor_height_mm: f64,
) -> Result<equipment_repository::Setup, String> {
    equipment_repository::create_setup(
        name,
        focal_length_mm,
        aperture_mm,
        camera_name,
        sensor_width_mm,
        sensor_height_mm,
    )
}

#[tauri::command]
fn update_setup(
    id: String,
    name: String,
    focal_length_mm: f64,
    aperture_mm: f64,
    camera_name: String,
    sensor_width_mm: f64,
    sensor_height_mm: f64,
) -> Result<(), String> {
    equipment_repository::update_setup(
        id,
        name,
        focal_length_mm,
        aperture_mm,
        camera_name,
        sensor_width_mm,
        sensor_height_mm,
    )
}

#[tauri::command]
fn delete_setup(id: String) -> Result<(), String> {
    equipment_repository::delete_setup(id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_photo_event_tags() -> Result<Vec<photo_event_repository::PhotoEventTag>, String> {
    photo_event_repository::get_tags().map_err(|e| e.to_string())
}

#[tauri::command]
fn add_photo_event_tag(
    photo_id: String,
    event_id: String,
    title: String,
    date: String,
) -> Result<(), String> {
    photo_event_repository::add_tag(photo_id, event_id, title, date).map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_photo_event_tag(photo_id: String, event_id: String) -> Result<(), String> {
    photo_event_repository::remove_tag(photo_id, event_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_setting(key: String) -> Result<String, String> {
    settings_repository::get_value(&key).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_setting(key: String, value: String) -> Result<(), String> {
    settings_repository::set_value(&key, &value).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_planned_sessions() -> Result<Vec<planned_session_repository::PlannedSession>, String> {
    planned_session_repository::get_planned().map_err(|e| e.to_string())
}

#[tauri::command]
fn create_planned_session(
    night: String,
    target_name: String,
    notes: String,
) -> Result<planned_session_repository::PlannedSession, String> {
    planned_session_repository::create_planned(night, target_name, notes).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_planned_session(id: String) -> Result<(), String> {
    planned_session_repository::delete_planned(id).map_err(|e| e.to_string())
}

#[tauri::command]
fn backup_database(dest: String) -> Result<(), String> {
    maintenance_service::backup(dest)
}

#[tauri::command]
fn restore_database(source: String) -> Result<(), String> {
    maintenance_service::restore(source)
}

#[tauri::command]
fn get_missing_photos() -> Result<Vec<maintenance_service::MissingPhoto>, String> {
    maintenance_service::missing_photos()
}

#[tauri::command]
fn relink_photos(folder: String) -> Result<usize, String> {
    maintenance_service::relink(folder)
}

#[tauri::command]
fn get_session_notes() -> Result<Vec<session_repository::SessionNote>, String> {
    session_repository::get_notes().map_err(|e| e.to_string())
}

#[tauri::command]
fn save_session_note(night: String, notes: String, rating: i64) -> Result<(), String> {
    session_repository::save_note(night, notes, rating).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_target_goal(id: String, hours: f64) -> Result<(), String> {
    target_repository::set_goal(id, hours).map_err(|e| e.to_string())
}

#[tauri::command]
async fn solve_photo(id: String) -> Result<solve_service::SolveResult, String> {
    solve_service::solve_photo(id).await
}

#[tauri::command]
fn get_targets() -> Result<Vec<Target>, String> {
    target_repository::get_targets().map_err(|e| e.to_string())
}

#[tauri::command]
fn create_target(name: String, description: String) -> Result<Target, String> {
    target_repository::create_target(name, description)
}

#[tauri::command]
fn update_target(id: String, name: String, description: String) -> Result<(), String> {
    target_repository::update_target(id, name, description)
}

#[tauri::command]
fn delete_target(id: String) -> Result<(), String> {
    target_repository::delete_target(id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_settings() -> Result<SettingsView, String> {
    settings_repository::load()
        .map(|s| s.into_view())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_settings(
    latitude: String,
    longitude: String,
    elevation: String,
    astronomy_api_id: String,
    astronomy_api_secret: Option<String>,
) -> Result<(), String> {
    settings_repository::save(
        latitude,
        longitude,
        elevation,
        astronomy_api_id,
        astronomy_api_secret,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn refresh_photo_metadata(id: String) -> Result<(), String> {
    photo_repository::refresh_metadata(id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_custom_events() -> Result<Vec<CelestialEvent>, String> {
    event_repository::get_custom_events().map_err(|e| e.to_string())
}

#[tauri::command]
fn create_custom_event(
    title: String,
    date: String,
    description: String,
    has_time: bool,
) -> Result<CelestialEvent, String> {
    event_repository::create_custom_event(title, date, description, has_time)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_custom_event(id: String) -> Result<(), String> {
    event_repository::delete_custom_event(id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_favorite_event_ids() -> Result<Vec<String>, String> {
    event_repository::get_favorite_event_ids().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_event_favorite(event_id: String, favorite: bool) -> Result<(), String> {
    event_repository::set_event_favorite(event_id, favorite).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fetch_celestial_events() -> Result<Vec<CelestialEvent>, String> {
    events_service::fetch_events().await
}

#[tauri::command]
fn add_photo(
    file_path: String,
) -> Result<bool, String> {
    photo_repository::insert_photo(file_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn find_duplicate_photos() -> Result<Vec<String>, String> {
    photo_repository::find_duplicates().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_photos() -> Result<Vec<Photo>, String> {
    photo_repository::get_photos()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_photos(ids: Vec<String>) -> Result<(), String> {
    photo_repository::delete_photos(ids).map_err(|e| e.to_string())
}

#[tauri::command]
fn group_photos(ids: Vec<String>) -> Result<String, String> {
    photo_repository::group_photos(ids).map_err(|e| e.to_string())
}

#[tauri::command]
fn ungroup_photos(ids: Vec<String>) -> Result<(), String> {
    photo_repository::ungroup_photos(ids).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_photo_stage(id: String, stage: Option<String>) -> Result<(), String> {
    photo_repository::set_stage(id, stage).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_photo(
    id: String,
) -> Result<(), String> {
    photo_repository::delete_photo(id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn update_photo(
    id: String,
    target_id: Option<String>,
    capture_date: String,
    notes: String,
    location_name: String,
    exposure_seconds: Option<f64>,
    exposure_count: Option<i64>,
    equipment: String,
) -> Result<(), String> {
    photo_repository::update_photo(
        id,
        target_id,
        capture_date,
        notes,
        location_name,
        exposure_seconds,
        exposure_count,
        equipment,
    )
    .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    database::initialize_database()
        .expect("Failed to initialize database");

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(
            tauri::generate_handler![
                add_photo,
                get_photos,
                delete_photo,
                delete_photos,
                find_duplicate_photos,
                group_photos,
                ungroup_photos,
                set_photo_stage,
                update_photo,
                get_settings,
                save_settings,
                fetch_celestial_events,
                get_custom_events,
                refresh_photo_metadata,
                open_image_window,
                get_catalog,
                refresh_catalog,
                fetch_weather,
                get_setups,
                create_setup,
                update_setup,
                delete_setup,
                get_photo_event_tags,
                add_photo_event_tag,
                remove_photo_event_tag,
                get_setting,
                set_setting,
                set_target_goal,
                get_session_notes,
                backup_database,
                restore_database,
                get_missing_photos,
                relink_photos,
                get_planned_sessions,
                create_planned_session,
                delete_planned_session,
                save_session_note,
                solve_photo,
                get_targets,
                create_target,
                update_target,
                delete_target,
                create_custom_event,
                delete_custom_event,
                get_favorite_event_ids,
                set_event_favorite,
                image_service::load_image,
                image_service::load_export_image,
                image_service::load_thumbnail,
                survey_preview::get_cached_survey_preview,
                survey_preview::delete_cached_survey_preview,
                survey_preview::download_survey_preview,
                image_service::write_binary_file            ]
        )
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}