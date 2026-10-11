import { useState } from "react";

import "./App.css";

import Starfield from "./components/Starfield";

import { TimelinePage } from "./pages/TimelinePage";
import { PhotosPage } from "./pages/PhotosPage";
import { TargetsPage } from "./pages/TargetsPage";
import { PlannerPage } from "./pages/PlannerPage";
import { EventsPage } from "./pages/EventsPage";
import { LocationsPage } from "./pages/LocationsPage";
import { EquipmentPage } from "./pages/EquipmentPage";
import { SettingsPage } from "./pages/SettingsPage";

import { TimelineItem } from "./types/timeline";
import { VisibilityBadge } from "./components/VisibilityBadge";
import { FavoriteStar } from "./components/FavoriteStar";
import { FullResolutionPrompt } from "./components/FullResolutionPrompt";
import { openImageWindow } from "./services/imageService";
import {
  deleteCustomEvent,
  formatEventTime,
  setEventFavorite,
} from "./services/astronomy/eventService";


type Page =
  | "timeline"
  | "planner"
  | "photos"
  | "targets"  | "events"
  | "locations"
  | "equipment"
  | "settings";

function App() {
  const [activePage, setActivePage] =
    useState<Page>("timeline");

  const [selectedItem, setSelectedItem] =
    useState<TimelineItem | null>(null);

  const [timelineVersion, setTimelineVersion] =
    useState(0);

  const [promptOpen, setPromptOpen] =
    useState(false);

  async function toggleSelectedFavorite() {
    if (!selectedItem) return;

    const favorite = !selectedItem.favorite;

    await setEventFavorite(selectedItem.id, favorite);

    setSelectedItem({ ...selectedItem, favorite });
    setTimelineVersion((v) => v + 1);
  }

  async function deleteSelectedEvent() {
    if (!selectedItem) return;

    await deleteCustomEvent(selectedItem.id);

    setSelectedItem(null);
    setTimelineVersion((v) => v + 1);
  }

  return (
    <>
      <Starfield />

      <div className="titlebar-drag" data-tauri-drag-region />

      <div className="app-shell">
        {/* SIDEBAR */}
        <aside className="sidebar">
          <div className="logo">
            AstroTimeline
          </div>

          <nav>
            <button
              className={`nav-item ${activePage === "timeline"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                setActivePage("timeline")
              }
            >
              Timeline
            </button>

            <button
              className={`nav-item ${activePage === "planner"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                setActivePage("planner")
              }
            >
              Planner
            </button>

            <button
              className={`nav-item ${activePage === "photos"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                setActivePage("photos")
              }
            >
              Photos
            </button>

            <button
              className={`nav-item ${activePage === "targets"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                setActivePage("targets")
              }
            >
              Targets
            </button>

            <button
              className={`nav-item ${activePage === "events"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                setActivePage("events")
              }
            >
              Events
            </button>

            {/* <button
              className={`nav-item ${activePage === "locations"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                setActivePage("locations")
              }
            >
              Locations
            </button> */}

            <button
              className={`nav-item ${activePage === "equipment"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                setActivePage("equipment")
              }
            >
              Equipment
            </button>

            <button
              className={`nav-item ${activePage === "settings"
                  ? "active"
                  : ""
                }`}
              onClick={() =>
                setActivePage("settings")
              }
            >
              Settings
            </button>
          </nav>
        </aside>

        {/* PAGE CONTENT */}
        <main className="main-content">
          {activePage === "timeline" && (
            <TimelinePage
              selectedItem={selectedItem}
              setSelectedItem={setSelectedItem}
              version={timelineVersion}
            />
          )}

          {activePage === "photos" && (
            <PhotosPage />
          )}

          {activePage === "targets" && (
            <TargetsPage />
          )}

          {activePage === "planner" && (
            <PlannerPage />
          )}

          {activePage === "events" && (
            <EventsPage />
          )}

          {activePage === "locations" && (
            <LocationsPage />
          )}

          {activePage === "equipment" && (
            <EquipmentPage />
          )}

          {activePage === "settings" && (
            <SettingsPage />
          )}
        </main>

        {/* DETAILS PANEL */}
        {activePage === "timeline" && selectedItem && (
          <aside className="details-panel">
            <div className="details-header">
              <h2>Observatory Details</h2>

              {selectedItem.type === "event" && (
                <FavoriteStar
                  active={!!selectedItem.favorite}
                  onToggle={toggleSelectedFavorite}
                />
              )}

              {selectedItem && (
                <button
                  className="close-button"
                  onClick={() =>
                    setSelectedItem(null)
                  }
                >
                  Close
                </button>
              )}
            </div>

            <div className="details-content">
              {!selectedItem && (
                <div className="details-empty">
                  <div className="details-icon">
                    🔭
                  </div>

                  <h3>No Selection</h3>

                  <p>
                    Select a photo or celestial
                    event from the timeline to
                    inspect its details.
                  </p>
                </div>
              )}

              {selectedItem && (
                <>
                  {selectedItem.image && (
                    <img
                      src={selectedItem.image}
                      alt={selectedItem.title}
                      className="details-image clickable-image"
                      title="Click to view full resolution"
                      onClick={() =>
                        selectedItem.filePath && setPromptOpen(true)
                      }
                    />
                  )}

                  <div className="details-title">
                    {selectedItem.title}
                  </div>

                  <div className="details-type">
                    {selectedItem.type === "photo"
                      ? "Photograph"
                      : "Astronomical Event"}
                  </div>

                  <div className="details-section">
                    <div className="stat-row">
                      <span>Date</span>

                      <span>
                        {selectedItem.timestamp.toLocaleDateString()}
                      </span>
                    </div>

                    <div className="stat-row">
                      <span>Category</span>

                      <span>
                        {selectedItem.type}
                      </span>
                    </div>

                    {selectedItem.hasTime && (
                      <div className="stat-row">
                        <span>Peak</span>

                        <span>
                          {formatEventTime(selectedItem.timestamp)}
                        </span>
                      </div>
                    )}

                    {selectedItem.source && (
                      <div className="stat-row">
                        <span>Source</span>

                        <span>{selectedItem.source}</span>
                      </div>
                    )}

                    {selectedItem.type === "event" && (
                      <VisibilityBadge
                        visible={selectedItem.visible}
                        note={selectedItem.visibilityNote}
                      />
                    )}
                  </div>

                  {selectedItem.description && (
                    <div className="details-section">
                      <h4>Description</h4>

                      <p>
                        {selectedItem.description}
                      </p>
                    </div>
                  )}

                  {selectedItem.custom && (
                    <button
                      className="cancel-button"
                      onClick={deleteSelectedEvent}
                    >
                      Delete event
                    </button>
                  )}
                </>
              )}
            </div>
          </aside>
        )}

        {promptOpen && selectedItem?.filePath && (
          <FullResolutionPrompt
            title={selectedItem.title}
            onCancel={() => setPromptOpen(false)}
            onConfirm={() => {
              openImageWindow(
                selectedItem.filePath!,
                selectedItem.title
              );

              setPromptOpen(false);
            }}
          />
        )}
      </div>
    </>
  );
}

export default App;