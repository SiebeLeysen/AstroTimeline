import { useEffect, useRef, useState } from "react";
import { TimelineItem } from "../../types/timeline";
import {
  renderTimelineExport,
  saveTimelineExport,
  timelineExportSignature,
  TimelineExportOptions,
} from "../../services/timelineExport";
import { notify } from "../toast";

interface Props {
  items: TimelineItem[];
  onClose: () => void;
}

export function TimelineExportDialog({ items, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<TimelineExportOptions>({
    scale: 2, orientation: "horizontal", dates: true, descriptions: false,
  });
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ blob: Blob; url: string; signature: string } | null>(null);
  const chosen = items.filter((item) => item.type === "photo");
  const signature = timelineExportSignature(chosen);
  const currentSignature = useRef(signature);
  const previousSignature = useRef(signature);
  currentSignature.current = signature;
  const currentPreview = preview?.signature === signature ? preview : null;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  useEffect(() => {
    if (previousSignature.current === signature) return;

    previousSignature.current = signature;
    if (preview || busy) setNotice("Photo details changed. Create a new preview.");
    setPreview(null);
    setProgress("");
    setError("");
  }, [signature, preview, busy]);

  function invalidate() {
    setPreview(null);
    setError("");
    setNotice("");
  }

  function updateOptions(next: TimelineExportOptions) {
    invalidate();
    setOptions(next);
  }

  async function createPreview() {
    const renderSignature = signature;
    setBusy(true);
    setError("");
    setNotice("");
    setPreview(null);
    try {
      const blob = await renderTimelineExport(chosen, options, (done, total) => {
        if (currentSignature.current === renderSignature) {
          setProgress(`Rendering ${done} of ${total}...`);
        }
      });
      if (currentSignature.current !== renderSignature) return;

      setPreview({ blob, url: URL.createObjectURL(blob), signature: renderSignature });
    } catch (e) {
      console.error("Timeline export failed:", e);
      if (currentSignature.current === renderSignature) {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  async function savePreview() {
    if (!currentPreview) return;
    setBusy(true);
    setError("");
    try {
      if (await saveTimelineExport(currentPreview.blob)) {
        notify("Timeline exported");
      }
    } catch (e) {
      console.error("Failed to save timeline:", e);
      setError(`Could not save the PNG: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="delete-modal timeline-export-modal"
      aria-labelledby="timeline-export-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="timeline-export-header">
        <h2 id="timeline-export-title">Export timeline</h2>
        <button type="button" className="close-button timeline-export-close"
          aria-label="Close export" title="Close export" disabled={busy} onClick={onClose}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6L18 18" />
            <path d="M18 6L6 18" />
          </svg>
        </button>
      </div>
      <p className="muted">
        {chosen.length} selected photo{chosen.length === 1 ? "" : "s"} on a connected timeline,
        using original-file images and full target names. Events are never included.
      </p>

      <fieldset disabled={busy} className="timeline-export-controls">
        <legend>Image options</legend>
        <div className="timeline-export-pickers">
          <fieldset className="timeline-export-picker">
            <legend>Layout</legend>
            <div className="timeline-export-choices">
              {(["horizontal", "vertical"] as const).map((orientation) => (
                <label className="timeline-export-choice" key={orientation}>
                  <input type="radio" name="export-orientation" value={orientation}
                    checked={options.orientation === orientation}
                    onChange={() => updateOptions({ ...options, orientation })} />
                  <span className="timeline-export-choice-body">
                    <span className={`timeline-export-layout-icon ${orientation}`} aria-hidden="true">
                      <i /><i /><i />
                    </span>
                    <strong>{orientation === "horizontal" ? "Horizontal" : "Vertical"}</strong>
                    <small>{orientation === "horizontal" ? "Left to right" : "Top to bottom"}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="timeline-export-picker">
            <legend>Resolution</legend>
            <div className="timeline-export-choices">
              {([1, 2] as const).map((scale) => (
                <label className="timeline-export-choice" key={scale}>
                  <input type="radio" name="export-resolution" value={scale}
                    checked={options.scale === scale}
                    onChange={() => updateOptions({ ...options, scale })} />
                  <span className="timeline-export-choice-body">
                    <span className="timeline-export-scale" aria-hidden="true">{scale}x</span>
                    <strong>{scale === 2 ? "High" : "Standard"}</strong>
                    <small>{scale === 2 ? "More detail, larger file" : "Smaller file, easy sharing"}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <p className="timeline-export-quality-note">Lossless PNG in both modes. High doubles the image dimensions.</p>
        <div className="timeline-export-options">
          <label>
            <input type="checkbox" checked={options.dates}
              onChange={(e) => updateOptions({ ...options, dates: e.target.checked })} />
            Dates
          </label>
          <label>
            <input type="checkbox" checked={options.descriptions}
              onChange={(e) => updateOptions({ ...options, descriptions: e.target.checked })} />
            Notes / descriptions
          </label>
        </div>

      </fieldset>

      {error && <p className="timeline-export-error" role="alert">{error}</p>}
      <p className="muted" role="status">{progress || notice}</p>
      {currentPreview && (
        <div className="timeline-export-preview">
          <h3>PNG preview</h3>
          <p className="muted">
            Follow the line {options.orientation === "horizontal" ? "from left to right" : "from top to bottom"}.
            Cards fit each photo without cropping; spacing is not to time scale.
          </p>
          <img src={currentPreview.url} alt="Exported timeline preview" />
        </div>
      )}
      <div className="modal-actions">
        <button className="cancel-button" disabled={busy} onClick={onClose}>Back to selection</button>
        <button className="save-button" disabled={busy || !chosen.length} onClick={createPreview}>
          {busy && progress ? "Rendering..." : currentPreview ? "Refresh preview" : "Create preview"}
        </button>
        <button className="save-button" disabled={busy || !currentPreview} onClick={savePreview}>Save PNG</button>
      </div>
    </dialog>
  );
}
