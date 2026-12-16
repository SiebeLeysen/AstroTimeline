import { lazy, Suspense, useEffect, useState } from "react";

import "./App.css";

import Starfield from "./components/Starfield";
import { AppearanceProvider, ThemeControls } from "./components/AppearanceProvider";
import { Toaster } from "./components/toast";
import { Destination, SearchPalette } from "./components/SearchPalette";
import { setPersisted } from "./hooks/usePersisted";

import { TimelinePage } from "./pages/TimelinePage";
import { useFeatures } from "./hooks/useFeatures";

import { TimelineItem } from "./types/timeline";
import { openImageWindow } from "./services/imageService";
import { onMenuCommand } from "./services/appMenu";
import { checkForUpdates } from "./services/updateService";
import { ask } from "@tauri-apps/plugin-dialog";
import { notify } from "./components/toast";
import {
  deleteCustomEvent,
  setEventFavorite,
} from "./services/astronomy/eventService";


// The timeline opens first; the other pages load the first time they are visited.
const LibraryPage = lazy(() => import("./pages/LibraryPage").then((m) => ({ default: m.LibraryPage })));
const PlannerPage = lazy(() => import("./pages/PlannerPage").then((m) => ({ default: m.PlannerPage })));
const EventsPage = lazy(() => import("./pages/EventsPage").then((m) => ({ default: m.EventsPage })));
const EquipmentPage = lazy(() => import("./pages/EquipmentPage").then((m) => ({ default: m.EquipmentPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));

const IS_MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

type Page =
  | "timeline"
  | "planner"
  | "library"
  | "events"
  | "equipment"
  | "settings";

function AppContent() {
  const features = useFeatures();
  const [activePage, setActivePage] =
    useState<Page>("timeline");

  const [selectedItem, setSelectedItem] =
    useState<TimelineItem | null>(null);

  const [timelineVersion, setTimelineVersion] =
    useState(0);

  const [searchOpen, setSearchOpen] = useState(false);
  // Changing the key remounts the library so it reads the state set by a search result.
  const [libraryKey, setLibraryKey] = useState(0);
  const [importOnOpen, setImportOnOpen] = useState(false);

  // Once per launch, a little after start so it never delays the first screen.
  useEffect(() => {
    const timer = setTimeout(() => void checkForUpdates(), 5000);

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // On macOS the menu bar owns ⌘K; handling it here too would toggle twice.
      if (IS_MAC) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((open) => !open);
      }
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ⌘1–5, ⌘, and ⌘K arrive from the native menu bar.
  useEffect(() => onMenuCommand((command) => {
    if (command === "search") {
      setSearchOpen((open) => !open);
    } else {
      openPage(command.slice("page:".length) as Page);
    }
  }), []);

  function navigate(d: Destination) {
    if (d.page === "library") {
      if (d.tab) setPersisted("libraryTab", d.tab);

      if ("targetId" in d) setPersisted("targetsSelected", d.targetId);

      if ("query" in d) {
        setPersisted("photoQuery", d.query);
        setPersisted("photoTarget", "");
        setPersisted("photoEquipment", "");
        setPersisted("photoYear", "");
      }

      setLibraryKey((k) => k + 1);
    }

    openPage(d.page as Page);
  }

  async function toggleSelectedFavorite() {
    if (!selectedItem) return;

    const favorite = !selectedItem.favorite;

    await setEventFavorite(selectedItem.id, favorite);

    setSelectedItem({ ...selectedItem, favorite });
    setTimelineVersion((v) => v + 1);
  }

  async function deleteSelectedEvent() {
    if (!selectedItem) return;

    const confirmed = await ask(`Delete "${selectedItem.title}"? This cannot be undone.`, {
      title: "Delete event",
      kind: "warning",
      okLabel: "Delete",
    });

    if (!confirmed) return;

    try {
      await deleteCustomEvent(selectedItem.id);
    } catch (e) {
      notify(`Could not delete the event: ${e}`, "error");
      return;
    }

    setSelectedItem(null);
    setTimelineVersion((v) => v + 1);
  }

  function importFromTimeline() {
    setPersisted("libraryTab", "photos");
    setImportOnOpen(true);
    setLibraryKey((k) => k + 1);
    setActivePage("library");
  }

  function openPage(page: Page) {
    setImportOnOpen(false);
    setActivePage(page);
  }

  return (
    <>
      <Starfield />

      <div className="titlebar-drag" data-tauri-drag-region />

      <Toaster />

      {searchOpen && (
        <SearchPalette onClose={() => setSearchOpen(false)} onNavigate={navigate} />
      )}

      <div className="app-shell">
        {/* SIDEBAR */}
        <aside className="sidebar">
          <div className="logo">
            AstroTimeline
          </div>

          <nav>
            <button className="nav-item nav-search" onClick={() => setSearchOpen(true)}>
              Search
              <kbd>{IS_MAC ? "\u2318K" : "Ctrl K"}</kbd>
            </button>
            <button
              className={`nav-item ${activePage === "timeline"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                openPage("timeline")
              }
            >
              Timeline
            </button>

            {features.planner && (
            <button
              className={`nav-item ${activePage === "planner"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                openPage("planner")
              }
            >
              Planner
            </button>
            )}

            <button
              className={`nav-item ${activePage === "library" ? "active" : ""}`}
              onClick={() => openPage("library")}
            >
              Library
            </button>

            {features.events && (
            <button
              className={`nav-item ${activePage === "events"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                openPage("events")
              }
            >
              Events
            </button>
            )}

            {features.equipment && (
            <button
              className={`nav-item ${activePage === "equipment"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                openPage("equipment")
              }
            >
              Equipment
            </button>
            )}

            <button
              className={`nav-item ${activePage === "settings"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                openPage("settings")
              }
            >
              Settings
            </button>
          </nav>
          <div className="sidebar-atmosphere">
            <ThemeControls />
          </div>
        </aside>

        {/* PAGE CONTENT */}
        <main className="main-content">
          <Suspense fallback={null}>
          {activePage === "timeline" && (
            <TimelinePage
              selectedItem={selectedItem}
              setSelectedItem={setSelectedItem}
              version={timelineVersion}
              onToggleFavorite={toggleSelectedFavorite}
              onDeleteEvent={deleteSelectedEvent}
              onOpenImage={(item) =>
                item.filePath &&
                openImageWindow(item.filePath, item.title)
              }
              onImportPhotos={importFromTimeline}
              onOpenSettings={() => openPage("settings")}
              onOpenEquipment={features.equipment ? () => openPage("equipment") : undefined}
            />
          )}

          {activePage === "library" && (
            <LibraryPage key={libraryKey} importOnOpen={importOnOpen} />
          )}

          {features.planner && activePage === "planner" && (
            <PlannerPage />
          )}

          {features.events && activePage === "events" && (
            <EventsPage />
          )}

          {features.equipment && activePage === "equipment" && (
            <EquipmentPage />
          )}

          {activePage === "settings" && (
            <SettingsPage />
          )}
          </Suspense>
        </main>
      </div>
    </>
  );
}

function App() {
  return <AppearanceProvider><AppContent /></AppearanceProvider>;
}

export default App;