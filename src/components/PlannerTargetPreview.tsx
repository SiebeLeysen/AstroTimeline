import { useEffect, useState } from "react";

import { useNearViewport } from "../hooks/useNearViewport";
import type { Photo } from "../types/photo";
import { loadThumbnail } from "../services/imageService";
import type { CatalogObject } from "../services/planner/plannerService";
import type { Fov } from "../services/planner/planner";
import { SOLAR_NAMES } from "../services/planner/solarSystem";
import { PlannerReferencePreview } from "./PlannerReferencePreview";
import { TargetPreview } from "./TargetPreview";

// What stands in for a target you have not photographed: the sky survey, framed like your
// setup, or a reference astrophotograph from Wikimedia Commons for inspiration.
export type PreviewSource = "survey" | "reference";

interface Props {
  object: CatalogObject;
  fov: Fov | null;
  photos: readonly Photo[];
  commonNameIsUnique: boolean;
  source?: PreviewSource;
}

export function PlannerTargetPreview({ object, fov, photos, commonNameIsUnique, source = "survey" }: Props) {
  const { ref, near } = useNearViewport(true);
  const [image, setImage] = useState<{ src: string; index: number } | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [showSurvey, setShowSurvey] = useState(photos.length === 0);

  useEffect(() => {
    let active = true;
    if (!near || photos.length === 0) return;
    const timer = window.setTimeout(() => {
      if (active) setShowSurvey(true);
    }, 300);

    async function loadPhoto() {
      for (let index = photoIndex; index < photos.length; index++) {
        const photo = photos[index];
        try {
          const thumbnail = await loadThumbnail(photo.file_path, 192);
          if (active) {
            window.clearTimeout(timer);
            setImage({ src: thumbnail, index });
          }
          return;
        } catch (error) {
          console.error("Could not load the target's photo preview:", photo.file_path, error);
        }
        if (!active) return;
      }
      if (active) {
        window.clearTimeout(timer);
        setShowSurvey(true);
      }
    }

    void loadPhoto();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [near, photoIndex, photos]);

  return (
    <div ref={ref}>
      {image ? (
        <div className="sheet-preview planner-own-preview" title="Your photo">
          <img
            src={image.src}
            alt={`${object.common_name || object.name} \u2014 your photo`}
            onError={() => {
              console.error("Could not display the target's photo preview:", object.name);
              setImage(null);
              setPhotoIndex(image.index + 1);
              if (image.index + 1 >= photos.length) setShowSurvey(true);
            }}
          />
          <span>Your photo</span>
        </div>
      ) : !showSurvey || (!near && SOLAR_NAMES.has(object.name)) ? (
        <div className="sheet-preview loading-shimmer">
          <div className="sheet-preview-message" role="status">Loading...</div>
        </div>
      ) : SOLAR_NAMES.has(object.name) || source === "survey" ? (
        <TargetPreview object={object} fov={fov} compact />
      ) : (
        <PlannerReferencePreview
          key={`${object.name}:${commonNameIsUnique ? object.common_name : ""}`}
          object={object}
          fov={fov}
          near={near}
          commonNameIsUnique={commonNameIsUnique}
        />
      )}
    </div>
  );
}
