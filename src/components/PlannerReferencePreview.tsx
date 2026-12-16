import { useEffect, useState, type MouseEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";

import type { Fov } from "../services/planner/planner";
import type { CatalogObject } from "../services/planner/plannerService";
import {
  acquireReferencePhotos,
  type ReferencePhoto,
} from "../services/planner/referencePreviewService";
import { TargetPreview } from "./TargetPreview";
import { notify } from "./toast";

interface Props {
  object: CatalogObject;
  fov: Fov | null;
  near: boolean;
  commonNameIsUnique: boolean;
}

export function ReferenceCredit({ photo }: { photo: ReferencePhoto }) {
  const openLink = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void openUrl(event.currentTarget.href).catch((error) => {
      console.error("Could not open reference photo credit:", error);
      notify("Could not open the reference photo credit.");
    });
  };

  return (
    <p className="reference-preview-credit">
      <a href={photo.fileUrl} onClick={openLink}>
        {photo.author ? `${photo.author} / Commons` : "Wikimedia Commons"}
      </a>
      {" · "}
      {photo.licenseUrl
        ? <a href={photo.licenseUrl} onClick={openLink}>{photo.license}</a>
        : photo.license}
      {" · cropped"}
    </p>
  );
}

export function PlannerReferencePreview({ object, fov, near, commonNameIsUnique }: Props) {
  const [photos, setPhotos] = useState<ReferencePhoto[]>([]);
  const [index, setIndex] = useState(0);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [searched, setSearched] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!near) return;
    let active = true;
    const subscription = acquireReferencePhotos({
      name: object.name,
      commonName: commonNameIsUnique ? object.common_name : "",
      kind: object.kind,
    });
    subscription.promise.then(
      (found) => {
        if (active) {
          setPhotos(found);
          setIndex(0);
          setFailed(false);
          setSearched(true);
        }
      },
      (error) => {
        if (active) {
          console.error("Could not load a reference photo:", object.name, error);
          setFailed(true);
          setSearched(true);
        }
      },
    );
    return () => {
      active = false;
      subscription.release();
    };
  }, [near, object.name, object.common_name, object.kind, commonNameIsUnique, retry]);

  const photo = photos[index];
  const [imageData, setImageData] = useState<{ url: string; data: string } | null>(null);

  // The thumbnail comes through the app, not the web view, which was very slow to fetch it.
  useEffect(() => {
    if (!photo) return;
    let active = true;
    const skip = (error: unknown) => {
      if (!active) return;
      console.error("Could not load reference photo:", photo.fileUrl, error);
      setIndex((current) => current + 1);
      if (index + 1 >= photos.length) setFailed(true);
    };
    invoke<string>("load_reference_image", { url: photo.url }).then(
      (data) => active && setImageData({ url: photo.url, data }),
      skip,
    );
    return () => {
      active = false;
    };
  }, [photo, index, photos.length]);

  const src = imageData?.url === photo?.url ? imageData?.data : undefined;
  const loaded = photo && loadedUrl === photo.url;
  const retryReference = () => {
    setFailed(false);
    setSearched(false);
    setIndex(0);
    setRetry((current) => current + 1);
  };

  return (
    <div className="planner-reference-swap">
      {!loaded && <TargetPreview object={object} fov={fov} compact onRetry={retryReference} />}
      {photo && src && (
        <div className={loaded ? "" : "planner-reference-pending"} aria-hidden={!loaded}>
          <div className="sheet-preview planner-reference-photo" title="Reference photo; framing may differ from your setup">
            <img
              key={photo.url}
              src={src}
              alt={`${object.common_name || object.name} reference astrophotograph`}
              decoding="async"
              onLoad={() => setLoadedUrl(photo.url)}
              onError={() => {
                console.error("Could not display reference photo:", photo.fileUrl);
                setLoadedUrl(null);
                setIndex((current) => current + 1);
                if (index + 1 >= photos.length) setFailed(true);
              }}
            />
            <span>Reference</span>
          </div>
          {loaded && <ReferenceCredit photo={photo} />}
        </div>
      )}
      {/* Say what is going on, so the survey standing in is not mistaken for the answer. */}
      {!loaded && !failed && near && (
        <p className="reference-preview-error" role="status">
          {!searched || photo ? "Finding a reference photo..." : "No reference photo found; showing the sky survey."}
        </p>
      )}
      {!loaded && failed && (
        <p className="reference-preview-error" role="status">
          Reference unavailable.{" "}
          <button
            type="button"
            className="survey-preview-retry"
            aria-label={`Retry reference photo for ${object.common_name || object.name}`}
            onClick={(event) => {
              event.stopPropagation();
              retryReference();
            }}
          >
            Retry
          </button>
        </p>
      )}
    </div>
  );
}
