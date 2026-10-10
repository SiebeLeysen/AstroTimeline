export function formatDuration(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.round((totalSeconds % 3600) / 60);

  if (hours === 0) {
    return minutes === 0
      ? `${Math.round(totalSeconds)}s`
      : `${minutes}m`;
  }

  return `${hours}h ${minutes}m`;
}
