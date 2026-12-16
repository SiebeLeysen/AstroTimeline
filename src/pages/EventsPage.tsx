import { PageSkeleton } from "../components/PageSkeleton";
import { useEffect, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { notify } from "../components/toast";
import { DatePicker } from "../components/DatePicker";

import {
  CelestialEvent,
  CelestialEventKind,
  createCustomEvent,
  deleteCustomEvent,
  formatEventTime,
  loadEvents,
  setEventFavorite,
} from "../services/astronomy/eventService";
import { VisibilityBadge } from "../components/VisibilityBadge";
import { Dropdown } from "../components/Dropdown";
import { getPhotoEventTags } from "../services/photoService";
import { FavoriteStar } from "../components/FavoriteStar";
import { PageHeader } from "../components/PageHeader";

const KIND_LABELS: Record<CelestialEventKind, string> = {
  eclipse: "Eclipse",
  meteor_shower: "Meteor Shower",
  planet: "Planet",
  season: "Season",
  custom: "Custom",
};

function formatCountdown(date: Date) {
  const days = Math.ceil((date.getTime() - Date.now()) / 86400000);

  if (days < 0) return "Past";
  if (days === 0) return "Today";
  if (days === 1) return "1 day";

  return `${days} days`;
}

// Row labels stay short; the expanded row shows the full source.
function shortSource(source: string) {
  return source.replace(/\s*\(.*\)$/, "");
}

export function EventsPage() {
  const [events, setEvents] = useState<CelestialEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<CelestialEventKind | "all" | "favorites">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [photoCounts, setPhotoCounts] = useState<Record<string, number>>({});

  const [showForm, setShowForm] = useState(false);
  const [formTitle, setFormTitle] = useState("");
  const [formDate, setFormDate] = useState("");
  const [formTime, setFormTime] = useState("");
  const [formDescription, setFormDescription] = useState("");

  async function load(refresh = false) {
    try {
      setLoading(true);
      setError(null);

      const result = await loadEvents(refresh);

      setEvents(result.events);

      const counts: Record<string, number> = {};

      for (const tag of await getPhotoEventTags()) {
        counts[tag.event_id] = (counts[tag.event_id] ?? 0) + 1;
      }

      setPhotoCounts(counts);
      setError(result.error);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  async function toggleFavorite(event: CelestialEvent) {
    await setEventFavorite(event.id, !event.favorite);

    setEvents((current) =>
      current.map((e) =>
        e.id === event.id ? { ...e, favorite: !e.favorite } : e
      )
    );
  }

  async function handleCreate() {
    if (!formTitle.trim() || !formDate) return;

    const date = new Date(`${formDate}T${formTime || "12:00"}`);

    await createCustomEvent(
      formTitle.trim(),
      date,
      formDescription.trim(),
      formTime !== ""
    );

    setFormTitle("");
    setFormDate("");
    setFormTime("");
    setFormDescription("");
    setShowForm(false);

    await load();
  }

  async function handleDelete(event: CelestialEvent) {
    const confirmed = await ask(`Delete "${event.title}"? This cannot be undone.`, {
      title: "Delete event",
      kind: "warning",
      okLabel: "Delete",
    });

    if (!confirmed) return;

    try {
      await deleteCustomEvent(event.id);
    } catch (e) {
      notify(`Could not delete the event: ${e}`, "error");
      return;
    }

    setExpandedId(null);

    await load();
  }

  useEffect(() => {
    load();
  }, []);

  const visible =
    filter === "all"
      ? events
      : filter === "favorites"
        ? events.filter((e) => e.favorite)
        : events.filter((e) => e.kind === filter);

  return (
    <>
      <PageHeader
        eyebrow="Sky calendar"
        title="Events"
        actions={
          <div className="events-toolbar">
            <Dropdown
              className="events-filter"
              value={filter}
              onChange={(v) => setFilter(v as CelestialEventKind | "all" | "favorites")}
              options={[
                { value: "all", label: "All events" },
                { value: "favorites", label: "Favorites" },
                ...Object.entries(KIND_LABELS).map(([kind, label]) => ({
                  value: kind,
                  label,
                })),
              ]}
            />

            <button
              className="close-button"
              onClick={() => load(true)}
              disabled={loading}
            >
              {loading ? "Loading..." : "Refresh"}
            </button>

            <button
              className="close-button"
              onClick={() => setShowForm((s) => !s)}
            >
              {showForm ? "Cancel" : "Add event"}
            </button>
          </div>
        }
      />

      {showForm && (
        <div className="event-form">
          <label>Title</label>
          <input
            className="metadata-input"
            value={formTitle}
            onChange={(e) => setFormTitle(e.target.value)}
          />

          <div className="metadata-row">
            <div>
              <label>Date</label>
              <DatePicker value={formDate} onChange={setFormDate} />
            </div>

            <div>
              <label>Time (optional)</label>
              <input
                type="time"
                className="metadata-input"
                value={formTime}
                onChange={(e) => setFormTime(e.target.value)}
              />
            </div>
          </div>

          <label>Description</label>
          <textarea
            className="metadata-textarea compact-textarea"
            value={formDescription}
            onChange={(e) => setFormDescription(e.target.value)}
          />

          <button
            className="save-button"
            onClick={handleCreate}
            disabled={!formTitle.trim() || !formDate}
          >
            Save Event
          </button>
        </div>
      )}

      {error && <div className="events-error">{error}</div>}

      <div className="events-list">
        {loading && visible.length === 0 && <PageSkeleton header={false} rows={4} />}

        {!loading && visible.length === 0 && !error && (
          <div className="empty-library">
            <h2>No upcoming events</h2>
          </div>
        )}

        {visible.map((event) => (
          <div
            key={event.id}
            className={`event-row ${expandedId === event.id ? "event-row-expanded" : ""}`}
            onClick={() =>
              setExpandedId(expandedId === event.id ? null : event.id)
            }
          >
            <div className="event-row-date">
              <strong>
                {event.date.toLocaleDateString(undefined, {
                  day: "numeric",
                  month: "short",
                })}
              </strong>
              <span>{event.date.getFullYear()}</span>
              {event.has_time && (
                <span className="event-row-time">
                  {formatEventTime(event.date)}
                </span>
              )}
            </div>

            <div className="event-row-body">
              <h3>{event.title}</h3>
              <p>{event.description}</p>

              <VisibilityBadge
                visible={event.visible}
                note={event.visibility_note}
              />

              {expandedId === event.id && (
                <div className="event-row-details">
                  <div className="stat-row">
                    <span>Date and time</span>
                    <span>
                      {event.has_time
                        ? event.date.toLocaleString()
                        : event.date.toLocaleDateString()}
                    </span>
                  </div>

                  <div className="stat-row">
                    <span>Starts in</span>
                    <span>{formatCountdown(event.date)}</span>
                  </div>

                  <div className="stat-row">
                    <span>Type</span>
                    <span>{KIND_LABELS[event.kind]}</span>
                  </div>

                  <div className="stat-row">
                    <span>Source</span>
                    <span>{event.source}</span>
                  </div>

                  {event.kind === "custom" && (
                    <button
                      className="cancel-button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(event);
                      }}
                    >
                      Delete event
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="event-row-meta">
              <FavoriteStar
                active={event.favorite}
                onToggle={() => toggleFavorite(event)}
              />
              <span className="event-kind">{KIND_LABELS[event.kind]}</span>
              <span className="muted" title={event.source}>{shortSource(event.source)}</span>
              {photoCounts[event.id] > 0 && (
                <span className="event-captured">
                  {photoCounts[event.id]} {photoCounts[event.id] === 1 ? "photo" : "photos"}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}