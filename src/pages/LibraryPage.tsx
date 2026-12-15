import { usePersisted } from "../hooks/usePersisted";

import { PhotosPage } from "./PhotosPage";
import { TargetsPage } from "./TargetsPage";
import { SessionsPage } from "./SessionsPage";

export type LibraryTab = "photos" | "targets" | "sessions";

const TABS: { id: LibraryTab; label: string }[] = [
  { id: "photos", label: "Photos" },
  { id: "targets", label: "Targets" },
  { id: "sessions", label: "Sessions" },
];

// One home for the library; the tabs are different views of the same photos.
export function LibraryPage({ importOnOpen = false }: { importOnOpen?: boolean }) {
  const [tab, setTab] = usePersisted<LibraryTab>("libraryTab", "photos");

  return (
    <div className="library-page">
      <div className="library-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`library-tab ${tab === t.id ? "active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "photos" && <PhotosPage importOnOpen={importOnOpen} />}
      {tab === "targets" && <TargetsPage />}
      {tab === "sessions" && <SessionsPage />}
    </div>
  );
}
