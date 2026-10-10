import { invoke } from "@tauri-apps/api/core";

export interface Target {
  id: string;
  name: string;
  description: string;
}

export function getTargets() {
  return invoke<Target[]>("get_targets");
}

export function createTarget(name: string, description: string) {
  return invoke<Target>("create_target", { name, description });
}

export function updateTarget(
  id: string,
  name: string,
  description: string
) {
  return invoke("update_target", { id, name, description });
}

export function deleteTarget(id: string) {
  return invoke("delete_target", { id });
}
