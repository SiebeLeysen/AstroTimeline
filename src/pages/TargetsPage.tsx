import { useEffect, useMemo, useState } from "react";

import { notify } from "../components/toast";
import { usePersisted } from "../hooks/usePersisted";
import { LibraryIntent, useIntent } from "../navigation";

import { getPhotos } from "../services/photoService";
import { loadThumbnails } from "../services/imageService";
import { CatalogObject, getCatalog } from "../services/planner/plannerService";
import { TargetSheet } from "../components/TargetSheet";
import { SkyCoverage, TonightWindow } from "../components/SkyCoverage";
import { TargetOverview } from "../components/TargetOverview";
import { Lightbox } from "../components/Lightbox";
import { getSettings } from "../services/astronomy/eventService";
import {
  createTarget,
  deleteTarget,
  getTargets,
  setTargetGoal,
  Target,
  updateTarget,
} from "../services/targetService";
import { formatDuration } from "../utils/format";
import { integrationSeconds } from "../services/sessionService";

import { Photo } from "../types/photo";
import { PageHeader } from "../components/PageHeader";

interface TargetGroup {
  key: string;
  target: Target | null;
  name: string;
  photos: Photo[];
  totalSeconds: number;
}

const UNASSIGNED = "__unassigned";

function photoSeconds(photo: Photo) {
  return (photo.exposure_seconds ?? 0) * (photo.exposure_count ?? 1);
}

export function groupTargets(photos: Photo[], targets: Target[]): TargetGroup[] {
  const groups = new Map<string, TargetGroup>();

  // Targets without photos are still listed.
  for (const target of targets) {
    groups.set(target.id, {
      key: target.id,
      target,
      name: target.name,
      photos: [],
      totalSeconds: 0,
    });
  }

  for (const photo of photos) {
    const key =
      photo.target_id && groups.has(photo.target_id)
        ? photo.target_id
        : UNASSIGNED;

    if (!groups.has(key)) {
      groups.set(key, {
        key,
        target: null,
        name: "No target",
        photos: [],
        totalSeconds: 0,
      });
    }

    const group = groups.get(key)!;

    group.photos.push(photo);
    group.totalSeconds += photoSeconds(photo);
  }

  const result = [...groups.values()];

  // Raw and processed versions of one session count once.
  for (const group of result) {
    group.totalSeconds = integrationSeconds(group.photos);
  }

  for (const group of result) {
    group.photos.sort((a, b) =>
      (b.capture_date ?? "").localeCompare(a.capture_date ?? "")
    );
  }

  // Photos without a target go last.
  return result.sort((a, b) =>
    a.key === UNASSIGNED
      ? 1
      : b.key === UNASSIGNED
        ? -1
        : a.name.localeCompare(b.name)
  );
}

export function TargetsPage({ intent = null }: { intent?: LibraryIntent | null } = {}) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [targetList, setTargetList] = useState<Target[]>([]);
  const [images, setImages] = useState<Record<string, string>>({});
  const [selectedKey, setSelectedKey] = usePersisted<string | null>("targetsSelected", null);
  // The sky details sheet opens on request, so a target shows one panel at a time.
  const [skyOpen, setSkyOpen] = useState(false);
  useEffect(() => setSkyOpen(false), [selectedKey]);
  // Index into the selected target's photos shown in the image viewer.
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  useEffect(() => setViewerIndex(null), [selectedKey]);

  useIntent("targets", intent, (i) => {
    if (i.targetId) setSelectedKey(i.targetId);
  });
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");

  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editGoal, setEditGoal] = useState("");

  async function loadData() {
    const [photoData, targetData] = await Promise.all([
      getPhotos(),
      getTargets(),
    ]);

    setPhotos(photoData);
    setTargetList(targetData);
  }

  useEffect(() => {
    loadData();
  }, []);

  // Images load in the background, once per photo.
  useEffect(() => {
    let cancelled = false;

    async function loadImages() {
      await loadThumbnails(
        photos.filter((p) => !images[p.id]),
        (id, image) => setImages((current) => ({ ...current, [id]: image })),
        () => cancelled
      );
    }

    loadImages();

    return () => {
      cancelled = true;
    };
  }, [photos]);

  const targets = useMemo(
    () => groupTargets(photos, targetList),
    [photos, targetList]
  );

  const selected =
    targets.find((t) => t.key === selectedKey) ?? null;

  const [catalog, setCatalog] = useState<CatalogObject[]>([]);
  const [tonight, setTonight] = useState<TonightWindow | null>(null);

  // Without a saved location the visibility band is simply omitted.
  useEffect(() => {
    getSettings()
      .then((s) => {
        const lat = parseFloat(s.latitude);
        const lon = parseFloat(s.longitude);

        if (Number.isNaN(lat) || Number.isNaN(lon)) return;

        const midnight = new Date();

        if (midnight.getHours() >= 5) midnight.setDate(midnight.getDate() + 1);

        midnight.setHours(0, 0, 0, 0);

        setTonight({ lat, lon, date: midnight });
      })
      .catch(() => {});
  }, []);

  // Needed for sky position and preview; a failed download just hides them.
  useEffect(() => {
    getCatalog()
      .then(setCatalog)
      .catch((e) => console.error("Catalogue unavailable:", e));
  }, []);

  const normalise = (name: string) => name.replace(/\s+/g, "").toUpperCase();

  const selectedObject =
    selected?.target
      ? (catalog.find(
          (o) =>
            normalise(o.name) === normalise(selected.target!.name) ||
            (o.common_name !== "" &&
              normalise(o.common_name) === normalise(selected.target!.name))
        ) ?? null)
      : null;

  useEffect(() => {
    setEditName(selected?.target?.name ?? "");
    setEditDescription(selected?.target?.description ?? "");
    setEditGoal(
      selected?.target?.goal_hours ? String(selected.target.goal_hours) : ""
    );
  }, [selectedKey, targetList]);

  async function handleCreate() {
    try {
      const created = await createTarget(formName, formDescription);
      notify("Target created");

      setFormName("");
      setFormDescription("");
      setShowForm(false);
      setError(null);

      await loadData();

      setSelectedKey(created.id);
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleSave() {
    if (!selected?.target) return;

    try {
      await updateTarget(selected.target.id, editName, editDescription);
      await setTargetGoal(selected.target.id, Math.max(0, parseFloat(editGoal) || 0));
      notify("Target saved");

      setError(null);

      await loadData();
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleDelete() {
    if (!selected?.target) return;

    await deleteTarget(selected.target.id);

    setSelectedKey(null);

    await loadData();
  }

  return (
    <div className={selected?.target && skyOpen ? "sheet-open" : ""}>
      <PageHeader title="Targets" />

      <div className="targets-layout">
        <div className="targets-list">
          <button
            className="save-button"
            onClick={() => setShowForm((s) => !s)}
          >
            {showForm ? "Cancel" : "New target"}
          </button>

          {showForm && (
            <div className="event-form target-form">
              <label>Name</label>
              <input
                className="metadata-input"
                value={formName}
                placeholder="e.g. M31"
                onChange={(e) => setFormName(e.target.value)}
              />

              <label>Description</label>
              <textarea
                className="metadata-textarea compact-textarea"
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
              />

              <button
                className="save-button"
                onClick={handleCreate}
                disabled={!formName.trim()}
              >
                Create target
              </button>

              {error && !selected && (
                <div className="events-error">{error}</div>
              )}
            </div>
          )}
          {targets.length === 0 && (
            <div className="empty-library">
              <h2>No targets yet</h2>

              <p>Create a target, then assign it to photos.</p>
            </div>
          )}

          {targets.map((target) => (
            <div
              key={target.key}
              className={`target-card ${selected?.key === target.key ? "selected-photo" : ""}`}
              onClick={() =>
                setSelectedKey(
                  selected?.key === target.key ? null : target.key
                )
              }
            >
              <div className="target-cover">
                {target.photos[0] && images[target.photos[0].id] && (
                  <img
                    className="library-image"
                    src={images[target.photos[0].id]}
                    alt={target.name}
                  />
                )}
              </div>

              <div className="target-info">
                <h3>{target.name}</h3>

                <span className="muted">
                  {target.photos.length}{" "}
                  {target.photos.length === 1 ? "photo" : "photos"}
                  {target.totalSeconds > 0 &&
                    ` \u00b7 ${formatDuration(target.totalSeconds)}`}
                  {target.target && target.target.goal_hours > 0 &&
                    ` / ${target.target.goal_hours} h goal`}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="targets-detail">
          {!selected && targets.length > 0 && (
            <div className="details-empty">
              <h3>No target selected</h3>

              <p>Select a target to see its photos.</p>

              <SkyCoverage
                catalog={catalog}
                tonight={tonight}
                onSelect={setSelectedKey}
                targets={targets
                  .filter((t) => t.target)
                  .map((t) => ({
                    key: t.key,
                    name: t.name,
                    seconds: t.totalSeconds,
                    goalHours: t.target!.goal_hours,
                  }))}
              />
            </div>
          )}

          {selected && (
            <>
              <div className="editor-header">
                <h2>{selected.name}</h2>

                <div className="editor-header-actions">
                  {selected.target && (
                    <button
                      className="close-button"
                      aria-pressed={skyOpen}
                      onClick={() => setSkyOpen((open) => !open)}
                    >
                      Sky details
                    </button>
                  )}

                  <button
                    className="close-button"
                    onClick={() => setSelectedKey(null)}
                  >
                    Close
                  </button>
                </div>
              </div>

              {selected.target && (
                <div className="target-edit">
                  <label>Name</label>
                  <input
                    className="metadata-input"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />

                  <label>Description</label>
                  <textarea
                    className="metadata-textarea compact-textarea"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                  />

                  <label>Integration goal (hours)</label>
                  <input
                    className="metadata-input"
                    type="number"
                    min="0"
                    step="0.5"
                    value={editGoal}
                    placeholder="None"
                    onChange={(e) => setEditGoal(e.target.value)}
                  />

                  {selected.target.goal_hours > 0 && (
                    <div className="goal-bar">
                      <div
                        className="goal-fill"
                        style={{
                          width: `${Math.min(100, (selected.totalSeconds / 3600 / selected.target.goal_hours) * 100)}%`,
                        }}
                      />
                    </div>
                  )}

                  <div className="modal-actions target-actions">
                    <button className="cancel-button" onClick={handleDelete}>
                      Delete target
                    </button>

                    <button
                      className="save-button target-save"
                      onClick={handleSave}
                      disabled={!editName.trim()}
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}

              {error && <div className="events-error">{error}</div>}

              {selected.target ? (
                <TargetOverview
                  name={selected.target.name}
                  photos={selected.photos}
                  goalHours={selected.target.goal_hours}
                  object={selectedObject}
                  tonight={tonight}
                />
              ) : (
                <p className="muted">
                  {selected.photos.length}{" "}
                  {selected.photos.length === 1 ? "photo" : "photos"}
                  {selected.totalSeconds > 0 &&
                    ` \u00b7 ${formatDuration(selected.totalSeconds)} total integration`}
                </p>
              )}

              <div className="targets-photos">
                {selected.photos.length === 0 && (
                  <p className="muted">
                    No photos yet. Assign this target to a photo in the
                    Photos tab.
                  </p>
                )}

                {selected.photos.map((photo, index) => (
                  <div
                    key={photo.id}
                    className="photo-library-card target-photo-card"
                    role="button"
                    tabIndex={0}
                    aria-label={`Open photo of ${selected.name}`}
                    onClick={() => setViewerIndex(index)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setViewerIndex(index);
                      }
                    }}
                  >
                    <div className="photo-placeholder compact-photo">
                      {images[photo.id] && (
                        <img
                          className="library-image"
                          src={images[photo.id]}
                          alt={selected.name}
                        />
                      )}
                    </div>

                    <div className="photo-library-content">
                      <p className="photo-date">
                        {photo.capture_date
                          ? new Date(photo.capture_date).toLocaleDateString()
                          : "Unknown Date"}
                      </p>

                      {photo.exposure_seconds && (
                        <p className="photo-description">
                          {photo.exposure_count
                            ? `${photo.exposure_count} \u00d7 ${photo.exposure_seconds}s`
                            : `${photo.exposure_seconds}s`}
                        </p>
                      )}

                      {photo.notes && (
                        <p className="photo-description">{photo.notes}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {selected && viewerIndex !== null && selected.photos[viewerIndex] && (
        <Lightbox
          photos={selected.photos}
          targetNames={new Map()}
          index={viewerIndex}
          onIndex={setViewerIndex}
          onClose={() => setViewerIndex(null)}
        />
      )}

      {selected?.target && skyOpen && (
        <TargetSheet
          title={selected.target.name}
          subtitle={selectedObject?.common_name}
          description={selected.target.description}
          object={selectedObject}
          photoCount={selected.photos.length}
          onClose={() => setSkyOpen(false)}
        />
      )}
    </div>
  );
}
