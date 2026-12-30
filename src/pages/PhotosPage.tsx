import { useEffect, useMemo, useState } from "react";

import {
    deletePhoto,
    deletePhotos,
    groupPhotos,
    ungroupPhotos,
    setPhotoStage,
    updatePhoto,
    refreshPhotoMetadata,
} from "../services/photoService";
import { Lightbox } from "../components/Lightbox";
import { PhotoFilters } from "../components/photos/PhotoFilters";
import { SelectionBar } from "../components/photos/SelectionBar";
import { LibraryBanners } from "../components/photos/LibraryBanners";
import { BulkChanges, BulkEditModal } from "../components/photos/BulkEditModal";
import { RemoveModal } from "../components/photos/RemoveModal";
import { PhotoTile, Tile } from "../components/photos/PhotoTile";
import { PhotoEditor } from "../components/photos/PhotoEditor";
import { GallerySkeleton, PhotoGallery } from "../components/photos/PhotoGallery";
import { filterPhotos, photoFacets } from "../components/photos/filterPhotos";
import { groupPhotoTilesByTarget, photoTiles } from "../components/photos/gallery";
import { usePersisted } from "../hooks/usePersisted";
import { useCatalogNames } from "../hooks/useCatalogNames";
import { useLibraryPhotos, usePhotoThumbnails } from "../hooks/useLibraryPhotos";
import { usePhotoImport } from "../hooks/usePhotoImport";
import { catalogDesignationKey, targetDisplayName } from "../services/astronomy/catalogNames";
import { getPhotoGear, setPhotoGear } from "../services/gearService";
import { relinkPhotos } from "../services/maintenanceService";
import { getTargets, Target } from "../services/targetService";
import { notify } from "../components/toast";
import { solvePhoto, getSetting } from "../services/solveService";
import { LibraryIntent, useIntent } from "../navigation";

import { Photo } from "../types/photo";
import { PageHeader } from "../components/PageHeader";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function PhotosPage({ intent = null }: { intent?: LibraryIntent | null } = {}) {
    const library = useLibraryPhotos();
    const { photos } = library;
    const thumbs = usePhotoThumbnails(photos);
    const { images } = thumbs;

    const [targets, setTargets] = useState<Target[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [lightboxId, setLightboxId] = useState<string | null>(null);
    const [photoToDelete, setPhotoToDelete] = useState<Photo | null>(null);
    const [bulkIds, setBulkIds] = useState<string[] | null>(null);
    const [bulkEditOpen, setBulkEditOpen] = useState(false);
    const [selectMode, setSelectMode] = useState(false);
    const [checked, setChecked] = useState<Set<string>>(new Set());
    const [working, setWorking] = useState(false);

    const [query, setQuery] = usePersisted("photoQuery", "");
    const [filterTarget, setFilterTarget] = usePersisted("photoTarget", "");
    const [filterEquipment, setFilterEquipment] = usePersisted("photoEquipment", "");
    const [filterYear, setFilterYear] = usePersisted("photoYear", "");
    const [sort, setSort] = usePersisted("photoSort", "newest");
    const [groupByTarget, setGroupByTarget] = usePersisted("photoGroupByTarget", true);

    const selected = photos.find((p) => p.id === selectedId) ?? null;

    async function reloadAll() {
        await library.reload();
        setTargets(await getTargets());
    }

    const importer = usePhotoImport(photos, reloadAll);
    const busy = working || importer.busy;

    useEffect(() => {
        library.reload().catch((e) => notify(String(e), "error"));
        getTargets().then(setTargets).catch((e) => console.error("Could not load library targets:", e));
    }, []);

    useIntent("photos", intent, (i) => {
        if (i.query !== undefined) {
            setQuery(i.query);
            setFilterTarget("");
            setFilterEquipment("");
            setFilterYear("");
        }

        if (i.importPhotos) void importer.importWithDialog();
    });

    // Plate solving needs ASTAP, so its buttons only appear once it is set up.
    const [astapReady, setAstapReady] = useState(false);

    useEffect(() => {
        getSetting("astap_path").then((v) => setAstapReady(!!v.trim())).catch(() => {});
    }, []);

    const { commonNames, loading: catalogLoading } = useCatalogNames(
        photos.some((photo) => !!photo.target_name && catalogDesignationKey(photo.target_name) !== undefined),
    );

    const facets = useMemo(() => photoFacets(photos), [photos]);
    const visible = useMemo(
        () => filterPhotos(photos, { query, target: filterTarget, equipment: filterEquipment, year: filterYear, sort }, commonNames),
        [photos, query, filterTarget, filterEquipment, filterYear, sort, commonNames],
    );
    const filtering = !!(query || filterTarget || filterEquipment || filterYear);

    // Versions of one session (raw, processed) share a tile; the best version leads it.
    const tiles = useMemo(() => photoTiles(visible), [visible]);
    const photoGroups = useMemo(() => groupPhotoTilesByTarget(tiles, commonNames), [tiles, commonNames]);
    const lightboxPhotos = useMemo(
        () => (groupByTarget ? photoGroups.flatMap((group) => group.tiles) : tiles).flatMap((tile) => tile.members),
        [tiles, photoGroups, groupByTarget],
    );
    const lightboxIndex = lightboxPhotos.findIndex((p) => p.id === lightboxId);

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

    async function withBusy(task: () => Promise<void>) {
        setWorking(true);

        try {
            await task();
        } catch (e) {
            notify(String(e), "error");
        } finally {
            setWorking(false);
        }
    }

    async function locateMissing() {
        try {
            const count = await relinkPhotos();

            if (count === null) return;

            notify(count > 0 ? `Relinked ${plural(count, "photo")}` : "No matching files found there");
            thumbs.resetImages();
            await library.reload();
        } catch (e) {
            notify(String(e), "error");
        }
    }

    async function removeMissing() {
        await deletePhotos([...library.missing]);
        await library.reload();
    }

    async function confirmBulkDelete() {
        if (!bulkIds) return;

        await deletePhotos(bulkIds);
        notify(`Removed ${plural(bulkIds.length, "photo")}`);
        setBulkIds(null);
        exitSelect();
        await library.reload();
    }

    async function confirmDelete() {
        if (!photoToDelete) return;

        await deletePhoto(photoToDelete.id);
        setPhotoToDelete(null);
        await library.reload();
    }

    async function handleGroup() {
        if (checked.size < 2) return;

        await groupPhotos([...checked]);
        notify(`Grouped ${checked.size} photos as one session`);
        exitSelect();
        await library.reload();
    }

    async function handleUngroup(ids: string[]) {
        await ungroupPhotos(ids);
        exitSelect();
        await library.reload();
    }

    async function changeStage(photo: Photo, stage: string) {
        await setPhotoStage(photo.id, stage || null);
        await library.reload();
    }

    function identify(list: Photo[]) {
        return withBusy(async () => {
            let solved = 0;
            let named = 0;
            let lastError = "";

            for (const p of list) {
                try {
                    const result = await solvePhoto(p.id);

                    solved++;
                    if (result.target) named++;
                } catch (e) {
                    lastError = String(e);
                }
            }

            await reloadAll();

            if (solved > 0) notify(`Identified ${plural(solved, "photo")}, ${named} matched to a target`);
            else notify(lastError || "Nothing to identify", "error");
        });
    }

    function applyBulkEdit(changes: BulkChanges) {
        return withBusy(async () => {
            const links = changes.gearIds.length > 0 ? await getPhotoGear() : [];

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
                    },
                    true,
                );

                if (changes.gearIds.length > 0) {
                    const linked = links.filter((l) => l.photo_id === id).map((l) => l.gear_id);

                    await setPhotoGear(id, [...new Set([...linked, ...changes.gearIds])]);
                }

                if (changes.stage) await setPhotoStage(id, changes.stage === "none" ? null : changes.stage);
            }

            notify(`Updated ${plural(checked.size, "photo")}`);
            setBulkEditOpen(false);
            await library.reload();
        });
    }

    async function refreshFromFile(photo: Photo) {
        await refreshPhotoMetadata(photo.id);
        await reloadAll();
    }

    function renderTile(tile: Tile) {
        return (
            <PhotoTile
                key={tile.key}
                tile={tile}
                image={images[tile.lead.id]}
                imageLoading={thumbs.pending.has(tile.lead.id)}
                targetLabel={targetDisplayName(tile.lead.target_name, commonNames)}
                selected={tile.members.some((photo) => photo.id === selectedId)}
                checked={tile.members.every((photo) => checked.has(photo.id))}
                selectMode={selectMode}
                missing={library.missing.has(tile.lead.id)}
                onClick={() =>
                    selectMode
                        ? toggleTile(tile)
                        : setSelectedId((tile.members.find((photo) => photo.id === selectedId) ?? tile.lead).id)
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

    const status = library.loading
        ? "Loading photos..."
        : thumbs.pending.size > 0
            ? `Loading previews (${thumbs.pending.size} remaining)...`
            : catalogLoading ? "Loading target names..." : "";

    return (
        <div className="photos-page">
            {lightboxIndex >= 0 && (
                <Lightbox
                    photos={lightboxPhotos}
                    targetNames={commonNames}
                    index={lightboxIndex}
                    onIndex={(i) => {
                        setLightboxId(lightboxPhotos[i].id);
                        setSelectedId(lightboxPhotos[i].id);
                    }}
                    onClose={() => setLightboxId(null)}
                />
            )}

            {importer.dragging && <div className="drop-overlay">Drop images to import</div>}

            {bulkEditOpen && (
                <BulkEditModal
                    count={checked.size}
                    targets={targets}
                    busy={busy}
                    onTargetCreated={(t) => setTargets((current) => [...current, t])}
                    onApply={applyBulkEdit}
                    onClose={() => setBulkEditOpen(false)}
                />
            )}

            <PageHeader
                title="Photos"
                subtitle="Your night sky, organised by target."
                actions={<>
                    <button className="import-button" onClick={importer.importWithDialog} disabled={busy} title="JPG, PNG or TIFF images">
                        {importer.busy ? "Importing..." : "Import Photos"}
                    </button>

                    {astapReady && (
                        <button
                            className="import-button secondary"
                            onClick={() => identify(photos.filter((p) => p.ra_deg == null))}
                            disabled={busy || photos.every((p) => p.ra_deg != null)}
                        >
                            Identify targets
                        </button>
                    )}
                </>}
            />

            <LibraryBanners
                duplicateCount={library.duplicates.length}
                missingCount={library.missing.size}
                onRemoveDuplicates={() => setBulkIds(library.duplicates)}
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
                <span className="muted">{plural(photoGroups.length, "group")} / {plural(tiles.length, "capture")}</span>
                <div className="photo-gallery-view" aria-label="Photo gallery view">
                    <button className="close-button" aria-pressed={groupByTarget} onClick={() => setGroupByTarget(true)}>By target</button>
                    <button className="close-button" aria-pressed={!groupByTarget} onClick={() => setGroupByTarget(false)}>All photos</button>
                </div>
                <span className="photo-gallery-status" role="status" aria-live="polite">{status}</span>
            </div>

            {library.error && (
                <div className="missing-banner" role="alert">
                    <span>Could not load photos: {library.error}</span>
                    <button className="close-button" onClick={() => library.reload().catch((e) => notify(String(e), "error"))}>Retry</button>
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

            <div className={`photos-layout ${selected ? "" : "photos-layout-full"}`}>
                <div className="photo-library photo-library-gallery" aria-busy={library.loading || thumbs.pending.size > 0}>
                    {library.loading && photos.length === 0 && <GallerySkeleton />}

                    {!library.loading && !library.error && photos.length === 0 && (
                        <div className="empty-library">
                            <h2>No photos yet</h2>
                            <p>
                                Import your finished astrophotos, or drop them anywhere on this window.
                                AstroTimeline reads JPG, PNG and TIFF. Export stacked FITS or XISF files
                                as TIFF first. Raw FITS and XISF subs go in Sessions, where their headers are read.
                            </p>
                            <button className="import-button" onClick={importer.importWithDialog} disabled={busy}>
                                {importer.busy ? "Importing..." : "Import photos"}
                            </button>
                        </div>
                    )}

                    {photos.length > 0 && visible.length === 0 && (
                        <div className="empty-library">
                            <h2>No matching photos</h2>
                            <p>Try a different search or clear a filter.</p>
                        </div>
                    )}

                    <PhotoGallery
                        groupByTarget={groupByTarget}
                        groups={photoGroups}
                        tiles={tiles}
                        images={images}
                        renderTile={renderTile}
                    />
                </div>

                <aside className="photo-editor">
                    {selected && (
                        <PhotoEditor
                            photo={selected}
                            groupMembers={selected.group_id ? photos.filter((p) => p.group_id === selected.group_id) : []}
                            images={images}
                            targets={targets}
                            commonNames={commonNames}
                            astapReady={astapReady}
                            busy={busy}
                            onTargetCreated={(t) => setTargets((current) => [...current, t])}
                            onSelect={(p) => setSelectedId(p.id)}
                            onOpen={(p) => setLightboxId(p.id)}
                            onClose={() => setSelectedId(null)}
                            onSaved={reloadAll}
                            onStage={changeStage}
                            onUngroup={handleUngroup}
                            onRefreshFromFile={() => refreshFromFile(selected)}
                            onIdentify={() => identify([selected])}
                        />
                    )}
                </aside>
            </div>

            {bulkIds && (
                <RemoveModal
                    title={`Remove ${plural(bulkIds.length, "photo")}?`}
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
