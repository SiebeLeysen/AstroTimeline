import { PageSkeleton } from "../components/PageSkeleton";
import { useEffect, useState } from "react";

import { ConfirmDialog } from "../components/ConfirmDialog";
import { Dropdown } from "../components/Dropdown";
import { notify } from "../components/toast";
import { PageHeader } from "../components/PageHeader";
import { SetupsPanel } from "../components/gear/SetupsPanel";
import { usePersisted } from "../hooks/usePersisted";
import {
  createGear,
  deleteGear,
  Gear,
  GearInput,
  GearKind,
  GEAR_KINDS,
  gearSummary,
  listGear,
  updateGear,
} from "../services/gearService";

interface Form {
  kind: GearKind;
  name: string;
  notes: string;
  focal: string;
  aperture: string;
  width: string;
  height: string;
  pixel: string;
  headerNames: string;
  retired: boolean;
}

const EMPTY: Form = {
  kind: "telescope",
  name: "",
  notes: "",
  focal: "",
  aperture: "",
  width: "",
  height: "",
  pixel: "",
  headerNames: "",
  retired: false,
};

const num = (v: string) => {
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const str = (v: number | null) => (v == null ? "" : String(v));

function toInput(f: Form): GearInput {
  const optics = f.kind === "telescope";
  const sensor = f.kind === "camera";

  return {
    kind: f.kind,
    name: f.name,
    notes: f.notes,
    focal_length_mm: optics ? num(f.focal) : null,
    aperture_mm: optics ? num(f.aperture) : null,
    sensor_width_mm: sensor ? num(f.width) : null,
    sensor_height_mm: sensor ? num(f.height) : null,
    pixel_size_um: sensor ? num(f.pixel) : null,
    header_names: f.headerNames.split(",").map((n) => n.trim()).filter(Boolean),
    retired: f.retired,
  };
}

function toForm(g: Gear): Form {
  return {
    kind: g.kind,
    name: g.name,
    notes: g.notes,
    focal: str(g.focal_length_mm),
    aperture: str(g.aperture_mm),
    width: str(g.sensor_width_mm),
    height: str(g.sensor_height_mm),
    pixel: str(g.pixel_size_um),
    headerNames: g.header_names.join(", "),
    retired: g.retired,
  };
}

function usage(g: Gear) {
  const parts = [
    g.session_count && `${g.session_count} session${g.session_count === 1 ? "" : "s"}`,
    g.sub_count && `${g.sub_count} sub${g.sub_count === 1 ? "" : "s"}`,
    g.photo_count && `${g.photo_count} photo${g.photo_count === 1 ? "" : "s"}`,
  ].filter(Boolean);

  return parts.length ? `Used in ${parts.join(", ")}` : "Not used yet";
}

type Tab = "inventory" | "setups";

export function EquipmentPage() {
  const [tab, setTab] = usePersisted<Tab>("equipmentTab", "inventory");
  const [gear, setGear] = useState<Gear[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Gear | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  async function load() {
    try {
      setGear(await listGear());
    } catch (e) {
      notify(String(e), "error");
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function startCreate(kind: GearKind = "telescope") {
    setEditingId(null);
    setForm({ ...EMPTY, kind });
    setError(null);
  }

  function startEdit(g: Gear) {
    setEditingId(g.id);
    setForm(toForm(g));
    setError(null);
  }

  async function save() {
    if (!form) return;

    try {
      if (editingId) await updateGear(editingId, toInput(form));
      else await createGear(toInput(form));

      notify(editingId ? "Saved" : `${form.name.trim()} added`);
      setForm(null);
      await load();
    } catch (e) {
      setError(String(e));
    }
  }

  async function remove(g: Gear) {
    await deleteGear(g.id);
    setToDelete(null);
    await load();
  }

  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));

  return (
    <>
      <PageHeader
        eyebrow="Your gear"
        title="Equipment"
        actions={tab === "inventory" && (
          <button className="close-button" onClick={() => (form ? setForm(null) : startCreate())}>
            {form ? "Cancel" : "Add gear"}
          </button>
        )}
      />

      <div className="library-tabs equipment-tabs">
        <button className={`library-tab ${tab === "inventory" ? "active" : ""}`} onClick={() => setTab("inventory")}>Inventory</button>
        <button className={`library-tab ${tab === "setups" ? "active" : ""}`} onClick={() => setTab("setups")}>Planner setups</button>
      </div>

      {tab === "setups" && <SetupsPanel gear={gear} />}

      {tab === "inventory" && (
        <>
          {form && (
            <div className="event-form">
              <div className="metadata-row">
                <div>
                  <label>Kind</label>
                  <Dropdown
                    value={form.kind}
                    onChange={(v) => set({ kind: v as GearKind })}
                    options={GEAR_KINDS.map((k) => ({ value: k.kind, label: k.label }))}
                  />
                </div>
                <div>
                  <label>Name</label>
                  <input
                    className="metadata-input"
                    value={form.name}
                    placeholder="e.g. RedCat 51, ASI2600MM Pro, Antlia Ha 3nm"
                    onChange={(e) => set({ name: e.target.value })}
                  />
                </div>
              </div>

              {form.kind === "telescope" && (
                <div className="metadata-row">
                  <div>
                    <label>Focal length (mm)</label>
                    <input type="number" min="0" className="metadata-input" value={form.focal} onChange={(e) => set({ focal: e.target.value })} />
                  </div>
                  <div>
                    <label>Aperture (mm)</label>
                    <input type="number" min="0" className="metadata-input" value={form.aperture} onChange={(e) => set({ aperture: e.target.value })} />
                  </div>
                </div>
              )}

              {form.kind === "camera" && (
                <div className="metadata-row metadata-row-3">
                  <div>
                    <label>Sensor width (mm)</label>
                    <input type="number" min="0" step="any" className="metadata-input" value={form.width} onChange={(e) => set({ width: e.target.value })} />
                  </div>
                  <div>
                    <label>Sensor height (mm)</label>
                    <input type="number" min="0" step="any" className="metadata-input" value={form.height} onChange={(e) => set({ height: e.target.value })} />
                  </div>
                  <div>
                    <label>Pixel size ({"µ"}m)</label>
                    <input type="number" min="0" step="any" className="metadata-input" value={form.pixel} onChange={(e) => set({ pixel: e.target.value })} />
                  </div>
                </div>
              )}

              <label>Names in file headers</label>
              <input
                className="metadata-input"
                value={form.headerNames}
                placeholder="Comma separated, e.g. ZWO ASI2600MM Pro"
                onChange={(e) => set({ headerNames: e.target.value })}
              />
              <p className="muted">Imported subs whose TELESCOP, INSTRUME or FILTER match one of these are linked to this item.</p>

              <label>Notes</label>
              <textarea className="metadata-textarea compact-textarea" value={form.notes} onChange={(e) => set({ notes: e.target.value })} />

              <label className="checkbox-row">
                <input type="checkbox" checked={form.retired} onChange={(e) => set({ retired: e.target.checked })} />
                Retired (sold or no longer used; kept for history)
              </label>

              <button className="save-button" onClick={save} disabled={!form.name.trim()}>
                {editingId ? "Save" : "Add"}
              </button>

              {error && <div className="events-error">{error}</div>}
            </div>
          )}

          {!loaded && <PageSkeleton header={false} rows={2} />}

          {loaded && gear.length === 0 && !form && (
            <div className="empty-library">
              <h2>No gear yet</h2>
              <p>
                Add your telescopes, cameras, mounts and filters, or import FITS or XISF subs in Sessions:
                the gear named in their headers is added for you.
              </p>
            </div>
          )}

          {GEAR_KINDS.map(({ kind, plural }) => {
            const items = gear.filter((g) => g.kind === kind);

            if (items.length === 0) return null;

            return (
              <section key={kind} className="gear-section">
                <div className="gear-section-header">
                  <h2>{plural}</h2>
                  <button className="close-button" onClick={() => startCreate(kind)}>Add</button>
                </div>

                <div className="events-list">
                  {items.map((g) => (
                    <div key={g.id} className={`event-row setup-row ${g.retired ? "gear-retired" : ""}`}>
                      <div className="event-row-body">
                        <h3>{g.name}{g.retired && <span className="chip">Retired</span>}</h3>
                        {gearSummary(g) && <p>{gearSummary(g)}</p>}
                        <p className="muted">{usage(g)}{g.notes && ` · ${g.notes}`}</p>
                      </div>

                      <div className="event-row-meta">
                        <button className="close-button" onClick={() => startEdit(g)}>Edit</button>
                        <button className="danger-button" onClick={() => setToDelete(g)}>Delete</button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </>
      )}

      {toDelete && (
        <ConfirmDialog
          title={`Delete ${toDelete.name}?`}
          message={`${usage(toDelete)}. Those stay, only the link to this item goes. To keep its history, mark it retired instead.`}
          confirmLabel="Delete"
          onCancel={() => setToDelete(null)}
          onConfirm={() => remove(toDelete)}
        />
      )}
    </>
  );
}
