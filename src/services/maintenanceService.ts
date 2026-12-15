import { invoke } from "@tauri-apps/api/core";

export interface MissingPhoto {
  id: string;
  file_path: string;
}

// The backend shows the file dialogs, so the page never handles file paths for these.
export const backupDatabase = (fileName: string) => invoke<boolean>("backup_database", { fileName });

export const restoreDatabase = () => invoke<boolean>("restore_database");

export const getMissingPhotos = () => invoke<MissingPhoto[]>("get_missing_photos");

// Resolves to null when the folder dialog was cancelled.
export const relinkPhotos = () => invoke<number | null>("relink_photos");

export const relaunchApp = () => invoke("relaunch_app");
