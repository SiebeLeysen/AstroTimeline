export interface Photo {
  id: string;

  file_path: string;
  thumbnail_path?: string;

  imported_at?: string;

  capture_date?: string;
  capture_date_source?: string;

  target_name?: string;
  target_source?: string;
  target_id?: string;

  ra_deg?: number;
  dec_deg?: number;
  field_deg?: number;
  rotation_deg?: number;
  group_id?: string | null;
  stage?: string | null;

  location_name?: string;
  location_source?: string;

  notes?: string;

  exposure_seconds?: number;
  exposure_count?: number;

  // Names of the linked gear.
  gear?: string[];
  // Free text from before the gear inventory, kept where it matched no gear.
  equipment?: string;

  metadata_status?: string;
}