import { useEffect, useState } from "react";

import { loadImage } from "../services/imageService";

interface Props {
  path: string;
}

export function ImageViewer({ path }: Props) {
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fit, setFit] = useState(true);

  useEffect(() => {
    loadImage(path)
      .then(setSrc)
      .catch((e) => setError(String(e)));
  }, [path]);

  return (
    <div className={`viewer ${fit ? "viewer-fit" : "viewer-actual"}`}>
      {error && <div className="viewer-message">{error}</div>}

      {!src && !error && <div className="viewer-message">Loading...</div>}

      {src && (
        <img
          src={src}
          alt={path}
          title={fit ? "Click for 100%" : "Click to fit window"}
          onClick={() => setFit((f) => !f)}
        />
      )}
    </div>
  );
}
