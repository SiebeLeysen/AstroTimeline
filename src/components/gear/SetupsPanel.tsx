import { useEffect, useState } from "react";

import { ConfirmDialog } from "../ConfirmDialog";
import { Dropdown } from "../Dropdown";
import { notify } from "../toast";
import {
  createSetup,
  deleteSetup,
  fovArcmin,
  getSetups,
  SENSOR_PRESETS,
  Setup,
  updateSetup,
} from "../../services/planner/plannerService";
import { Gear } from "../../services/gearService";

interface Form {
  name: string;
  focal: string;
  aperture: string;
  camera: string;
  width: string;
  height: string;
}

const EMPTY: Form = {
  name: "",
  focal: "",
  aperture: "",
  camera: "",
  width: "",
  height: "",
};

function formatFov(arcmin: number) {
  return `${(arcmin / 60).toFixed(2)}\u00b0`;
}

// Telescope and camera pairs for the planner, which frames targets with their field of view.
export function SetupsPanel({ gear }: { gear: Gear[] }) {
  const [setups, setSetups] = useState<Setup[]>([]);
  const [form, setForm] = useState<Form>(EMPTY);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [setupToDelete, setSetupToDelete] = useState<Setup | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setSetups(await getSetups());
  }

  useEffect(() => {
    load();
  }, []);

  function update(patch: Partial<Form>) {
    setForm((f) => ({ ...f, ...patch }));
  }

  function startCreate() {
    setEditingId(null);
    setForm(EMPTY);
    setError(null);
    setShowForm(true);
  }

  function startEdit(setup: Setup) {
    setEditingId(setup.id);
    setForm({
      name: setup.name,
      focal: String(setup.focal_length_mm),
      aperture: String(setup.aperture_mm),
      camera: setup.camera_name,
      width: String(setup.sensor_width_mm),
      height: String(setup.sensor_height_mm),
    });
    setError(null);
    setShowForm(true);
  }

  const focal = parseFloat(form.focal);
  const width = parseFloat(form.width);
  const height = parseFloat(form.height);
  const aperture = parseFloat(form.aperture);

  const valid =
    form.name.trim() !== "" && focal > 0 && width > 0 && height > 0;

  async function handleSave() {
    const input = {
      name: form.name,
      focal_length_mm: focal,
      aperture_mm: aperture > 0 ? aperture : 0,
      camera_name: form.camera,
      sensor_width_mm: width,
      sensor_height_mm: height,
    };

    try {
      if (editingId) {
        await updateSetup(editingId, input);
        notify("Setup saved");
      } else {
        await createSetup(input);
        notify("Setup created");
      }

      setShowForm(false);
      setError(null);

      await load();
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleDelete(id: string) {
    await deleteSetup(id);

    setSetupToDelete(null);

    await load();
  }

  return (
    <>
      <div className="gear-section-header">
        <p className="muted">Setups give the Planner a field of view. Fill one from your inventory or type the numbers.</p>
        <button className="close-button" onClick={showForm ? () => setShowForm(false) : startCreate}>
          {showForm ? "Cancel" : "Add setup"}
        </button>
      </div>

      {showForm && (
        <div className="event-form">
          <label>Setup name</label>
          <input
            className="metadata-input"
            value={form.name}
            placeholder="e.g. RedCat 51 + ASI533"
            onChange={(e) => update({ name: e.target.value })}
          />

          {gear.some((g) => g.kind === "telescope" || g.kind === "camera") && (
            <div className="metadata-row">
              {(["telescope", "camera"] as const).map((kind) => (
                <div key={kind}>
                  <label>{kind === "telescope" ? "From a telescope" : "From a camera"}</label>
                  <Dropdown
                    value=""
                    placeholder="Choose..."
                    options={gear
                      .filter((g) => g.kind === kind && !g.retired)
                      .map((g) => ({ value: g.id, label: g.name }))}
                    onChange={(id) => {
                      const g = gear.find((x) => x.id === id);

                      if (!g) return;

                      if (kind === "telescope") {
                        update({
                          name: form.name || g.name,
                          focal: g.focal_length_mm ? String(g.focal_length_mm) : form.focal,
                          aperture: g.aperture_mm ? String(g.aperture_mm) : form.aperture,
                        });
                      } else {
                        update({
                          camera: g.name,
                          width: g.sensor_width_mm ? String(g.sensor_width_mm) : form.width,
                          height: g.sensor_height_mm ? String(g.sensor_height_mm) : form.height,
                        });
                      }
                    }}
                  />
                </div>
              ))}
            </div>
          )}

          <div className="metadata-row">
            <div>
              <label>Focal length (mm)</label>
              <input
                type="number"
                min="0"
                className="metadata-input"
                value={form.focal}
                onChange={(e) => update({ focal: e.target.value })}
              />
            </div>

            <div>
              <label>Aperture (mm)</label>
              <input
                type="number"
                min="0"
                className="metadata-input"
                value={form.aperture}
                onChange={(e) => update({ aperture: e.target.value })}
              />
            </div>
          </div>

          <label>Camera</label>
          <input
            className="metadata-input"
            value={form.camera}
            onChange={(e) => update({ camera: e.target.value })}
          />

          <label>Sensor preset</label>
          <Dropdown
            searchable
            value=""
            placeholder="Choose a common sensor..."
            options={SENSOR_PRESETS.map((p, i) => ({
              value: String(i),
              label: p.name,
              sub: `${p.width} x ${p.height} mm`,
            }))}
            onChange={(v) => {
              const preset = SENSOR_PRESETS[Number(v)];

              if (preset) {
                update({
                  width: String(preset.width),
                  height: String(preset.height),
                  camera: form.camera || preset.name,
                });
              }
            }}
          />

          <div className="metadata-row">
            <div>
              <label>Sensor width (mm)</label>
              <input
                type="number"
                min="0"
                step="any"
                className="metadata-input"
                value={form.width}
                onChange={(e) => update({ width: e.target.value })}
              />
            </div>

            <div>
              <label>Sensor height (mm)</label>
              <input
                type="number"
                min="0"
                step="any"
                className="metadata-input"
                value={form.height}
                onChange={(e) => update({ height: e.target.value })}
              />
            </div>
          </div>

          {focal > 0 && width > 0 && height > 0 && (
            <p className="muted">
              Field of view: {formatFov(fovArcmin(width, focal))} x{" "}
              {formatFov(fovArcmin(height, focal))}
              {aperture > 0 && ` \u00b7 f/${(focal / aperture).toFixed(1)}`}
            </p>
          )}

          <button className="save-button" onClick={handleSave} disabled={!valid}>
            {editingId ? "Save setup" : "Create setup"}
          </button>

          {error && <div className="events-error">{error}</div>}
        </div>
      )}

      <div className="events-list">
        {setups.length === 0 && !showForm && (
          <div className="empty-library">
            <h2>No setups yet</h2>

            <p>Add a telescope and camera to plan observations around its field of view.</p>
          </div>
        )}

        {setups.map((setup) => (
          <div key={setup.id} className="event-row setup-row">
            <div className="event-row-body">
              <h3>{setup.name}</h3>

              <p>
                {setup.focal_length_mm} mm
                {setup.aperture_mm > 0 &&
                  ` f/${(setup.focal_length_mm / setup.aperture_mm).toFixed(1)}`}
                {setup.camera_name && ` \u00b7 ${setup.camera_name}`}
              </p>

              <p>
                Field of view{" "}
                {formatFov(fovArcmin(setup.sensor_width_mm, setup.focal_length_mm))} x{" "}
                {formatFov(fovArcmin(setup.sensor_height_mm, setup.focal_length_mm))}
              </p>
            </div>

            <div className="event-row-meta">
              <button className="close-button" onClick={() => startEdit(setup)}>
                Edit
              </button>

              <button className="danger-button" onClick={() => setSetupToDelete(setup)}>
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>

      {setupToDelete && (
        <ConfirmDialog
          title="Delete setup?"
          message={`${setupToDelete.name} will be removed. Your photos are not affected.`}
          confirmLabel="Delete"
          onCancel={() => setSetupToDelete(null)}
          onConfirm={() => handleDelete(setupToDelete.id)}
        />
      )}
    </>
  );
}