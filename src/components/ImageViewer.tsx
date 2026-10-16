import { useEffect, useState } from "react";

import { loadImage } from "../services/imageService";

interface Props {
  path: string;
  title: string;
}

const STEP = 1.25;

export function ImageViewer({ path, title }: Props) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  // null means fit to the window; otherwise a multiple of the real pixel size.
  const [zoom, setZoom] = useState<number | null>(null);

  const fileName = path.split(/[\\/]/).pop() ?? path;

  useEffect(() => {
    document.title = title || fileName;

    loadImage(path)
      .then(setSrc)
      .catch((e) => setError(String(e)));
  }, [path, title, fileName]);

  const zoomBy = (factor: number) =>
    setZoom((z) => Math.min(Math.max((z ?? 1) * factor, 0.1), 8));

  return (
    <div className="viewer-shell">
      <header className="viewer-bar" data-tauri-drag-region>
        <div className="viewer-heading" data-tauri-drag-region>
          <h1 data-tauri-drag-region>{title || fileName}</h1>

          <span data-tauri-drag-region>
            {fileName}
            {natural && ` \u00b7 ${natural.w} \u00d7 ${natural.h} px`}
          </span>
        </div>

        <div className="viewer-controls">
          <button onClick={() => zoomBy(1 / STEP)} title="Zoom out">
            {"\u2212"}
          </button>

          <span className="viewer-zoom">{zoom ? `${Math.round(zoom * 100)}%` : "Fit"}</span>

          <button onClick={() => zoomBy(STEP)} title="Zoom in">
            +
          </button>

          <button className={zoom === null ? "active" : ""} onClick={() => setZoom(null)}>
            Fit
          </button>

          <button className={zoom === 1 ? "active" : ""} onClick={() => setZoom(1)}>
            100%
          </button>
        </div>
      </header>

      <main className="viewer-stage">
        {error && <div className="viewer-message">{error}</div>}

        {!src && !error && <div className="viewer-message">Loading...</div>}

        {src && (
          <img
            src={src}
            alt={title}
            className={zoom === null ? "viewer-image-fit" : "viewer-image-zoom"}
            style={zoom && natural ? { width: natural.w * zoom, height: natural.h * zoom } : undefined}
            onLoad={(e) =>
              setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
            }
            onDoubleClick={() => setZoom((z) => (z === null ? 1 : null))}
          />
        )}
      </main>
    </div>
  );
}
