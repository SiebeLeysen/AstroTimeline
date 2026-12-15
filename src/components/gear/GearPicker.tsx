import { Gear, GEAR_KINDS } from "../../services/gearService";

interface Props {
  gear: Gear[];
  selected: string[];
  // Linked some other way (file headers) and so not removable here.
  locked?: Set<string>;
  onChange: (ids: string[]) => void;
}

// Gear as toggle chips, grouped by kind. Retired gear shows only when it is already chosen.
export function GearPicker({ gear, selected, locked, onChange }: Props) {
  const chosen = new Set(selected);

  if (gear.length === 0) {
    return <p className="muted">Add telescopes, cameras, mounts and filters under Equipment to link them here.</p>;
  }

  function toggle(id: string) {
    const next = new Set(chosen);

    if (next.has(id)) next.delete(id);
    else next.add(id);

    onChange([...next]);
  }

  return (
    <div className="gear-picker">
      {GEAR_KINDS.map(({ kind, plural }) => {
        const items = gear.filter((g) => g.kind === kind && (!g.retired || chosen.has(g.id)));

        if (items.length === 0) return null;

        return (
          <div key={kind} className="gear-picker-group">
            <span className="gear-picker-kind">{plural}</span>
            <div className="gear-chips">
              {items.map((g) => {
                const isLocked = locked?.has(g.id) ?? false;

                return (
                  <button
                    key={g.id}
                    type="button"
                    className={`gear-chip ${chosen.has(g.id) ? "gear-chip-on" : ""}`}
                    aria-pressed={chosen.has(g.id)}
                    disabled={isLocked}
                    title={isLocked ? "Named in this night's file headers" : undefined}
                    onClick={() => toggle(g.id)}
                  >
                    {g.name}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
