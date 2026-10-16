import { invoke } from "@tauri-apps/api/core";

export interface SolveResult {
  ra_deg: number;
  dec_deg: number;
  field_deg: number | null;
  rotation_deg: number | null;
  target: string | null;
}

export const solvePhoto = (id: string) => invoke<SolveResult>("solve_photo", { id });

export const getSetting = (key: string) => invoke<string>("get_setting", { key });

export const setSetting = (key: string, value: string) =>
  invoke("set_setting", { key, value });
