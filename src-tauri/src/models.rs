use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct Photo {
    pub id: String,

    pub file_path: String,
    pub thumbnail_path: Option<String>,

    pub imported_at: Option<String>,

    pub capture_date: Option<String>,
    pub capture_date_source: Option<String>,

    pub target_name: Option<String>,
    pub target_source: Option<String>,
    pub target_id: Option<String>,

    // Plate-solved sky position of the image centre, in degrees.
    pub ra_deg: Option<f64>,
    pub dec_deg: Option<f64>,
    pub field_deg: Option<f64>,
    pub rotation_deg: Option<f64>,
    pub group_id: Option<String>,
    pub stage: Option<String>,

    pub location_name: Option<String>,
    pub location_source: Option<String>,

    pub notes: Option<String>,

    pub exposure_seconds: Option<f64>,
    pub exposure_count: Option<i64>,

    // Names of the linked gear.
    pub gear: Vec<String>,
    // Free text from before the gear inventory, kept where it matched no gear.
    pub equipment: Option<String>,

    pub metadata_status: Option<String>,
}
