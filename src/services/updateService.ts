import { check } from "@tauri-apps/plugin-updater";
import { ask } from "@tauri-apps/plugin-dialog";

import { notify } from "../components/toast";
import { relaunchApp } from "./maintenanceService";

let checked = false;

// Runs once per launch. Updates are signed; the updater refuses any that fail the signature check.
export async function checkForUpdates() {
  if (checked) return;
  checked = true;

  try {
    const update = await check();

    if (!update) return;

    const install = await ask(
      `AstroTimeline ${update.version} is available (you have ${update.currentVersion}). Install it and restart now?`,
      { title: "Update available", kind: "info", okLabel: "Install and restart", cancelLabel: "Later" }
    );

    if (!install) return;

    notify("Downloading the update...");

    await update.downloadAndInstall();

    await relaunchApp();
  } catch (error) {
    console.error("Failed to check for updates:", error);
  }
}
