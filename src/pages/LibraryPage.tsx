import { setPersisted, usePersisted } from "../hooks/usePersisted";
import { LibraryIntent, LibraryTab, useIntent } from "../navigation";

import { PhotosPage } from "./PhotosPage";
import { TargetsPage } from "./TargetsPage";
import { SessionsPage } from "./SessionsPage";
import { SkyPage } from "./SkyPage";

export type { LibraryTab };

const TABS: { id: LibraryTab; label: string }[] = [
  { id: "photos", label: "Photos" },
  { id: "targets", label: "Targets" },
  { id: "sessions", label: "Sessions" },
  { id: "sky", label: "Sky" },
];

// One home for the library; the tabs are different views of the same photos.
export function LibraryPage({ intent = null }: { intent?: LibraryIntent | null }) {
  const [tab, setTab] = usePersisted<LibraryTab>("libraryTab", "photos");

  useIntent("library", intent, (i) => {
    if (i.tab) setTab(i.tab);
  });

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

      {tab === "photos" && <PhotosPage intent={intent} />}
      {tab === "targets" && <TargetsPage intent={intent} />}
      {tab === "sessions" && <SessionsPage intent={intent} />}
      {tab === "sky" && (
        <SkyPage onOpenTarget={(key) => {
          // Targets reads its selection when it mounts.
          setPersisted("targetsSelected", key);
          setTab("targets");
        }} />
      )}
    </div>
  );
}
