import { useCallback, useEffect, useRef, useState } from "react";

import { findDuplicatePhotos, getPhotos } from "../services/photoService";
import { getMissingPhotos } from "../services/maintenanceService";
import { loadThumbnails } from "../services/imageService";
import { Photo } from "../types/photo";

// The library's photos, plus the checks that run after each load (missing files, duplicates).
// A newer load always wins over an older one that finishes later.
export function useLibraryPhotos() {
    const [photos, setPhotos] = useState<Photo[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [missing, setMissing] = useState<Set<string>>(new Set());
    const [duplicates, setDuplicates] = useState<string[]>([]);
    const mounted = useRef(true);
    const request = useRef(0);

    const reload = useCallback(async () => {
        const current = ++request.current;
        const fresh = () => mounted.current && current === request.current;

        setLoading(true);
        setError(null);

        try {
            const data = await getPhotos();

            if (!fresh()) return data;
            setPhotos(data);

            getMissingPhotos()
                .then((list) => fresh() && setMissing(new Set(list.map((photo) => photo.id))))
                .catch((e) => console.error("Could not check missing photos:", e));

            findDuplicatePhotos()
                .then((list) => fresh() && setDuplicates(list))
                .catch((e) => console.error("Could not check duplicate photos:", e));

            return data;
        } catch (e) {
            console.error("Could not load library photos:", e);
            if (fresh()) setError(String(e));
            throw e;
        } finally {
            if (fresh()) setLoading(false);
        }
    }, []);

    useEffect(() => {
        mounted.current = true;

        return () => {
            mounted.current = false;
            request.current++;
        };
    }, []);

    return { photos, loading, error, missing, duplicates, reload };
}

// Preview images, loaded in the background once per photo.
export function usePhotoThumbnails(photos: Photo[]) {
    const [images, setImages] = useState<Record<string, string>>({});
    const [pending, setPending] = useState<Set<string>>(new Set());

    useEffect(() => {
        let cancelled = false;
        const todo = photos.filter((photo) => !images[photo.id]);

        setPending(new Set(todo.map((photo) => photo.id)));

        loadThumbnails(
            todo,
            (id, image) => {
                if (cancelled) return;
                setImages((current) => ({ ...current, [id]: image }));
                setPending((current) => {
                    const next = new Set(current);
                    next.delete(id);
                    return next;
                });
            },
            () => cancelled,
        )
            .catch((e) => console.error("Could not load library previews:", e))
            .finally(() => {
                if (!cancelled) setPending(new Set());
            });

        return () => { cancelled = true; };
        // Only a new photo list starts a new round; images already loaded are skipped.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [photos]);

    return { images, pending, resetImages: () => setImages({}) };
}
