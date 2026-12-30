import { Photo } from "../../types/photo";
import { photoEquipment } from "../../services/photoService";
import { targetDisplayName } from "../../services/astronomy/catalogNames";

export interface PhotoFilterState {
    query: string;
    target: string;
    equipment: string;
    year: string;
    sort: string;
}

const yearOf = (p: Photo) => (p.capture_date ? String(new Date(p.capture_date).getFullYear()) : undefined);

// The values the filter menus offer, taken from the photos themselves.
export function photoFacets(photos: Photo[]) {
    const uniq = (values: (string | undefined)[]) =>
        [...new Set(values.filter((v): v is string => !!v?.trim()))].sort();

    return {
        targets: uniq(photos.map((p) => p.target_name)),
        equipment: uniq(photos.flatMap(photoEquipment)),
        years: uniq(photos.map(yearOf)).reverse(),
    };
}

export function filterPhotos(photos: Photo[], f: PhotoFilterState, commonNames: ReadonlyMap<string, string>) {
    const q = f.query.trim().toLowerCase();
    const seconds = (p: Photo) => (p.exposure_seconds ?? 0) * (p.exposure_count ?? 1);
    const time = (p: Photo) => (p.capture_date ? new Date(p.capture_date).getTime() : 0);
    const name = (p: Photo) => targetDisplayName(p.target_name, commonNames);

    const matches = (p: Photo) =>
        (!f.target || p.target_name === f.target) &&
        (!f.equipment || photoEquipment(p).includes(f.equipment)) &&
        (!f.year || yearOf(p) === f.year) &&
        (!q ||
            [p.target_name, name(p), p.notes, ...photoEquipment(p), p.location_name]
                .filter(Boolean)
                .join(" ")
                .toLowerCase()
                .includes(q));

    const compare = (a: Photo, b: Photo) =>
        f.sort === "oldest"
            ? time(a) - time(b)
            : f.sort === "target"
                ? name(a).localeCompare(name(b))
                : f.sort === "integration"
                    ? seconds(b) - seconds(a)
                    : time(b) - time(a);

    return photos.filter(matches).sort(compare);
}

// Splits target groups into runs: consecutive single-capture targets together, others alone.
export function groupRuns<G extends { tiles: unknown[] }>(groups: G[]) {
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
