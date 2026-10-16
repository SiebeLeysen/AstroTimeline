import { invoke } from "@tauri-apps/api/core";

export interface MissingPhoto {
  id: string;
  file_path: string;
}

export const backupDatabase = (dest: string) => invoke("backup_database", { dest });

export const restoreDatabase = (source: string) => invoke("restore_database", { source });

export const getMissingPhotos = () => invoke<MissingPhoto[]>("get_missing_photos");

export const relinkPhotos = (folder: string) => invoke<number>("relink_photos", { folder });
