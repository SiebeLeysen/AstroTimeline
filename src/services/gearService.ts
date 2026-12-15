import { invoke } from "@tauri-apps/api/core";

export type GearKind = "telescope" | "camera" | "mount" | "filter" | "accessory";

export const GEAR_KINDS: { kind: GearKind; label: string; plural: string }[] = [
  { kind: "telescope", label: "Telescope", plural: "Telescopes" },
  { kind: "camera", label: "Camera", plural: "Cameras" },
  { kind: "mount", label: "Mount", plural: "Mounts" },
  { kind: "filter", label: "Filter", plural: "Filters" },
  { kind: "accessory", label: "Accessory", plural: "Accessories" },
];

export interface Gear {
  id: string;
  kind: GearKind;
  name: string;
  notes: string;
  focal_length_mm: number | null;
  aperture_mm: number | null;
  sensor_width_mm: number | null;
  sensor_height_mm: number | null;
  pixel_size_um: number | null;
  header_names: string[];
  retired: boolean;
  photo_count: number;
  session_count: number;
  sub_count: number;
}

export type GearInput = Omit<Gear, "id" | "photo_count" | "session_count" | "sub_count">;

export interface PhotoGear {
  photo_id: string;
  gear_id: string;
}

export const listGear = () => invoke<Gear[]>("list_gear");
export const createGear = (input: GearInput) => invoke<Gear>("create_gear", { input });
export const updateGear = (id: string, input: GearInput) => invoke("update_gear", { id, input });
export const deleteGear = (id: string) => invoke("delete_gear", { id });
export const getPhotoGear = () => invoke<PhotoGear[]>("get_photo_gear");
export const setPhotoGear = (photoId: string, gearIds: string[]) =>
  invoke("set_photo_gear", { photoId, gearIds });

// Image scale in arcseconds per pixel, when the scope and camera say enough.
export function imageScale(telescope?: Gear, camera?: Gear) {
  if (!telescope?.focal_length_mm || !camera?.pixel_size_um) return null;

  return (206.265 * camera.pixel_size_um) / telescope.focal_length_mm;
}

export function gearSummary(g: Gear) {
  const parts: string[] = [];

  if (g.focal_length_mm) parts.push(`${g.focal_length_mm} mm`);
  if (g.focal_length_mm && g.aperture_mm) parts.push(`f/${(g.focal_length_mm / g.aperture_mm).toFixed(1)}`);
  if (g.sensor_width_mm && g.sensor_height_mm) parts.push(`${g.sensor_width_mm} x ${g.sensor_height_mm} mm sensor`);
  if (g.pixel_size_um) parts.push(`${g.pixel_size_um} µm pixels`);

  return parts.join(" · ");
}
