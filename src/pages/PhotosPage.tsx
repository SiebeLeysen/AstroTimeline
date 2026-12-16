import { useEffect, useMemo, useRef, useState } from "react";

import { importPaths, importPhotos, isImagePath } from "../services/photoImportService";
import { DatePicker } from "../components/DatePicker";
import { autoGroupNew } from "../services/autoGroup";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
    getPhotos,
    deletePhoto,
    deletePhotos,
    findDuplicatePhotos,
    groupPhotos,
    ungroupPhotos,
    setPhotoStage,
    updatePhoto,
    refreshPhotoMetadata,
} from "../services/photoService";
import { loadThumbnails } from "../services/imageService";
import { Lightbox } from "../components/Lightbox";
import { PhotoFilters } from "../components/photos/PhotoFilters";
import { SelectionBar } from "../components/photos/SelectionBar";
import { LibraryBanners } from "../components/photos/LibraryBanners";
import { BulkChanges, BulkEditModal } from "../components/photos/BulkEditModal";
import { RemoveModal } from "../components/photos/RemoveModal";
import { PhotoTile, Tile } from "../components/photos/PhotoTile";
import { groupPhotoTilesByTarget, photoTiles } from "../components/photos/gallery";
import { STAGE_LABELS } from "../components/photos/stages";
import { usePersisted } from "../hooks/usePersisted";
import { useCatalogNames } from "../hooks/useCatalogNames";
import { catalogDesignationKey, targetDisplayName } from "../services/astronomy/catalogNames";
import { getMissingPhotos, relinkPhotos } from "../services/maintenanceService";
import { getTargets, Target } from "../services/targetService";
import {
    addPhotoEventTag,
    getPhotoEventTags,
    PhotoEventTag,
    removePhotoEventTag,
} from "../services/photoService";
import { CelestialEvent, loadEvents } from "../services/astronomy/eventService";
import { TargetPicker } from "../components/TargetPicker";
import { Dropdown } from "../components/Dropdown";
import { notify } from "../components/toast";
import { solvePhoto, getSetting } from "../services/solveService";

import { Photo } from "../types/photo";
import { formatDuration } from "../utils/format";
import { PageHeader } from "../components/PageHeader";

// Events within a few days of the capture date, or all of them when the date is unknown.
function nearbyEvents(events: CelestialEvent[], captureDate: string) {
    if (!captureDate) return events;

    const taken = new Date(captureDate).getTime();

    return events.filter(
        (e) => Math.abs(e.date.getTime() - taken) <= 3 * 86400000
    );
}

// Splits target groups into runs: consecutive single-capture targets together, others alone.
function groupRuns<G extends { tiles: unknown[] }>(groups: G[]) {
    const runs: { single: boolean; groups: G[] }[] = [];

    for (const group of groups) {
        const single = group.tiles.length === 1;
        const last = runs[runs.length - 1];

        if (single && last?.single) {
            last.groups.push(group);
        } else {
            runs.push({ single, groups: [group] });
        }
    }

    return runs;
}

// importOnOpen starts the import dialog right away, for the "Import photos" step on the Timeline.
export function PhotosPage({ importOnOpen = false }: { importOnOpen?: boolean } = {}) {
    const [photos, setPhotos] = useState<Photo[]>([]);
    const [loading, setLoading] = useState(false);
    const [dataLoading, setDataLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [previewPending, setPreviewPending] = useState<Set<string>>(new Set());
    const mounted = useRef(true);
    const photoRequest = useRef(0);

    const [images, setImages] = useState<
        Record<string, string>
    >({});

    const [selectedPhoto, setSelectedPhoto] =
        useState<Photo | null>(null);

    const [photoToDelete, setPhotoToDelete] =
        useState<Photo | null>(null);


    const [targetId, setTargetId] =
        useState("");

    const [targets, setTargets] =
        useState<Target[]>([]);

    const [eventTags, setEventTags] =
        useState<PhotoEventTag[]>([]);

    const [allEvents, setAllEvents] =
        useState<CelestialEvent[]>([]);

    const [captureDate, setCaptureDate] =
        useState("");

    const [description, setDescription] =
        useState("");

    const [locationName, setLocationName] =
        useState("");

    const [exposureSeconds, setExposureSeconds] =
        useState("");

    const [exposureCount, setExposureCount] =
        useState("");

    const [equipment, setEquipment] =
        useState("");

    const parsedSeconds = parseFloat(exposureSeconds);
    const parsedCount = parseInt(exposureCount, 10);

    const totalSeconds =
        parsedSeconds > 0 && parsedCount > 0
            ? parsedSeconds * parsedCount
            : 0;

    const [query, setQuery] = usePersisted("photoQuery", "");
    const [missing, setMissing] = useState<Set<string>>(new Set());
    const [duplicates, setDuplicates] = useState<string[]>([]);

    async function locateMissing() {
        try {
            const count = await relinkPhotos();

            if (count === null) return;

            notify(count > 0 ? `Relinked ${count} photo${count === 1 ? "" : "s"}` : "No matching files found there");

            setImages({});
            await loadPhotos();
        } catch (e) {
            notify(String(e), "error");
        }
    }

    async function removeMissing() {
        for (const id of missing) await deletePhoto(id);

        await loadPhotos();
    }
    const [filterTarget, setFilterTarget] = usePersisted("photoTarget", "");
    const [filterEquipment, setFilterEquipment] = usePersisted("photoEquipment", "");
    const [filterYear, setFilterYear] = usePersisted("photoYear", "");
    const [sort, setSort] = usePersisted("photoSort", "newest");
    const [groupByTarget, setGroupByTarget] = usePersisted("photoGroupByTarget", true);
    const { commonNames, loading: catalogLoading } = useCatalogNames(
        photos.some((photo) => !!photo.target_name && catalogDesignationKey(photo.target_name) !== undefined),
    );

    const facets = useMemo(() => {
        const uniq = (values: (string | undefined)[]) =>
            [...new Set(values.filter((v): v is string => !!v?.trim()))].sort();

        return {
            targets: uniq(photos.map((p) => p.target_name)),
            equipment: uniq(photos.map((p) => p.equipment)),
            years: uniq(
                photos.map((p) =>
                    p.capture_date ? String(new Date(p.capture_date).getFullYear()) : undefined
                )
            ).reverse(),
        };
    }, [photos]);

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        const seconds = (p: Photo) => (p.exposure_seconds ?? 0) * (p.exposure_count ?? 1);
        const time = (p: Photo) => (p.capture_date ? new Date(p.capture_date).getTime() : 0);

        return photos
            .filter(
                (p) =>
                    (!filterTarget || p.target_name === filterTarget) &&
                    (!filterEquipment || p.equipment === filterEquipment) &&
                    (!filterYear ||
                        (p.capture_date && String(new Date(p.capture_date).getFullYear()) === filterYear)) &&
                    (!q ||
                        [p.target_name, targetDisplayName(p.target_name, commonNames), p.notes, p.equipment, p.location_name]
                            .filter(Boolean)
                            .join(" ")
                            .toLowerCase()
                            .includes(q))
            )
            .sort((a, b) =>
                sort === "oldest"
                    ? time(a) - time(b)
                    : sort === "target"
                        ? targetDisplayName(a.target_name, commonNames).localeCompare(targetDisplayName(b.target_name, commonNames))
                        : sort === "integration"
                            ? seconds(b) - seconds(a)
                            : time(b) - time(a)
            );
    }, [photos, query, filterTarget, filterEquipment, filterYear, sort, commonNames]);

    const filtering = !!(query || filterTarget || filterEquipment || filterYear);

    const [lightboxId, setLightboxId] = useState<string | null>(null);

    // Versions of one session (raw, processed) share a tile; the best version leads it.
    const tiles = useMemo(() => photoTiles(visible), [visible]);
    const photoGroups = useMemo(
        () => groupPhotoTilesByTarget(tiles, commonNames),
        [tiles, commonNames],
    );
    const lightboxPhotos = useMemo(
        () => (groupByTarget ? photoGroups.flatMap((group) => group.tiles) : tiles).flatMap((tile) => tile.members),
        [tiles, photoGroups, groupByTarget],
    );
    const lightboxIndex = lightboxPhotos.findIndex((p) => p.id === lightboxId);

    const [selectMode, setSelectMode] = useState(false);
    const [checked, setChecked] = useState<Set<string>>(new Set());
    const [bulkIds, setBulkIds] = useState<string[] | null>(null);

    function toggleTile(tile: Tile) {
        setChecked((current) => {
            const next = new Set(current);
            const all = tile.members.every((m) => next.has(m.id));

            for (const m of tile.members) {
                if (all) next.delete(m.id);
                else next.add(m.id);
            }

            return next;
        });
    }

    function exitSelect() {
        setSelectMode(false);
        setChecked(new Set());
    }

    async function refreshAfterChange() {
        const data = await getPhotos();

        setPhotos(data);

        if (selectedPhoto) {
            setSelectedPhoto(data.find((p) => p.id === selectedPhoto.id) ?? null);
        }
    }

    async function confirmBulkDelete() {
        if (!bulkIds) return;

        await deletePhotos(bulkIds);

        notify(`Removed ${bulkIds.length} photo${bulkIds.length === 1 ? "" : "s"}`);

        setBulkIds(null);
        exitSelect();
        setSelectedPhoto(null);

        await loadPhotos();
    }

    async function handleGroup() {
        if (checked.size < 2) return;

        await groupPhotos([...checked]);

        notify(`Grouped ${checked.size} photos as one session`);

        exitSelect();

        await refreshAfterChange();
    }

    async function handleUngroup(ids: string[]) {
        await ungroupPhotos(ids);

        exitSelect();

        await refreshAfterChange();
    }

    async function changeStage(photo: Photo, stage: string) {
        await setPhotoStage(photo.id, stage || null);

        await refreshAfterChange();
    }

    async function loadPhotos() {
        const request = ++photoRequest.current;
        setDataLoading(true);
        setLoadError(null);

        try {
            const data = await getPhotos();

            if (!mounted.current || request !== photoRequest.current) return;
            setPhotos(data);

            getMissingPhotos()
                .then((list) => {
                    if (mounted.current && request === photoRequest.current) {
                        setMissing(new Set(list.map((photo) => photo.id)));
                    }
                })
                .catch((error) => console.error("Could not check missing photos:", error));

            findDuplicatePhotos()
                .then((duplicates) => {
                    if (mounted.current && request === photoRequest.current) setDuplicates(duplicates);
                })
                .catch((error) => console.error("Could not check duplicate photos:", error));

            if (selectedPhoto && !data.some((photo) => photo.id === selectedPhoto.id)) {
                setSelectedPhoto(null);
            }
        } catch (error) {
            console.error("Could not load library photos:", error);
            if (!mounted.current || request !== photoRequest.current) return;
            setLoadError(String(error));
            throw error;
        } finally {
            if (mounted.current && request === photoRequest.current) setDataLoading(false);
        }
    }

    useEffect(() => {
        let cancelled = false;
        const pending = photos.filter((photo) => !images[photo.id]);
        setPreviewPending(new Set(pending.map((photo) => photo.id)));

        // The gallery and target names are usable before previews finish.
        loadThumbnails(
            pending,
            (id, image) => {
                if (cancelled) return;
                setImages((current) => ({ ...current, [id]: image }));
                setPreviewPending((current) => {
                    const next = new Set(current);
                    next.delete(id);
                    return next;
                });
            },
            () => cancelled,
        )
            .catch((error) => console.error("Could not load library previews:", error))
            .finally(() => {
                if (!cancelled) setPreviewPending(new Set());
            });

        return () => { cancelled = true; };
    }, [photos]);

    async function identify(list: Photo[]) {
        let solved = 0;
        let named = 0;
        let lastError = "";

        setLoading(true);

        for (const p of list) {
            try {
                const result = await solvePhoto(p.id);

                solved++;

                if (result.target) named++;
            } catch (e) {
                lastError = String(e);
            }
        }

        await loadPhotos();
        setTargets(await getTargets());

        if (selectedPhoto) {
            const fresh = (await getPhotos()).find((p) => p.id === selectedPhoto.id);

            if (fresh) setSelectedPhoto(fresh);
        }

        setLoading(false);

        if (solved > 0) {
            notify(`Identified ${solved} photo${solved === 1 ? "" : "s"}, ${named} matched to a target`);
        } else {
            notify(lastError || "Nothing to identify", "error");
        }
    }

    async function afterImport(before: Photo[]) {
        const after = await getPhotos();
        const groups = await autoGroupNew(before, after);

        if (groups > 0) {
            notify(`Grouped new photos into ${groups} session${groups === 1 ? "" : "s"}`);
        }

        await loadPhotos();
        setTargets(await getTargets());
    }

    function reportImport(summary: { added: number; duplicates: number; failed: number } | null) {
        if (!summary) return;

        const parts = [];

        if (summary.added > 0) parts.push(`Imported ${summary.added} photo${summary.added === 1 ? "" : "s"}`);

        if (summary.duplicates > 0) {
            parts.push(`skipped ${summary.duplicates} already in the library`);
        }

        if (summary.failed > 0) {
            parts.push(`could not read ${summary.failed}`);
        }

        notify(parts.length ? parts.join(", ") : "Nothing to import", summary.failed > 0 ? "error" : "success");
    }

    async function handleImport() {
        try {
            setLoading(true);

            const before = photos;

            const summary = await importPhotos();

            await afterImport(before);

            reportImport(summary);
        } finally {
            setLoading(false);
        }
    }

    const importStarted = useRef(false);

    useEffect(() => {
        if (!importOnOpen || importStarted.current) return;

        importStarted.current = true;
        void handleImport();
    }, [importOnOpen]);

    const [dragging, setDragging] = useState(false);
    const dropRef = useRef<(paths: string[]) => void>(() => {});

    // Reassigned every render so the drop listener always sees current photos.
    dropRef.current = async (paths) => {
        const images = paths.filter(isImagePath);

        if (images.length === 0) {
            notify("Drop JPG, PNG or TIFF images", "error");

            return;
        }

        try {
            setLoading(true);

            const before = photos;

            const summary = await importPaths(images);

            await afterImport(before);

            reportImport(summary);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        let unlisten: (() => void) | undefined;

        getCurrentWebview()
            .onDragDropEvent((event) => {
                const type = event.payload.type;

                if (type === "enter" || type === "over") setDragging(true);
                else if (type === "leave") setDragging(false);
                else if (type === "drop") {
                    setDragging(false);
                    dropRef.current(event.payload.paths);
                }
            })
            .then((u) => {
                unlisten = u;
            });

        return () => unlisten?.();
    }, []);

    // Plate solving needs ASTAP, so its buttons only appear once it is set up.
    const [astapReady, setAstapReady] = useState(false);

    useEffect(() => {
        getSetting("astap_path").then((v) => setAstapReady(!!v.trim())).catch(() => {});
    }, []);

    const [bulkEditOpen, setBulkEditOpen] = useState(false);

    async function applyBulkEdit(changes: BulkChanges) {
        setLoading(true);

        try {
            for (const id of checked) {
                const p = photos.find((x) => x.id === id);

                if (!p) continue;

                await updatePhoto(
                    id,
                    {
                        targetId: changes.targetId || p.target_id || null,
                        captureDate: p.capture_date ?? "",
                        notes: p.notes ?? "",
                        locationName: changes.location.trim() || p.location_name || "",
                        exposureSeconds: p.exposure_seconds ?? null,
                        exposureCount: p.exposure_count ?? null,
                        equipment: changes.equipment.trim() || p.equipment || "",
                    },
                    true
                );

                if (changes.stage) await setPhotoStage(id, changes.stage === "none" ? null : changes.stage);
            }

            notify(`Updated ${checked.size} photo${checked.size === 1 ? "" : "s"}`);

            setBulkEditOpen(false);

            await loadPhotos();
            await refreshAfterChange();
        } finally {
            setLoading(false);
        }
    }

    async function confirmDelete() {
        if (!photoToDelete) {
            return;
        }

        await deletePhoto(photoToDelete.id);

        if (
            selectedPhoto?.id ===
            photoToDelete.id
        ) {
            setSelectedPhoto(null);
        }

        setPhotoToDelete(null);

        await loadPhotos();
    }

    async function handleRefreshMetadata() {
        if (!selectedPhoto) {
            return;
        }

        await refreshPhotoMetadata(selectedPhoto.id);

        setTargets(await getTargets());

        const data = await getPhotos();

        setSelectedPhoto(
            data.find((p) => p.id === selectedPhoto.id) ?? null
        );

        await loadPhotos();
    }

    async function handleSaveMetadata() {
        if (!selectedPhoto) {
            return;
        }

        await updatePhoto(selectedPhoto.id, {
            targetId: targetId || null,
            captureDate,
            notes: description,
            locationName,
            exposureSeconds: parsedSeconds > 0 ? parsedSeconds : null,
            exposureCount: parsedCount > 0 ? parsedCount : null,
            equipment,
        });

        await loadPhotos();

        setSelectedPhoto({
            ...selectedPhoto,
            target_id: targetId || undefined,
            target_name:
                targets.find((t) => t.id === targetId)?.name,
            capture_date: captureDate,
            notes: description,
            location_name: locationName,
            exposure_seconds: parsedSeconds > 0 ? parsedSeconds : undefined,
            exposure_count: parsedCount > 0 ? parsedCount : undefined,
            equipment,
        });
    }

    useEffect(() => {
        let active = true;
        mounted.current = true;
        loadPhotos().catch((error) => notify(String(error), "error"));
        getTargets().then((targets) => {
            if (active) setTargets(targets);
        }).catch((error) => console.error("Could not load library targets:", error));
        getPhotoEventTags().then((tags) => {
            if (active) setEventTags(tags);
        }).catch((error) => console.error("Could not load photo event tags:", error));
        loadEvents(false, true).then((result) => {
            if (active) setAllEvents(result.events);
        }).catch((error) => console.error("Could not load library events:", error));

        return () => {
            active = false;
            mounted.current = false;
            photoRequest.current++;
        };
    }, []);

    useEffect(() => {
        if (!selectedPhoto) {
            return;
        }

        setTargetId(
            selectedPhoto.target_id ?? ""
        );

        setCaptureDate(
            selectedPhoto.capture_date?.split(
                "T"
            )[0] ?? ""
        );

        setDescription(
            selectedPhoto.notes ?? ""
        );

        setLocationName(selectedPhoto.location_name ?? "");

        setExposureSeconds(
            selectedPhoto.exposure_seconds?.toString() ?? ""
        );

        setExposureCount(
            selectedPhoto.exposure_count?.toString() ?? ""
        );

        setEquipment(selectedPhoto.equipment ?? "");
    }, [selectedPhoto]);

    function renderTile(tile: Tile) {
        return (
            <PhotoTile
                key={tile.key}
                tile={tile}
                image={images[tile.lead.id]}
                imageLoading={previewPending.has(tile.lead.id)}
                targetLabel={targetDisplayName(tile.lead.target_name, commonNames)}
                selected={tile.members.some((photo) => photo.id === selectedPhoto?.id)}
                checked={tile.members.every((photo) => checked.has(photo.id))}
                selectMode={selectMode}
                missing={missing.has(tile.lead.id)}
                onClick={() =>
                    selectMode
                        ? toggleTile(tile)
                        : setSelectedPhoto(tile.members.find((photo) => photo.id === selectedPhoto?.id) ?? tile.lead)
                }
                onOpen={() => setLightboxId(tile.lead.id)}
                onRemove={() =>
                    tile.members.length > 1
                        ? setBulkIds(tile.members.map((photo) => photo.id))
                        : setPhotoToDelete(tile.lead)
                }
            />
        );
    }

    return (
        <div className="photos-page">
            {lightboxIndex >= 0 && (
                <Lightbox
                    photos={lightboxPhotos}
                    targetNames={commonNames}
                    index={lightboxIndex}
                    onIndex={(i) => {
                        setLightboxId(lightboxPhotos[i].id);
                        setSelectedPhoto(lightboxPhotos[i]);
                    }}
                    onClose={() => setLightboxId(null)}
                />
            )}

            {dragging && <div className="drop-overlay">Drop images to import</div>}

            {bulkEditOpen && (
                <BulkEditModal
                    count={checked.size}
                    targets={targets}
                    busy={loading}
                    onTargetCreated={(t) => setTargets((current) => [...current, t])}
                    onApply={applyBulkEdit}
                    onClose={() => setBulkEditOpen(false)}
                />
            )}

            <PageHeader
                title="Photos"
                subtitle="Your night sky, organised by target."
                actions={<>
                    <button
                        className="import-button"
                        onClick={handleImport}
                        disabled={loading}
                        title="JPG, PNG or TIFF images"
                    >
                        {loading
                            ? "Importing..."
                            : "Import Photos"}
                    </button>

                    {astapReady && (
                        <button
                            className="import-button secondary"
                            onClick={() => identify(photos.filter((p) => p.ra_deg == null))}
                            disabled={loading || photos.every((p) => p.ra_deg != null)}
                        >
                            Identify targets
                        </button>
                    )}
                </>}
            />

            <LibraryBanners
                duplicateCount={duplicates.length}
                missingCount={missing.size}
                onRemoveDuplicates={() => setBulkIds(duplicates)}
                onLocateMissing={locateMissing}
                onRemoveMissing={removeMissing}
            />

            <PhotoFilters
                query={query}
                onQuery={setQuery}
                target={filterTarget}
                onTarget={setFilterTarget}
                equipment={filterEquipment}
                onEquipment={setFilterEquipment}
                year={filterYear}
                onYear={setFilterYear}
                sort={sort}
                onSort={setSort}
                facets={facets}
                targetNames={commonNames}
                countText={`${filtering ? `${visible.length} of ${photos.length}` : photos.length} photos`}
                selectMode={selectMode}
                onToggleSelect={() => (selectMode ? exitSelect() : setSelectMode(true))}
            />

            <div className="photo-gallery-toolbar">
                <span className="muted">{photoGroups.length} group{photoGroups.length === 1 ? "" : "s"} / {tiles.length} capture{tiles.length === 1 ? "" : "s"}</span>
                <div className="photo-gallery-view" aria-label="Photo gallery view">
                    <button className="close-button" aria-pressed={groupByTarget} onClick={() => setGroupByTarget(true)}>By target</button>
                    <button className="close-button" aria-pressed={!groupByTarget} onClick={() => setGroupByTarget(false)}>All photos</button>
                </div>
                <span className="photo-gallery-status" role="status" aria-live="polite">
                    {dataLoading ? "Loading photos..." : previewPending.size > 0
                        ? `Loading previews (${previewPending.size} remaining)...`
                        : catalogLoading ? "Loading target names..." : ""}
                </span>
            </div>

            {loadError && (
                <div className="missing-banner" role="alert">
                    <span>Could not load photos: {loadError}</span>
                    <button className="close-button" onClick={() => {
                        loadPhotos().catch((error) => notify(String(error), "error"));
                    }}>Retry</button>
                </div>
            )}

            {selectMode && (
                <SelectionBar
                    count={checked.size}
                    canUngroup={[...checked].some((id) => photos.find((p) => p.id === id)?.group_id)}
                    onSelectAll={() => setChecked(new Set(visible.map((p) => p.id)))}
                    onClear={() => setChecked(new Set())}
                    onEdit={() => setBulkEditOpen(true)}
                    onGroup={handleGroup}
                    onUngroup={() => handleUngroup([...checked])}
                    onRemove={() => setBulkIds([...checked])}
                />
            )}

            <div className={`photos-layout ${selectedPhoto ? "" : "photos-layout-full"}`}>
                {/* PHOTO GRID */}

                <div className="photo-library photo-library-gallery" aria-busy={dataLoading || previewPending.size > 0}>
                    {dataLoading && photos.length === 0 && (
                        <div className="photo-target-grid photo-gallery-skeleton" aria-hidden="true">
                            {[0, 1, 2, 3].map((index) => (
                                <div className="photo-library-card" key={index}>
                                    <div className="photo-placeholder photo-library-preview loading-shimmer" />
                                    <div className="photo-gallery-skeleton-caption loading-shimmer" />
                                </div>
                            ))}
                        </div>
                    )}
                    {!dataLoading && !loadError && photos.length === 0 && (
                        <div className="empty-library">
                            <h2>No photos yet</h2>

                            <p>
                                Import your finished astrophotos, or drop them anywhere on this window.
                                AstroTimeline reads JPG, PNG and TIFF. Export stacked FITS or XISF files
                                as TIFF first.
                            </p>

                            <button className="import-button" onClick={handleImport} disabled={loading}>
                                {loading ? "Importing..." : "Import photos"}
                            </button>
                        </div>
                    )}

                    {photos.length > 0 && visible.length === 0 && (
                        <div className="empty-library">
                            <h2>No matching photos</h2>

                            <p>Try a different search or clear a filter.</p>
                        </div>
                    )}

                    {groupByTarget ? groupRuns(photoGroups).map((run) => run.single ? (
                        // Targets with a single capture share one grid: the tile already names
                        // the target, so a header per photo would only push the rest off screen.
                        <div className="photo-target-grid photo-target-singles" key={`singles-${run.groups[0].key}`}>
                            {run.groups.map((group) => renderTile(group.tiles[0]))}
                        </div>
                    ) : run.groups.map((group) => (
                        <section className="photo-target-section" key={group.key} aria-label={group.name}>
                            <header className="photo-target-header">
                                <div className="photo-target-cover">
                                    {images[group.tiles[0].lead.id] && (
                                        <img src={images[group.tiles[0].lead.id]} alt="" aria-hidden="true" />
                                    )}
                                </div>
                                <div className="photo-target-heading">
                                    <h2>{group.name}</h2>
                                    {group.designations.length > 0 && <p>{group.designations.join(" / ")}</p>}
                                </div>
                                <div className="photo-target-stats">
                                    <span>{group.photoCount} photo{group.photoCount === 1 ? "" : "s"}</span>
                                    <span>{group.tiles.length} capture{group.tiles.length === 1 ? "" : "s"}</span>
                                    {group.totalSeconds > 0 && <strong>{formatDuration(group.totalSeconds)} integration</strong>}
                                </div>
                            </header>
                            <div className="photo-target-grid">{group.tiles.map(renderTile)}</div>
                        </section>
                    ))) : <div className="photo-target-grid">{tiles.map(renderTile)}</div>}
                </div>

                {/* METADATA PANEL */}

                <aside className="photo-editor">
                    {selectedPhoto && (
                        <>
                            <div className="editor-header">
                                <h2>Metadata</h2>

                                <button
                                    className="close-button"
                                    onClick={() =>
                                        setSelectedPhoto(null)
                                    }
                                >
                                    Close
                                </button>
                            </div>

                            <h3 className="photo-editor-target">{targetDisplayName(selectedPhoto.target_name, commonNames)}</h3>
                            {selectedPhoto.target_name && selectedPhoto.target_name !== targetDisplayName(selectedPhoto.target_name, commonNames) && (
                                <p className="photo-catalogue-name">{selectedPhoto.target_name}</p>
                            )}

                            {images[selectedPhoto.id] && (
                                <div className="editor-preview">
                                    <img
                                        className="editor-image clickable-image"
                                        title="Click to view full size"
                                        onClick={() =>
                                            setLightboxId(selectedPhoto.id)
                                        }
                                        src={images[selectedPhoto.id]}
                                        alt={targetDisplayName(selectedPhoto.target_name, commonNames)}
                                    />
                                </div>
                            )}

                            <div className="group-section">
                                <label>Version</label>

                                <Dropdown
                                    value={selectedPhoto.stage ?? ""}
                                    onChange={(v) => changeStage(selectedPhoto, v)}
                                    options={[
                                        { value: "", label: "Not set" },
                                        { value: "raw", label: "Raw" },
                                        { value: "stacked", label: "Stacked" },
                                        { value: "processed", label: "Processed" },
                                    ]}
                                />

                                {selectedPhoto.group_id && (
                                    <>
                                        <label>Same session</label>

                                        <div className="group-strip">
                                            {photos
                                                .filter((p) => p.group_id === selectedPhoto.group_id)
                                                .map((m) => (
                                                    <button
                                                        key={m.id}
                                                        className={`group-thumb ${m.id === selectedPhoto.id ? "active" : ""}`}
                                                        onClick={() => setSelectedPhoto(m)}
                                                    >
                                                        {images[m.id] && <img src={images[m.id]} alt="" />}

                                                        <span>{m.stage ? STAGE_LABELS[m.stage] : "Unlabelled"}</span>
                                                    </button>
                                                ))}
                                        </div>

                                        <button
                                            className="cancel-button read-metadata-button"
                                            onClick={() => handleUngroup([selectedPhoto.id])}
                                        >
                                            Remove from group
                                        </button>
                                    </>
                                )}
                            </div>

                            <button
                                className="cancel-button read-metadata-button"
                                onClick={handleRefreshMetadata}
                            >
                                Fill empty fields from file
                            </button>

                            {astapReady && (
                                <button
                                    className="cancel-button read-metadata-button"
                                    onClick={() => identify([selectedPhoto])}
                                    disabled={loading}
                                >
                                    {selectedPhoto.ra_deg != null
                                        ? "Identify again (plate solve)"
                                        : "Identify target (plate solve)"}
                                </button>
                            )}

                            {selectedPhoto.ra_deg != null && (
                                <p className="muted solved-note">
                                    Solved: RA {(selectedPhoto.ra_deg / 15).toFixed(3)}h, Dec{" "}
                                    {selectedPhoto.dec_deg?.toFixed(2)}{"\u00b0"}
                                    {selectedPhoto.field_deg != null &&
                                        `, ${selectedPhoto.field_deg.toFixed(2)}\u00b0 wide`}
                                </p>
                            )}

                            <label>
                                Target Name
                            </label>

                            <TargetPicker
                                targets={targets}
                                targetNames={commonNames}
                                value={targetId}
                                onChange={setTargetId}
                                onCreated={(t) =>
                                    setTargets((current) => [...current, t])
                                }
                            />

                            <label>
                                Capture Date
                            </label>

                            <DatePicker value={captureDate} onChange={setCaptureDate} />

                            <label>
                                Location
                            </label>

                            <input
                                className="metadata-input"
                                value={locationName}
                                placeholder="e.g. Backyard, Bortle 4"
                                onChange={(e) =>
                                    setLocationName(
                                        e.target.value
                                    )
                                }
                            />

                            <div className="metadata-row">
                                <div>
                                    <label>
                                        Exposure (s)
                                    </label>

                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        className="metadata-input"
                                        value={exposureSeconds}
                                        placeholder="180"
                                        onChange={(e) =>
                                            setExposureSeconds(
                                                e.target.value
                                            )
                                        }
                                    />
                                </div>

                                <div>
                                    <label>
                                        Count
                                    </label>

                                    <input
                                        type="number"
                                        min="0"
                                        step="1"
                                        className="metadata-input"
                                        value={exposureCount}
                                        placeholder="40"
                                        onChange={(e) =>
                                            setExposureCount(
                                                e.target.value
                                            )
                                        }
                                    />
                                </div>
                            </div>

                            {totalSeconds > 0 && (
                                <p className="muted total-exposure">
                                    Total integration:{" "}
                                    {formatDuration(totalSeconds)}
                                </p>
                            )}

                            <label>
                                Equipment
                            </label>

                            <textarea
                                className="metadata-textarea compact-textarea"
                                value={equipment}
                                placeholder="Telescope, camera, mount, filters"
                                onChange={(e) =>
                                    setEquipment(
                                        e.target.value
                                    )
                                }
                            />

                            <label>
                                Description
                            </label>

                            <textarea
                                className="metadata-textarea"
                                value={description}
                                onChange={(e) =>
                                    setDescription(
                                        e.target.value
                                    )
                                }
                            />

                            <label>
                                Events captured
                            </label>

                            <div className="tag-list">
                                {eventTags
                                    .filter((t) => t.photo_id === selectedPhoto.id)
                                    .map((t) => (
                                        <span key={t.event_id} className="tag-chip">
                                            {t.title}

                                            <button
                                                title="Remove tag"
                                                onClick={async () => {
                                                    await removePhotoEventTag(selectedPhoto.id, t.event_id);
                                                    setEventTags(await getPhotoEventTags());
                                                }}
                                            >
                                                {"\u00d7"}
                                            </button>
                                        </span>
                                    ))}
                            </div>

                            <Dropdown
                                searchable
                                value=""
                                placeholder="Tag an event..."
                                options={nearbyEvents(allEvents, captureDate).map((ev) => ({
                                    value: ev.id,
                                    label: ev.title,
                                    sub: ev.date.toLocaleDateString(),
                                }))}
                                onChange={async (id) => {
                                    const event = allEvents.find((ev) => ev.id === id);

                                    if (!event) return;

                                    await addPhotoEventTag(
                                        selectedPhoto.id,
                                        event.id,
                                        event.title,
                                        event.date.toISOString()
                                    );
                                    setEventTags(await getPhotoEventTags());
                                }}
                            />

                            <button
                                className="save-button"
                                onClick={
                                    handleSaveMetadata
                                }
                            >
                                Save Metadata
                            </button>
                        </>
                    )
                    }
                </aside >
            </div >

            {/* DELETE MODAL */}

            {bulkIds && (
                <RemoveModal
                    title={`Remove ${bulkIds.length} photo${bulkIds.length === 1 ? "" : "s"}?`}
                    onConfirm={confirmBulkDelete}
                    onCancel={() => setBulkIds(null)}
                />
            )}

            {photoToDelete && (
                <RemoveModal
                    title="Remove Photo?"
                    detail={photoToDelete.file_path.split("/").pop()}
                    onConfirm={confirmDelete}
                    onCancel={() => setPhotoToDelete(null)}
                />
            )}
        </div>
    );
}