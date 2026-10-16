import { useState } from "react";

import { Dropdown } from "../Dropdown";
import { TargetPicker } from "../TargetPicker";
import { Target } from "../../services/targetService";

export interface BulkChanges {
  targetId: string;
  equipment: string;
  location: string;
  stage: string;
}

interface Props {
  count: number;
  targets: Target[];
  busy: boolean;
  onTargetCreated: (t: Target) => void;
  onApply: (changes: BulkChanges) => void;
  onClose: () => void;
}

export function BulkEditModal({ count, targets, busy, onTargetCreated, onApply, onClose }: Props) {
  const [targetId, setTargetId] = useState("");
  const [equipment, setEquipment] = useState("");
  const [location, setLocation] = useState("");
  const [stage, setStage] = useState("");

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="delete-modal bulk-modal" onClick={(e) => e.stopPropagation()}>
        <h2>
          Edit {count} photo{count === 1 ? "" : "s"}
        </h2>

        <p className="muted">Only fields you fill in are changed.</p>

        <label>Target</label>
        <TargetPicker targets={targets} value={targetId} onChange={setTargetId} onCreated={onTargetCreated} />

        <label>Equipment</label>
        <input className="metadata-input" value={equipment} onChange={(e) => setEquipment(e.target.value)} />

        <label>Location</label>
        <input className="metadata-input" value={location} onChange={(e) => setLocation(e.target.value)} />

        <label>Version</label>
        <Dropdown
          value={stage}
          onChange={setStage}
          options={[
            { value: "", label: "Leave as is" },
            { value: "raw", label: "Raw" },
            { value: "stacked", label: "Stacked" },
            { value: "processed", label: "Processed" },
            { value: "none", label: "Clear" },
          ]}
        />

        <div className="modal-actions">
          <button className="cancel-button" onClick={onClose}>
            Cancel
          </button>

          <button className="save-button" onClick={() => onApply({ targetId, equipment, location, stage })} disabled={busy}>
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}
