import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";

import { importPaths, importPhotos, ImportSummary, isImagePath } from "../services/photoImportService";
import { autoGroupNew } from "../services/autoGroup";
import { getPhotos } from "../services/photoService";
import { notify } from "../components/toast";
import { Photo } from "../types/photo";

export function importMessage(summary: ImportSummary) {
    const parts = [];

    if (summary.added > 0) parts.push(`Imported ${summary.added} photo${summary.added === 1 ? "" : "s"}`);
    if (summary.duplicates > 0) parts.push(`skipped ${summary.duplicates} already in the library`);
    if (summary.failed > 0) parts.push(`could not read ${summary.failed}`);

    return parts.length ? parts.join(", ") : "Nothing to import";
}

// Import through the file dialog or by dropping images on the window.
// onImported runs after new photos are in, so the page can reload what it shows.
export function usePhotoImport(photos: Photo[], onImported: () => Promise<unknown>) {
    const [busy, setBusy] = useState(false);
    const [dragging, setDragging] = useState(false);

    async function run(task: () => Promise<ImportSummary | null>) {
        setBusy(true);

        try {
            const before = photos;
            const summary = await task();

            const groups = await autoGroupNew(before, await getPhotos());

            if (groups > 0) notify(`Grouped new photos into ${groups} session${groups === 1 ? "" : "s"}`);

            await onImported();

            if (summary) notify(importMessage(summary), summary.failed > 0 ? "error" : "success");
        } catch (e) {
            notify(String(e), "error");
        } finally {
            setBusy(false);
        }
    }

    const importWithDialog = () => run(importPhotos);

    // Reassigned every render so the drop listener always sees current photos.
    const dropRef = useRef<(paths: string[]) => void>(() => {});

    dropRef.current = (paths) => {
        const images = paths.filter(isImagePath);

        if (images.length === 0) {
            notify("Drop JPG, PNG or TIFF images", "error");
            return;
        }

        void run(() => importPaths(images));
    };

    useEffect(() => {
        let unlisten: (() => void) | undefined;
        let disposed = false;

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
                if (disposed) u();
                else unlisten = u;
            });

        return () => {
            disposed = true;
            unlisten?.();
        };
    }, []);

    return { busy, setBusy, dragging, importWithDialog };
}
