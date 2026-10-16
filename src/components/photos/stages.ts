export const STAGE_LABELS: Record<string, string> = {
  raw: "Raw",
  stacked: "Stacked",
  processed: "Processed",
};

export const stageLabel = (stage?: string | null) => (stage ? STAGE_LABELS[stage] : "Unlabelled");
