import { useEffect, useState } from "react";

import { DatePicker } from "../DatePicker";
import { Dropdown } from "../Dropdown";
import { TargetPicker } from "../TargetPicker";
import { notify } from "../toast";
import { STAGE_LABELS } from "./stages";
import { GearPicker } from "../gear/GearPicker";
import { Gear, getPhotoGear, listGear, PhotoGear, setPhotoGear } from "../../services/gearService";
import {
    addPhotoEventTag,
    clearPhotoEquipment,
    getPhotoEventTags,
    PhotoEventTag,
    removePhotoEventTag,
    updatePhoto,
} from "../../services/photoService";
import { CelestialEvent, loadEvents } from "../../services/astronomy/eventService";
import { targetDisplayName } from "../../services/astronomy/catalogNames";
import { Target } from "../../services/targetService";
import { Photo } from "../../types/photo";
import { formatDuration } from "../../utils/format";

// Events within a few days of the capture date, or all of them when the date is unknown.
export function nearbyEvents(events: CelestialEvent[], captureDate: string) {
    if (!captureDate) return events;

    const taken = new Date(captureDate).getTime();

    return events.filter((e) => Math.abs(e.date.getTime() - taken) <= 3 * 86400000);
}

interface Form {
    targetId: string;
    captureDate: string;
    notes: string;
    location: string;
    seconds: string;
    count: string;
}

function formFor(photo: Photo): Form {
    return {
        targetId: photo.target_id ?? "",
        captureDate: photo.capture_date?.split("T")[0] ?? "",
        notes: photo.notes ?? "",
        location: photo.location_name ?? "",
        seconds: photo.exposure_seconds?.toString() ?? "",
        count: photo.exposure_count?.toString() ?? "",
    };
}

interface Props {
    photo: Photo;
    // Other versions of the same capture (raw, processed), including this photo.
    groupMembers: Photo[];
    images: Record<string, string>;
    targets: Target[];
    commonNames: ReadonlyMap<string, string>;
    astapReady: boolean;
    busy: boolean;
    onTargetCreated: (target: Target) => void;
    onSelect: (photo: Photo) => void;
    onOpen: (photo: Photo) => void;
    onClose: () => void;
    onSaved: () => Promise<unknown>;
    onStage: (photo: Photo, stage: string) => void;
    onUngroup: (ids: string[]) => void;
    onRefreshFromFile: () => void;
    onIdentify: () => void;
}

// The side panel for one photo: what it shows, when and how it was taken, and which events it caught.
export function PhotoEditor(props: Props) {
    const { photo, images, commonNames } = props;
    const [form, setForm] = useState<Form>(() => formFor(photo));
    const [tags, setTags] = useState<PhotoEventTag[]>([]);
    const [events, setEvents] = useState<CelestialEvent[]>([]);
    const [gear, setGear] = useState<Gear[]>([]);
    const [links, setLinks] = useState<PhotoGear[]>([]);

    // Reset only when the stored values change, so a reload does not wipe unsaved typing.
    const stored = JSON.stringify(formFor(photo));

    useEffect(() => setForm(JSON.parse(stored)), [stored]);

    useEffect(() => {
        let active = true;

        getPhotoEventTags()
            .then((t) => active && setTags(t))
            .catch((e) => console.error("Could not load photo event tags:", e));
        Promise.all([listGear(), getPhotoGear()])
            .then(([g, l]) => {
                if (!active) return;
                setGear(g);
                setLinks(l);
            })
            .catch((e) => console.error("Could not load gear:", e));
        loadEvents(false, true)
            .then((r) => active && setEvents(r.events))
            .catch((e) => console.error("Could not load library events:", e));

        return () => { active = false; };
    }, []);

    const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));

    const seconds = parseFloat(form.seconds);
    const count = parseInt(form.count, 10);
    const total = seconds > 0 && count > 0 ? seconds * count : 0;
    const label = targetDisplayName(photo.target_name, commonNames);

    async function save() {
        try {
            await updatePhoto(photo.id, {
                targetId: form.targetId || null,
                captureDate: form.captureDate,
                notes: form.notes,
                locationName: form.location,
                exposureSeconds: seconds > 0 ? seconds : null,
                exposureCount: count > 0 ? count : null,
            });

            await props.onSaved();
            notify("Saved");
        } catch (e) {
            notify(`Could not save: ${e}`, "error");
        }
    }

    async function addTag(id: string) {
        const event = events.find((ev) => ev.id === id);

        if (!event) return;

        await addPhotoEventTag(photo.id, event.id, event.title, event.date.toISOString());
        setTags(await getPhotoEventTags());
    }

    async function changeGear(ids: string[]) {
        try {
            await setPhotoGear(photo.id, ids);
            setLinks(await getPhotoGear());
            await props.onSaved();
        } catch (e) {
            notify(`Could not link the gear: ${e}`, "error");
        }
    }

    async function removeNote() {
        try {
            await clearPhotoEquipment(photo.id);
            await props.onSaved();
        } catch (e) {
            notify(`Could not remove the note: ${e}`, "error");
        }
    }

    async function removeTag(eventId: string) {
        await removePhotoEventTag(photo.id, eventId);
        setTags(await getPhotoEventTags());
    }

    return (
        <>
            <div className="editor-header">
                <h2>Metadata</h2>
                <button className="close-button" onClick={props.onClose}>Close</button>
            </div>

            <h3 className="photo-editor-target">{label}</h3>
            {photo.target_name && photo.target_name !== label && (
                <p className="photo-catalogue-name">{photo.target_name}</p>
            )}

            {images[photo.id] && (
                <div className="editor-preview">
                    <img
                        className="editor-image clickable-image"
                        title="Click to view full size"
                        onClick={() => props.onOpen(photo)}
                        src={images[photo.id]}
                        alt={label}
                    />
                </div>
            )}

            <div className="group-section">
                <label>Version</label>

                <Dropdown
                    value={photo.stage ?? ""}
                    onChange={(v) => props.onStage(photo, v)}
                    options={[
                        { value: "", label: "Not set" },
                        { value: "raw", label: "Raw" },
                        { value: "stacked", label: "Stacked" },
                        { value: "processed", label: "Processed" },
                    ]}
                />

                {photo.group_id && (
                    <>
                        <label>Same session</label>

                        <div className="group-strip">
                            {props.groupMembers.map((m) => (
                                <button
                                    key={m.id}
                                    className={`group-thumb ${m.id === photo.id ? "active" : ""}`}
                                    onClick={() => props.onSelect(m)}
                                >
                                    {images[m.id] && <img src={images[m.id]} alt="" />}
                                    <span>{m.stage ? STAGE_LABELS[m.stage] : "Unlabelled"}</span>
                                </button>
                            ))}
                        </div>

                        <button className="cancel-button read-metadata-button" onClick={() => props.onUngroup([photo.id])}>
                            Remove from group
                        </button>
                    </>
                )}
            </div>

            <button className="cancel-button read-metadata-button" onClick={props.onRefreshFromFile}>
                Fill empty fields from file
            </button>

            {props.astapReady && (
                <button className="cancel-button read-metadata-button" onClick={props.onIdentify} disabled={props.busy}>
                    {photo.ra_deg != null ? "Identify again (plate solve)" : "Identify target (plate solve)"}
                </button>
            )}

            {photo.ra_deg != null && (
                <p className="muted solved-note">
                    Solved: RA {(photo.ra_deg / 15).toFixed(3)}h, Dec {photo.dec_deg?.toFixed(2)}{"°"}
                    {photo.field_deg != null && `, ${photo.field_deg.toFixed(2)}° wide`}
                </p>
            )}

            <label>Target Name</label>
            <TargetPicker
                targets={props.targets}
                targetNames={commonNames}
                value={form.targetId}
                onChange={(targetId) => set({ targetId })}
                onCreated={props.onTargetCreated}
            />

            <label>Capture Date</label>
            <DatePicker value={form.captureDate} onChange={(captureDate) => set({ captureDate })} />

            <label>Location</label>
            <input
                className="metadata-input"
                value={form.location}
                placeholder="e.g. Backyard, Bortle 4"
                onChange={(e) => set({ location: e.target.value })}
            />

            <div className="metadata-row">
                <div>
                    <label>Exposure (s)</label>
                    <input
                        type="number"
                        min="0"
                        step="any"
                        className="metadata-input"
                        value={form.seconds}
                        placeholder="180"
                        onChange={(e) => set({ seconds: e.target.value })}
                    />
                </div>

                <div>
                    <label>Count</label>
                    <input
                        type="number"
                        min="0"
                        step="1"
                        className="metadata-input"
                        value={form.count}
                        placeholder="40"
                        onChange={(e) => set({ count: e.target.value })}
                    />
                </div>
            </div>

            {total > 0 && <p className="muted total-exposure">Total integration: {formatDuration(total)}</p>}

            <label>Gear</label>
            <GearPicker
                gear={gear}
                selected={links.filter((l) => l.photo_id === photo.id).map((l) => l.gear_id)}
                onChange={changeGear}
            />

            {photo.equipment?.trim() && (
                <div className="equipment-note">
                    <p className="muted">Older equipment note: {photo.equipment}</p>
                    <button className="close-button" onClick={removeNote} title="Remove it once the gear above covers it">
                        Remove note
                    </button>
                </div>
            )}

            <label>Description</label>
            <textarea
                className="metadata-textarea"
                value={form.notes}
                onChange={(e) => set({ notes: e.target.value })}
            />

            <label>Events captured</label>
            <div className="tag-list">
                {tags
                    .filter((t) => t.photo_id === photo.id)
                    .map((t) => (
                        <span key={t.event_id} className="tag-chip">
                            {t.title}
                            <button title="Remove tag" onClick={() => removeTag(t.event_id)}>{"×"}</button>
                        </span>
                    ))}
            </div>

            <Dropdown
                searchable
                value=""
                placeholder="Tag an event..."
                options={nearbyEvents(events, form.captureDate).map((ev) => ({
                    value: ev.id,
                    label: ev.title,
                    sub: ev.date.toLocaleDateString(),
                }))}
                onChange={addTag}
            />

            <button className="save-button" onClick={save}>Save Metadata</button>
        </>
    );
}
