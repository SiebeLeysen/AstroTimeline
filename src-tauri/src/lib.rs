#[cfg(target_os = "macos")]
mod app_menu;
mod database;
mod catalog_service;
mod equipment_repository;
mod weather_service;
mod event_repository;
mod events_service;
mod exif_service;
mod filename_parser;
mod frame_header;
mod gear_repository;
mod sub_repository;
mod models;
mod photo_repository;
mod photo_event_repository;
mod image_service;
mod survey_preview;
mod reference_image;
mod settings_repository;
mod target_repository;
mod solve_service;
mod session_repository;
mod smart_scope;
mod maintenance_service;
mod planned_session_repository;

const ISSUES_URL: &str = "https://github.com/SiebeLeysen/AstroTimeline/issues";

use database::Db;
use events_service::CelestialEvent;
use tauri::State;
use models::Photo;
use settings_repository::Settings;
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
async fn get_catalog(db: State<'_, Db>) -> Result<Vec<catalog_service::CatalogObject>, String> {
    catalog_service::get_catalog(db.inner().clone()).await
}

#[tauri::command]
async fn refresh_catalog(db: State<'_, Db>) -> Result<Vec<catalog_service::CatalogObject>, String> {
    catalog_service::refresh_catalog(db.inner().clone()).await
}

#[tauri::command]
async fn fetch_weather(
    latitude: f64,
    longitude: f64,
) -> Result<weather_service::WeatherForecast, String> {
    weather_service::fetch_weather(latitude, longitude).await
}

#[tauri::command]
fn get_setups(db: State<'_, Db>) -> Result<Vec<equipment_repository::Setup>, String> {
    equipment_repository::get_setups(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_setup(
    db: State<'_, Db>,
    name: String,
    focal_length_mm: f64,
    aperture_mm: f64,
    camera_name: String,
    sensor_width_mm: f64,
    sensor_height_mm: f64,
) -> Result<equipment_repository::Setup, String> {
    equipment_repository::create_setup(
        &db.lock(),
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
    db: State<'_, Db>,
    id: String,
    name: String,
    focal_length_mm: f64,
    aperture_mm: f64,
    camera_name: String,
    sensor_width_mm: f64,
    sensor_height_mm: f64,
) -> Result<(), String> {
    equipment_repository::update_setup(
        &db.lock(),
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
fn delete_setup(db: State<'_, Db>, id: String) -> Result<(), String> {
    equipment_repository::delete_setup(&db.lock(), id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_photo_event_tags(db: State<'_, Db>) -> Result<Vec<photo_event_repository::PhotoEventTag>, String> {
    photo_event_repository::get_tags(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn add_photo_event_tag(
    db: State<'_, Db>,
    photo_id: String,
    event_id: String,
    title: String,
    date: String,
) -> Result<(), String> {
    photo_event_repository::add_tag(&db.lock(), photo_id, event_id, title, date).map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_photo_event_tag(db: State<'_, Db>, photo_id: String, event_id: String) -> Result<(), String> {
    photo_event_repository::remove_tag(&db.lock(), photo_id, event_id).map_err(|e| e.to_string())
}

// The page reads and writes only these keys. The ASTAP path is set through choose_astap_program.
const READABLE_SETTINGS: [&str; 2] = ["astap_path", "solve_fov"];
const WRITABLE_SETTINGS: [&str; 1] = ["solve_fov"];

#[tauri::command]
fn get_setting(db: State<'_, Db>, key: String) -> Result<String, String> {
    if !READABLE_SETTINGS.contains(&key.as_str()) {
        return Err(format!("Unknown setting {key}"));
    }

    settings_repository::get_value(&db.lock(), &key).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_setting(db: State<'_, Db>, key: String, value: String) -> Result<(), String> {
    if !WRITABLE_SETTINGS.contains(&key.as_str()) {
        return Err(format!("Setting {key} cannot be changed here"));
    }

    settings_repository::set_value(&db.lock(), &key, &value).map_err(|e| e.to_string())
}

// On macOS a picked ASTAP.app resolves to the program inside it.
fn astap_program(picked: std::path::PathBuf) -> Option<std::path::PathBuf> {
    if picked.is_file() {
        return Some(picked);
    }

    let inner = picked.join("Contents").join("MacOS");

    std::fs::read_dir(&inner)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.is_file())
        .min_by_key(|path| {
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("").to_lowercase();
            if name == "astap" { 0 } else { 1 }
        })
}

#[tauri::command]
async fn choose_astap_program(app: tauri::AppHandle, db: State<'_, Db>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog().file().set_title("Choose the ASTAP program").blocking_pick_file()
    })
    .await
    .map_err(|e| e.to_string())?;

    let Some(picked) = picked else { return Ok(None) };
    let picked = picked.into_path().map_err(|e| e.to_string())?;
    let program = astap_program(picked).ok_or("That is not a program. Choose the ASTAP application.")?;
    let program = program.to_string_lossy().to_string();

    settings_repository::set_value(&db.lock(), "astap_path", &program).map_err(|e| e.to_string())?;

    Ok(Some(program))
}

#[tauri::command]
fn clear_astap_program(db: State<'_, Db>) -> Result<(), String> {
    settings_repository::set_value(&db.lock(), "astap_path", "").map_err(|e| e.to_string())
}

#[tauri::command]
fn relaunch_app(app: tauri::AppHandle) {
    app.restart();
}

#[tauri::command]
fn get_planned_sessions(db: State<'_, Db>) -> Result<Vec<planned_session_repository::PlannedSession>, String> {
    planned_session_repository::get_planned(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_planned_session(
    db: State<'_, Db>,
    night: String,
    target_name: String,
    notes: String,
) -> Result<planned_session_repository::PlannedSession, String> {
    planned_session_repository::create_planned(&db.lock(), night, target_name, notes).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_planned_session(db: State<'_, Db>, id: String) -> Result<(), String> {
    planned_session_repository::delete_planned(&db.lock(), id).map_err(|e| e.to_string())
}

// File and folder choices for backup, restore and relink happen here rather than in the page,
// so the page can only touch the files the person picked.
async fn pick(
    app: tauri::AppHandle,
    pick: impl FnOnce(tauri_plugin_dialog::FileDialogBuilder<tauri::Wry>) -> Option<tauri_plugin_dialog::FilePath> + Send + 'static,
) -> Result<Option<std::path::PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;

    let picked = tauri::async_runtime::spawn_blocking(move || pick(app.dialog().file()))
        .await
        .map_err(|e| e.to_string())?;

    picked.map(|p| p.into_path().map_err(|e| e.to_string())).transpose()
}

#[tauri::command]
async fn backup_database(app: tauri::AppHandle, db: State<'_, Db>, file_name: String) -> Result<bool, String> {
    let Some(dest) = pick(app, move |dialog| {
        dialog
            .set_file_name(file_name)
            .add_filter("AstroTimeline backup", &["db"])
            .blocking_save_file()
    })
    .await?
    else {
        return Ok(false);
    };

    maintenance_service::backup(&db.lock(), &dest)?;

    Ok(true)
}

#[tauri::command]
async fn restore_database(app: tauri::AppHandle, db: State<'_, Db>) -> Result<bool, String> {
    let Some(source) = pick(app, |dialog| {
        dialog
            .add_filter("AstroTimeline backup", &["db"])
            .blocking_pick_file()
    })
    .await?
    else {
        return Ok(false);
    };

    let keep_current_at = database::database_path()?.with_extension("db.before-restore");

    maintenance_service::restore(&mut db.lock(), &source, &keep_current_at)?;

    Ok(true)
}

#[tauri::command]
fn get_missing_photos(db: State<'_, Db>) -> Result<Vec<maintenance_service::MissingPhoto>, String> {
    maintenance_service::missing_photos(&db.lock())
}

#[tauri::command]
async fn relink_photos(app: tauri::AppHandle, db: State<'_, Db>) -> Result<Option<usize>, String> {
    let Some(folder) = pick(app, |dialog| dialog.blocking_pick_folder()).await? else {
        return Ok(None);
    };

    maintenance_service::relink(&db.lock(), &folder).map(Some)
}

#[tauri::command]
fn list_sessions(db: State<'_, Db>) -> Result<Vec<session_repository::Session>, String> {
    session_repository::list_sessions(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_session(db: State<'_, Db>, night: String) -> Result<session_repository::Session, String> {
    session_repository::open_session(&db.lock(), &night)
}

#[tauri::command]
fn update_session(db: State<'_, Db>, id: String, update: session_repository::SessionUpdate) -> Result<(), String> {
    session_repository::update_session(&mut db.lock(), &id, update)
}

#[tauri::command]
fn delete_session(db: State<'_, Db>, id: String) -> Result<(), String> {
    session_repository::delete_session(&db.lock(), &id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fetch_session_weather(
    db: State<'_, Db>,
    id: String,
    latitude: f64,
    longitude: f64,
) -> Result<weather_service::WeatherForecast, String> {
    let night = session_repository::get_session(&db.lock(), &id)
        .map_err(|e| e.to_string())?
        .ok_or("That session no longer exists")?
        .night;

    let (forecast, settled) = weather_service::fetch_night_weather(latitude, longitude, &night).await?;

    // Past nights do not change once the archive has them, so they are kept.
    if settled {
        if let Ok(json) = serde_json::to_string(&forecast) {
            session_repository::save_weather(&db.lock(), &id, &json).map_err(|e| e.to_string())?;
        }
    }

    Ok(forecast)
}

#[tauri::command]
fn list_subs(db: State<'_, Db>, session_id: String) -> Result<Vec<sub_repository::Sub>, String> {
    sub_repository::list_subs(&db.lock(), &session_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_subs(db: State<'_, Db>, ids: Vec<String>) -> Result<(), String> {
    sub_repository::delete_subs(&mut db.lock(), &ids).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_integration_totals(db: State<'_, Db>) -> Result<Vec<sub_repository::IntegrationRow>, String> {
    sub_repository::integration_totals(&db.lock()).map_err(|e| e.to_string())
}

// The person picks the files or folder here, so the page can only import what they chose.
// "files" picks frames, "folder" a folder of any number of nights, and with a night given,
// everything in the folder is filed under that night.
#[tauri::command]
async fn import_frames(
    app: tauri::AppHandle,
    db: State<'_, Db>,
    mode: String,
    night: Option<String>,
) -> Result<Option<sub_repository::ImportReport>, String> {
    use tauri_plugin_dialog::DialogExt;

    if let Some(night) = &night {
        session_repository::valid_night(night)?;
    }

    let paths: Vec<std::path::PathBuf> = match mode.as_str() {
        "files" => {
            let picked = tauri::async_runtime::spawn_blocking(move || {
                app.dialog()
                    .file()
                    .set_title("Choose FITS or XISF subframes")
                    .add_filter("FITS and XISF", &frame_header::FRAME_EXTENSIONS)
                    .blocking_pick_files()
            })
            .await
            .map_err(|e| e.to_string())?;

            let Some(picked) = picked else { return Ok(None) };

            picked.into_iter().filter_map(|p| p.into_path().ok()).collect()
        }
        "folder" => {
            let Some(folder) = pick(app, |dialog| dialog.set_title("Choose a folder of subframes").blocking_pick_folder()).await? else {
                return Ok(None);
            };

            tauri::async_runtime::spawn_blocking(move || sub_repository::collect_frames(&folder))
                .await
                .map_err(|e| e.to_string())?
        }
        _ => return Err(format!("Unknown import mode {mode}")),
    };

    // Headers are read before taking the database, which stays free meanwhile.
    let frames = tauri::async_runtime::spawn_blocking(move || sub_repository::read_frames(paths))
        .await
        .map_err(|e| e.to_string())?;

    sub_repository::store_frames(&mut db.lock(), frames, night.as_deref()).map(Some)
}

#[derive(serde::Serialize)]
struct ScopeImportReport {
    scope: smart_scope::ScopeKind,
    folder: String,
    stacked_skipped: usize,
    report: sub_repository::ImportReport,
}

const LAST_SCOPE_FOLDER: &str = "last_scope_folder";

// Imports a Seestar or DWARF folder (its SD card, USB drive or a copy). With `again`, the folder
// imported last time is read again without asking, so only new subs are added.
#[tauri::command]
async fn import_scope_folder(app: tauri::AppHandle, db: State<'_, Db>, again: bool) -> Result<Option<ScopeImportReport>, String> {
    let remembered = settings_repository::get_value(&db.lock(), LAST_SCOPE_FOLDER).unwrap_or_default();

    let folder = if again && !remembered.is_empty() {
        std::path::PathBuf::from(remembered)
    } else {
        match pick(app, |dialog| dialog.set_title("Choose your Seestar or DWARF folder, SD card or drive").blocking_pick_folder()).await? {
            Some(folder) => folder,
            None => return Ok(None),
        }
    };

    if !folder.is_dir() {
        return Err(format!("{} is not reachable. Is the card or drive connected?", folder.display()));
    }

    let scan = folder.clone();
    let (scope, frames, stacked_skipped) = tauri::async_runtime::spawn_blocking(move || {
        let scope = smart_scope::detect(&scan)
            .ok_or_else(|| "This doesn't look like a Seestar (MyWorks, *_sub) or DWARF (DWARF_RAW_*) folder. Use Import > Folder of subs instead.".to_string())?;
        let (paths, stacked) = smart_scope::split_stacked(sub_repository::collect_frames(&scan));
        let frames: Vec<_> = sub_repository::read_frames(paths)
            .into_iter()
            .map(|(path, info)| {
                let info = info.map(|mut info| {
                    smart_scope::fill_gaps(scope, &path, &mut info);
                    info
                });
                (path, info)
            })
            .collect();
        Ok::<_, String>((scope, frames, stacked))
    })
    .await
    .map_err(|e| e.to_string())??;

    let mut conn = db.lock();
    let report = sub_repository::store_frames(&mut conn, frames, None)?;
    let folder = folder.to_string_lossy().to_string();
    settings_repository::set_value(&conn, LAST_SCOPE_FOLDER, &folder).map_err(|e| e.to_string())?;

    Ok(Some(ScopeImportReport { scope, folder, stacked_skipped, report }))
}

#[tauri::command]
fn get_last_scope_folder(db: State<'_, Db>) -> Result<String, String> {
    Ok(settings_repository::get_value(&db.lock(), LAST_SCOPE_FOLDER).unwrap_or_default())
}

#[tauri::command]
fn list_gear(db: State<'_, Db>) -> Result<Vec<gear_repository::Gear>, String> {
    gear_repository::list_gear(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_gear(db: State<'_, Db>, input: gear_repository::GearInput) -> Result<gear_repository::Gear, String> {
    gear_repository::create_gear(&db.lock(), input)
}

#[tauri::command]
fn update_gear(db: State<'_, Db>, id: String, input: gear_repository::GearInput) -> Result<(), String> {
    gear_repository::update_gear(&db.lock(), &id, input)
}

#[tauri::command]
fn delete_gear(db: State<'_, Db>, id: String) -> Result<(), String> {
    gear_repository::delete_gear(&db.lock(), &id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_photo_gear(db: State<'_, Db>) -> Result<Vec<gear_repository::PhotoGear>, String> {
    gear_repository::get_photo_gear(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_photo_gear(db: State<'_, Db>, photo_id: String, gear_ids: Vec<String>) -> Result<(), String> {
    gear_repository::set_photo_gear(&mut db.lock(), &photo_id, &gear_ids).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_target_goal(db: State<'_, Db>, id: String, hours: f64) -> Result<(), String> {
    target_repository::set_goal(&db.lock(), id, hours).map_err(|e| e.to_string())
}

#[tauri::command]
async fn solve_photo(db: State<'_, Db>, id: String) -> Result<solve_service::SolveResult, String> {
    solve_service::solve_photo(db.inner().clone(), id).await
}

#[tauri::command]
fn get_targets(db: State<'_, Db>) -> Result<Vec<Target>, String> {
    target_repository::get_targets(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_target(db: State<'_, Db>, name: String, description: String) -> Result<Target, String> {
    target_repository::create_target(&db.lock(), name, description)
}

#[tauri::command]
fn update_target(db: State<'_, Db>, id: String, name: String, description: String) -> Result<(), String> {
    target_repository::update_target(&db.lock(), id, name, description)
}

#[tauri::command]
fn delete_target(db: State<'_, Db>, id: String) -> Result<(), String> {
    target_repository::delete_target(&db.lock(), id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_settings(db: State<'_, Db>) -> Result<Settings, String> {
    settings_repository::load(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_settings(db: State<'_, Db>, latitude: String, longitude: String, elevation: String) -> Result<(), String> {
    settings_repository::save(&db.lock(), latitude, longitude, elevation).map_err(|e| e.to_string())
}

#[tauri::command]
fn refresh_photo_metadata(db: State<'_, Db>, id: String) -> Result<(), String> {
    photo_repository::refresh_metadata(&db.lock(), id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_custom_events(db: State<'_, Db>) -> Result<Vec<CelestialEvent>, String> {
    event_repository::get_custom_events(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_custom_event(
    db: State<'_, Db>,
    title: String,
    date: String,
    description: String,
    has_time: bool,
) -> Result<CelestialEvent, String> {
    event_repository::create_custom_event(&db.lock(), title, date, description, has_time)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_custom_event(db: State<'_, Db>, id: String) -> Result<(), String> {
    event_repository::delete_custom_event(&db.lock(), id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_favorite_event_ids(db: State<'_, Db>) -> Result<Vec<String>, String> {
    event_repository::get_favorite_event_ids(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_event_favorite(db: State<'_, Db>, event_id: String, favorite: bool) -> Result<(), String> {
    event_repository::set_event_favorite(&db.lock(), event_id, favorite).map_err(|e| e.to_string())
}

#[tauri::command]
async fn fetch_celestial_events(db: State<'_, Db>) -> Result<Vec<CelestialEvent>, String> {
    events_service::fetch_events(db.inner().clone()).await
}

#[tauri::command]
fn add_photo(
    db: State<'_, Db>,
    file_path: String,
) -> Result<bool, String> {
    let path = std::path::Path::new(&file_path);

    if !path.is_absolute() || !path.is_file() || !image_service::is_image_path(path) {
        return Err(format!("{file_path} is not a JPG, PNG or TIFF image"));
    }

    photo_repository::insert_photo(&db.lock(), file_path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn find_duplicate_photos(db: State<'_, Db>) -> Result<Vec<String>, String> {
    photo_repository::find_duplicates(&db.lock()).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_photos(db: State<'_, Db>) -> Result<Vec<Photo>, String> {
    photo_repository::get_photos(&db.lock())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_photos(db: State<'_, Db>, ids: Vec<String>) -> Result<(), String> {
    photo_repository::delete_photos(&mut db.lock(), ids).map_err(|e| e.to_string())
}

#[tauri::command]
fn group_photos(db: State<'_, Db>, ids: Vec<String>) -> Result<String, String> {
    photo_repository::group_photos(&mut db.lock(), ids).map_err(|e| e.to_string())
}

#[tauri::command]
fn ungroup_photos(db: State<'_, Db>, ids: Vec<String>) -> Result<(), String> {
    photo_repository::ungroup_photos(&mut db.lock(), ids).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_photo_stage(db: State<'_, Db>, id: String, stage: Option<String>) -> Result<(), String> {
    photo_repository::set_stage(&db.lock(), id, stage).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_photo(
    db: State<'_, Db>,
    id: String,
) -> Result<(), String> {
    photo_repository::delete_photo(&db.lock(), id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn update_photo(
    db: State<'_, Db>,
    id: String,
    target_id: Option<String>,
    capture_date: String,
    notes: String,
    location_name: String,
    exposure_seconds: Option<f64>,
    exposure_count: Option<i64>,
) -> Result<(), String> {
    photo_repository::update_photo(
        &db.lock(),
        id,
        target_id,
        capture_date,
        notes,
        location_name,
        exposure_seconds,
        exposure_count,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_photo_equipment(db: State<'_, Db>, id: String) -> Result<(), String> {
    photo_repository::clear_equipment_note(&db.lock(), &id).map_err(|e| e.to_string())
}

// Without a library there is no window to show an error in, so this is a plain system dialog.
fn show_open_error(error: &str) {
    let location = database::database_path()
        .map(|path| format!("\n\nLibrary file:\n{}", path.display()))
        .unwrap_or_default();

    rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Error)
        .set_title("AstroTimeline can't open your library")
        .set_description(format!(
            "AstroTimeline can't open your library, so it will close.\n\n{error}{location}\n\n\
             Your photos are not affected. Keep the library file: copies made before an upgrade or a restore are \
             in the same folder. For help, report the problem at {ISSUES_URL}"
        ))
        .show();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db = match database::database_path().and_then(|path| Db::open(&path)) {
        Ok(db) => db,
        Err(error) => {
            eprintln!("Could not open the library: {error}");
            show_open_error(&error);
            std::process::exit(1);
        }
    };

    let builder = tauri::Builder::default().manage(db);

    // A menu bar belongs to macOS; on Windows and Linux it would sit inside the window.
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(app_menu::build)
        .on_menu_event(|app, event| app_menu::forward(app, event.id().as_ref()));

    builder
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
                clear_photo_equipment,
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
                list_sessions,
                open_session,
                update_session,
                delete_session,
                fetch_session_weather,
                list_subs,
                delete_subs,
                get_integration_totals,
                import_frames,
                import_scope_folder,
                get_last_scope_folder,
                list_gear,
                create_gear,
                update_gear,
                delete_gear,
                get_photo_gear,
                set_photo_gear,
                backup_database,
                restore_database,
                get_missing_photos,
                relink_photos,
                get_planned_sessions,
                create_planned_session,
                delete_planned_session,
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
                reference_image::load_reference_image,
                reference_image::commons_query,
                image_service::save_png,
                image_service::save_text,
                choose_astap_program,
                clear_astap_program,
                relaunch_app,
            ]
        )
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}