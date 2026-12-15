import { ReactNode } from "react";

import { PhotoTargetGroup } from "./gallery";
import { Tile } from "./PhotoTile";
import { groupRuns } from "./filterPhotos";
import { formatDuration } from "../../utils/format";

interface Props {
    groupByTarget: boolean;
    groups: PhotoTargetGroup[];
    tiles: Tile[];
    images: Record<string, string>;
    renderTile: (tile: Tile) => ReactNode;
}

// The photo grid, either one section per target or one flat grid.
export function PhotoGallery({ groupByTarget, groups, tiles, images, renderTile }: Props) {
    if (!groupByTarget) return <div className="photo-target-grid">{tiles.map(renderTile)}</div>;

    return (
        <>
            {groupRuns(groups).map((run) =>
                run.single ? (
                    // Targets with a single capture share one grid: the tile already names
                    // the target, so a header per photo would only push the rest off screen.
                    <div className="photo-target-grid photo-target-singles" key={`singles-${run.groups[0].key}`}>
                        {run.groups.map((group) => renderTile(group.tiles[0]))}
                    </div>
                ) : (
                    run.groups.map((group) => (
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
                    ))
                ),
            )}
        </>
    );
}

export function GallerySkeleton() {
    return (
        <div className="photo-target-grid photo-gallery-skeleton" aria-hidden="true">
            {[0, 1, 2, 3].map((index) => (
                <div className="photo-library-card" key={index}>
                    <div className="photo-placeholder photo-library-preview loading-shimmer" />
                    <div className="photo-gallery-skeleton-caption loading-shimmer" />
                </div>
            ))}
        </div>
    );
}
