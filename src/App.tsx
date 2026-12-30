import { Suspense, useEffect, useState } from "react";

import "./App.css";
import { SurveyStretchFilter } from "./components/SurveyStretchFilter";

import Starfield from "./components/Starfield";
import { AppearanceProvider, ThemeControls } from "./components/AppearanceProvider";
import { Toaster } from "./components/toast";
import { Destination, SearchPalette } from "./components/SearchPalette";
import { LibraryIntent, LibraryRequest, makeIntent, Page } from "./navigation";

import { TimelinePage } from "./pages/TimelinePage";
import { useFeatures } from "./hooks/useFeatures";

import { TimelineItem } from "./types/timeline";
import { openImageWindow } from "./services/imageService";
import { onMenuCommand } from "./services/appMenu";
import { reportProblem } from "./services/reportProblem";
import { checkForUpdates } from "./services/updateService";
import { ask } from "@tauri-apps/plugin-dialog";
import { notify } from "./components/toast";
import { PageSkeleton } from "./components/PageSkeleton";
import { lazyPage } from "./utils/lazyPage";
import {
  deleteCustomEvent,
  setEventFavorite,
} from "./services/astronomy/eventService";


// The timeline opens first; the other pages load the first time they are visited.
const LibraryPage = lazyPage(() => import("./pages/LibraryPage").then((m) => m.LibraryPage));
const PlannerPage = lazyPage(() => import("./pages/PlannerPage").then((m) => m.PlannerPage));
const EventsPage = lazyPage(() => import("./pages/EventsPage").then((m) => m.EventsPage));
const EquipmentPage = lazyPage(() => import("./pages/EquipmentPage").then((m) => m.EquipmentPage));
const SettingsPage = lazyPage(() => import("./pages/SettingsPage").then((m) => m.SettingsPage));

// Fetches the other pages once the timeline is up, so opening one never waits on code.
function preloadPages() {
  for (const page of [LibraryPage, PlannerPage, EventsPage, EquipmentPage, SettingsPage]) {
    page.preload().catch((error) => console.warn("Could not preload a page:", error));
  }
}

const IS_MAC = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

function AppContent() {
  const features = useFeatures();
  const [activePage, setActivePage] =
    useState<Page>("timeline");

  const [selectedItem, setSelectedItem] =
    useState<TimelineItem | null>(null);

  const [timelineVersion, setTimelineVersion] =
    useState(0);

  const [searchOpen, setSearchOpen] = useState(false);
  // What the library should show next time it renders: a tab, a target, a search or an import.
  const [libraryIntent, setLibraryIntent] = useState<LibraryIntent | null>(null);

  // Once per launch, a little after start so it never delays the first screen.
  useEffect(() => {
    const preload = setTimeout(preloadPages, 1500);
    const timer = setTimeout(() => void checkForUpdates(), 5000);

    return () => {
      clearTimeout(preload);
      clearTimeout(timer);
    };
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
    } else if (command === "report") {
      void reportProblem();
    } else {
      openPage(command.slice("page:".length) as Page);
    }
  }), []);

  function openLibrary(request: LibraryRequest) {
    setLibraryIntent(makeIntent(request));
    setActivePage("library");
  }

  function navigate(d: Destination) {
    if (d.page === "library" && d.library) openLibrary(d.library);
    else openPage(d.page);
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
    openLibrary({ tab: "photos", importPhotos: true });
  }

  function importScopeFromTimeline() {
    openLibrary({ tab: "sessions", importScope: true });
  }

  function openPage(page: Page) {
    setActivePage(page);
  }

  return (
    <>
      <Starfield />
      <SurveyStretchFilter />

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
          <Suspense fallback={<PageSkeleton />}>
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
              onImportScope={importScopeFromTimeline}
              onOpenSettings={() => openPage("settings")}
              onOpenEquipment={features.equipment ? () => openPage("equipment") : undefined}
            />
          )}

          {activePage === "library" && (
            <LibraryPage intent={libraryIntent} />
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