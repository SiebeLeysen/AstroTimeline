import { useEffect } from "react";

export type Page = "timeline" | "planner" | "library" | "events" | "equipment" | "settings";

export type LibraryTab = "photos" | "targets" | "sessions" | "sky";

// What another page asked the library to show when it opens. Each request has its own id,
// so it is applied once even if the receiving view mounts later or remounts.
export interface LibraryIntent {
  id: number;
  tab?: LibraryTab;
  targetId?: string;
  query?: string;
  night?: string;
  importPhotos?: boolean;
  // Open the Seestar or DWARF folder picker in Sessions.
  importScope?: boolean;
}

export type LibraryRequest = Omit<LibraryIntent, "id">;

let nextId = 1;

export function makeIntent(request: LibraryRequest): LibraryIntent {
  return { ...request, id: nextId++ };
}

// Remembered per receiver, outside any component, so a remount does not apply an old request again.
const handled = new Set<string>();

export function useIntent(
  receiver: string,
  intent: LibraryIntent | null | undefined,
  apply: (intent: LibraryIntent) => void,
) {
  useEffect(() => {
    if (!intent) return;

    const key = `${receiver}:${intent.id}`;

    if (handled.has(key)) return;

    handled.add(key);
    apply(intent);
    // Only a new request should run this, not a new apply function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiver, intent?.id]);
}
