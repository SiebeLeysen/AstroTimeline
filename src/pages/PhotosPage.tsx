import { useEffect, useState } from "react";

import { importPhotos } from "../services/photoImportService";
import {
    getPhotos,
    deletePhoto,
    updatePhoto,
    refreshPhotoMetadata,
} from "../services/photoService";
import { loadImage, openImageWindow } from "../services/imageService";
import { getTargets, Target } from "../services/targetService";
import { TargetPicker } from "../components/TargetPicker";
import { FullResolutionPrompt } from "../components/FullResolutionPrompt";

import { Photo } from "../types/photo";
import { formatDuration } from "../utils/format";

export function PhotosPage() {
    const [photos, setPhotos] = useState<Photo[]>([]);
    const [loading, setLoading] = useState(false);

    const [images, setImages] = useState<
        Record<string, string>
    >({});

    const [selectedPhoto, setSelectedPhoto] =
        useState<Photo | null>(null);

    const [photoToDelete, setPhotoToDelete] =
        useState<Photo | null>(null);

    const [photoToOpen, setPhotoToOpen] =
        useState<Photo | null>(null);

    const [targetId, setTargetId] =
        useState("");

    const [targets, setTargets] =
        useState<Target[]>([]);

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

    async function loadPhotos() {
        const data = await getPhotos();

        const nextImages: Record<
            string,
            string
        > = {};

        for (const photo of data) {
            try {
                nextImages[photo.id] =
                    await loadImage(
                        photo.file_path
                    );
            } catch (error) {
                console.error(
                    "Failed to load image:",
                    photo.file_path,
                    error
                );
            }
        }

        setImages(nextImages);
        setPhotos(data);

        if (
            selectedPhoto &&
            !data.find(
                (p) => p.id === selectedPhoto.id
            )
        ) {
            setSelectedPhoto(null);
        }
    }

    async function handleImport() {
        try {
            setLoading(true);

            await importPhotos();

            await loadPhotos();
            setTargets(await getTargets());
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
        loadPhotos();
        getTargets().then(setTargets);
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

    return (
        <>
            <header className="header">
                <h1>Photos</h1>

                <p>
                    Manage your astrophotography
                    library
                </p>

                <div className="header-actions">
                    <button
                        className="import-button"
                        onClick={handleImport}
                        disabled={loading}
                    >
                        {loading
                            ? "Importing..."
                            : "Import Photos"}
                    </button>
                </div>
            </header>

            <div className="photos-layout">
                {/* PHOTO GRID */}

                <div className="photo-library">
                    {photos.length === 0 && (
                        <div className="empty-library">
                            <h2>No photos yet</h2>

                            <p>
                                Import your first
                                astrophotography images.
                            </p>
                        </div>
                    )}

                    {photos.map((photo) => (
                        <div
                            key={photo.id}
                            className={`photo-library-card ${selectedPhoto?.id ===
                                photo.id
                                ? "selected-photo"
                                : ""
                                }`}
                            onClick={() =>
                                setSelectedPhoto(photo)
                            }
                        >
                            <button
                                className="delete-button"
                                onClick={(e) => {
                                    e.stopPropagation();

                                    setPhotoToDelete(photo);
                                }}
                            >
                                ✕
                            </button>

                            <div className="photo-placeholder compact-photo">
                                {images[photo.id] ? (
                                    <img
                                        className="library-image"
                                        src={images[photo.id]}
                                        alt={photo.target_name ?? "Astrophotography"}
                                    />
                                ) : (
                                    <div
                                        style={{
                                            fontSize: "4rem",
                                        }}
                                    >
                                    </div>
                                )}
                            </div>

                            <div className="photo-library-content">
                                <h3>
                                    {photo.target_name &&
                                        photo.target_name.trim() !==
                                        ""
                                        ? photo.target_name
                                        : "Untitled Target"}
                                </h3>

                                <p className="photo-date">
                                    {photo.capture_date
                                        ? new Date(
                                            photo.capture_date
                                        ).toLocaleDateString()
                                        : "Unknown Date"}
                                </p>

                                {photo.notes && (
                                    <p className="photo-description">
                                        {photo.notes}
                                    </p>
                                )}
                            </div>
                        </div>
                    ))}
                </div>

                {/* METADATA PANEL */}

                <aside className="photo-editor">
                    {!selectedPhoto && (
                        <div className="details-empty">
                            <h3>
                                No Photo Selected
                            </h3>

                            <p>
                                Select a photo to edit
                                metadata.
                            </p>
                        </div>
                    )}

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

                            {images[selectedPhoto.id] && (
                                <div className="editor-preview">
                                    <img
                                        className="editor-image clickable-image"
                                        title="Click to view full resolution"
                                        onClick={() =>
                                            setPhotoToOpen(selectedPhoto)
                                        }
                                        src={images[selectedPhoto.id]}
                                        alt={selectedPhoto.target_name ?? "Astrophotography"}
                                    />
                                </div>
                            )}

                            <button
                                className="cancel-button read-metadata-button"
                                onClick={handleRefreshMetadata}
                            >
                                Fill empty fields from file
                            </button>

                            <label>
                                Target Name
                            </label>

                            <TargetPicker
                                targets={targets}
                                value={targetId}
                                onChange={setTargetId}
                                onCreated={(t) =>
                                    setTargets((current) => [...current, t])
                                }
                            />

                            <label>
                                Capture Date
                            </label>

                            <input
                                type="date"
                                className="metadata-input"
                                value={captureDate}
                                onChange={(e) =>
                                    setCaptureDate(
                                        e.target.value
                                    )
                                }
                            />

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

            {photoToOpen && (
                <FullResolutionPrompt
                    title={
                        photoToOpen.target_name ??
                        photoToOpen.file_path.split("/").pop() ??
                        "This photo"
                    }
                    onCancel={() => setPhotoToOpen(null)}
                    onConfirm={() => {
                        openImageWindow(
                            photoToOpen.file_path,
                            photoToOpen.file_path.split("/").pop() ?? "Photo"
                        );

                        setPhotoToOpen(null);
                    }}
                />
            )}

            {/* DELETE MODAL */}

            {
                photoToDelete && (
                    <div
                        className="modal-overlay"
                        onClick={() =>
                            setPhotoToDelete(null)
                        }
                    >
                        <div
                            className="delete-modal"
                            onClick={(e) =>
                                e.stopPropagation()
                            }
                        >
                            <h2>
                                Remove Photo?
                            </h2>

                            <p>
                                <strong>
                                    {photoToDelete.file_path
                                        .split("/")
                                        .pop()}
                                </strong>
                            </p>

                            <div className="delete-warning">
                                <strong>
                                    Remove from Library
                                </strong>

                                <p>
                                    The AstroTimeline
                                    entry will be deleted.
                                </p>

                                <p>
                                    The original image
                                    remains on disk.
                                </p>
                            </div>

                            <div className="modal-actions">
                                <button
                                    className="cancel-button"
                                    onClick={() =>
                                        setPhotoToDelete(null)
                                    }
                                >
                                    Keep Photo
                                </button>

                                <button
                                    className="confirm-delete-button"
                                    onClick={confirmDelete}
                                >
                                    Remove from Library
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }
        </>
    );
}