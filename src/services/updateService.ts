import { check } from "@tauri-apps/plugin-updater";
import { ask, message } from "@tauri-apps/plugin-dialog";

import { notify } from "../components/toast";
import { relaunchApp } from "./maintenanceService";

export type UpdateCheckResult =
  | { status: "up-to-date" }
  | { status: "declined"; version: string }
  | { status: "installed"; version: string }
  | { status: "error"; error: string };

let startupChecked = false;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

// Updates are signed; the updater refuses any that fail the signature check.
// At startup a failed check (offline, GitHub down) stays quiet, but a failed install is
// always shown: the user asked for it and would otherwise see the same prompt next launch.
// From Settings (manual) every outcome is reported.
export async function checkForUpdates({ manual = false } = {}): Promise<UpdateCheckResult> {
  if (!manual) {
    if (startupChecked) return { status: "up-to-date" };
    startupChecked = true;
  }

  let update;

  try {
    update = await check();
  } catch (error) {
    console.error("Failed to check for updates:", error);

    if (manual) notify(`Could not check for updates: ${errorText(error)}`, "error");

    return { status: "error", error: errorText(error) };
  }

  if (!update) {
    if (manual) notify("AstroTimeline is up to date.");

    return { status: "up-to-date" };
  }

  const install = await ask(
    `AstroTimeline ${update.version} is available (you have ${update.currentVersion}). Install it and restart now?`,
    { title: "Update available", kind: "info", okLabel: "Install and restart", cancelLabel: "Later" }
  );

  if (!install) return { status: "declined", version: update.version };

  try {
    notify("Downloading the update...");

    await update.downloadAndInstall();
  } catch (error) {
    console.error("Failed to install the update:", error);

    await message(
      `AstroTimeline ${update.version} could not be installed: ${errorText(error)}\n\n` +
        "You can download it from github.com/SiebeLeysen/AstroTimeline/releases and replace the app by hand.",
      { title: "Update failed", kind: "error" }
    );

    return { status: "error", error: errorText(error) };
  }

  await relaunchApp();

  return { status: "installed", version: update.version };
}
