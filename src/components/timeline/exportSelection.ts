// Photos picked for an export while the timeline is in selection mode.
export interface ExportSelection {
  selectedIds: ReadonlySet<string>;
  onToggle: (id: string) => void;
}
