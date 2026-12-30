import { invoke } from "@tauri-apps/api/core";
import { notify } from "../components/toast";
import { Photo } from "../types/photo";

export async function addPhoto(
  filePath: string
) {
  return invoke<boolean>("add_photo", {
    filePath,
  });
}

export async function findDuplicatePhotos() {
  return invoke<string[]>("find_duplicate_photos");
}

export async function getPhotos() {
  return invoke<Photo[]>(
    "get_photos"
  );
}

export interface PhotoEventTag {
  photo_id: string;
  event_id: string;
  title: string;
  date: string;
}

export function getPhotoEventTags() {
  return invoke<PhotoEventTag[]>("get_photo_event_tags");
}

export async function addPhotoEventTag(
  photoId: string,
  eventId: string,
  title: string,
  date: string
) {
  await invoke("add_photo_event_tag", { photoId, eventId, title, date });

  notify("Event tagged");
}

export async function removePhotoEventTag(photoId: string, eventId: string) {
  await invoke("remove_photo_event_tag", { photoId, eventId });

  notify("Tag removed");
}

export async function deletePhotos(ids: string[]) {
  return invoke("delete_photos", { ids });
}

export async function groupPhotos(ids: string[]) {
  return invoke<string>("group_photos", { ids });
}

export async function ungroupPhotos(ids: string[]) {
  return invoke("ungroup_photos", { ids });
}

export async function setPhotoStage(id: string, stage: string | null) {
  return invoke("set_photo_stage", { id, stage });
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

// What a photo was taken with: its linked gear, plus any older free-text note.
export function photoEquipment(photo: Pick<Photo, "gear" | "equipment">): string[] {
  const note = photo.equipment?.trim();

  return [...(photo.gear ?? []), ...(note ? [note] : [])];
}

export function clearPhotoEquipment(id: string) {
  return invoke("clear_photo_equipment", { id });
}

export interface PhotoMetadata {
  targetId: string | null;
  captureDate: string;
  notes: string;
  locationName: string;
  exposureSeconds: number | null;
  exposureCount: number | null;
}

export async function updatePhoto(
  id: string,
  metadata: PhotoMetadata,
  silent = false
) {
  const result = await invoke("update_photo", {
    id,
    ...metadata,
  });

  if (!silent) notify("Photo saved");

  return result;
}
