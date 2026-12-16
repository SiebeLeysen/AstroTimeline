import { Dropdown } from "../Dropdown";
import { targetDisplayName } from "../../services/astronomy/catalogNames";

interface Option {
  value: string;
  label: string;
}

interface Props {
  query: string;
  onQuery: (v: string) => void;
  target: string;
  onTarget: (v: string) => void;
  equipment: string;
  onEquipment: (v: string) => void;
  year: string;
  onYear: (v: string) => void;
  sort: string;
  onSort: (v: string) => void;
  facets: { targets: string[]; equipment: string[]; years: string[] };
  targetNames: ReadonlyMap<string, string>;
  countText: string;
  selectMode: boolean;
  onToggleSelect: () => void;
}

const SORTS: Option[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "target", label: "Target A to Z" },
  { value: "integration", label: "Most integration" },
];

const withAll = (label: string, values: string[]): Option[] => [
  { value: "", label },
  ...values.map((v) => ({ value: v, label: v })),
];

export function PhotoFilters(p: Props) {
  return (
    <div className="photo-filters">
      <input
        className="metadata-input filter-search"
        placeholder="Search target, notes, equipment, location..."
        value={p.query}
        onChange={(e) => p.onQuery(e.target.value)}
      />

      <Dropdown className="filter-dropdown" value={p.target} onChange={p.onTarget} options={[
        { value: "", label: "All targets" },
        ...p.facets.targets.map((value) => {
          const label = targetDisplayName(value, p.targetNames);
          return { value, label, sub: label !== value ? value : undefined };
        }),
      ]} />

      <Dropdown className="filter-dropdown" value={p.equipment} onChange={p.onEquipment} options={withAll("All equipment", p.facets.equipment)} />

      <Dropdown className="filter-dropdown" value={p.year} onChange={p.onYear} options={withAll("All years", p.facets.years)} />

      <Dropdown className="filter-dropdown" value={p.sort} onChange={p.onSort} options={SORTS} />

      <span className="muted filter-count">{p.countText}</span>

      <button className="close-button" onClick={p.onToggleSelect}>
        {p.selectMode ? "Done selecting" : "Select"}
      </button>
    </div>
  );
}
