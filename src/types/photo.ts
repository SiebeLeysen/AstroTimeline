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

  location_name?: string;
  location_source?: string;

  notes?: string;

  exposure_seconds?: number;
  exposure_count?: number;

  equipment?: string;

  metadata_status?: string;
}