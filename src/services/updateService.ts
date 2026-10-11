import { check } from "@tauri-apps/plugin-updater";

export async function checkForUpdates() {
    try {
        const update = await check();

        if (!update) {
            return;
        }

        const install = window.confirm(
            `AstroTimeline ${update.version} is available.\n\nInstall now?`
        );

        if (!install) {
            return;
        }

        await update.downloadAndInstall();

        window.location.reload();
    }
    catch (error) {
        console.error(
            "Failed to check for updates:",
            error
        );
    }
}