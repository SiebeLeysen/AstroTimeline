import { invoke } from "@tauri-apps/api/core";
import { Photo } from "../types/photo";

export async function addPhoto(
  filePath: string
) {
  return invoke("add_photo", {
    filePath,
  });
}

export async function getPhotos() {
  return invoke<Photo[]>(
    "get_photos"
  );
}

export async function deletePhoto(
  id: string
) {
  return invoke("delete_photo", {
    id,
  });
}

export async function refreshPhotoMetadata(
  id: string
) {
  return invoke("refresh_photo_metadata", {
    id,
  });
}

export interface PhotoMetadata {
  targetId: string | null;
  captureDate: string;
  notes: string;
  locationName: string;
  exposureSeconds: number | null;
  exposureCount: number | null;
  equipment: string;
}

export async function updatePhoto(
  id: string,
  metadata: PhotoMetadata
) {
  return invoke("update_photo", {
    id,
    ...metadata,
  });
}
