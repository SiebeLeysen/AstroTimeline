import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";

import { notify } from "../components/toast";

const NEW_ISSUE = "https://github.com/SiebeLeysen/AstroTimeline/issues/new";

// Field names match .github/ISSUE_TEMPLATE/bug_report.yml. Only the app version is filled in.
export function problemUrl(version: string | null) {
  const query = new URLSearchParams({ template: "bug_report.yml" });

  if (version) query.set("version", version);

  return `${NEW_ISSUE}?${query}`;
}

// Opens the form in the browser; nothing is sent until the person submits it there.
export async function reportProblem() {
  try {
    await openUrl(problemUrl(await getVersion().catch(() => null)));
  } catch (e) {
    notify(`Could not open the browser: ${e}`, "error");
  }
}
