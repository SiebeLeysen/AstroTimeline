import { useEffect, useState } from "react";

import { usePanZoom } from "../hooks/usePanZoom";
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
  const pan = usePanZoom(natural);
  const { zoom } = pan;

  const fileName = path.split(/[\\/]/).pop() ?? path;

  useEffect(() => {
    document.title = title || fileName;

    loadImage(path)
      .then(setSrc)
      .catch((e) => setError(String(e)));
  }, [path, title, fileName]);

  const zoomBy = (factor: number) => pan.zoomAt(factor);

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

          <span className="viewer-zoom">{natural ? `${Math.round(pan.scale * 100)}%` : "\u2013"}</span>

          <button onClick={() => zoomBy(STEP)} title="Zoom in">
            +
          </button>

          <button className={zoom === null ? "active" : ""} onClick={pan.reset}>
            Fit
          </button>

          <button className={zoom === 1 ? "active" : ""} onClick={pan.actualSize}>
            100%
          </button>
        </div>
      </header>

      <main
        ref={pan.stageRef}
        className={`viewer-stage pan-stage ${pan.dragging ? "dragging" : ""}`}
        {...pan.stageProps}
      >
        {error && <div className="viewer-message">{error}</div>}

        {!src && !error && <div className="viewer-message">Loading...</div>}

        {src && (
          <img
            src={src}
            alt={title}
            className="pan-image"
            style={pan.imageStyle}
            onLoad={(e) =>
              setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
            }
            onError={() => {
              setSrc(null);
              setError("This image could not be shown.");
            }}
            onDoubleClick={() => (zoom === null ? pan.actualSize() : pan.reset())}
          />
        )}
      </main>
    </div>
  );
}
