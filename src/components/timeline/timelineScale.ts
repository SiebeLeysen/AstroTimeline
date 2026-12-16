export const DAY_MS = 86400000;

export type TickUnit = "day" | "week" | "month" | "year";

export function getTicks(start: number, end: number, pxPerDay: number) {
  const unit: TickUnit =
    pxPerDay >= 40 ? "day"
    : pxPerDay >= 8 ? "week"
    : pxPerDay >= 2 ? "month"
    : "year";

  const d = new Date(start);
  d.setHours(0, 0, 0, 0);

  if (unit === "week") {
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  } else if (unit === "month") {
    d.setDate(1);
  } else if (unit === "year") {
    d.setMonth(0, 1);
  }

  const ticks: { time: number; label: string }[] = [];

  while (d.getTime() <= end && ticks.length < 2000) {
    if (d.getTime() >= start) {
      ticks.push({
        time: d.getTime(),
        label:
          unit === "year"
            ? String(d.getFullYear())
            : unit === "month"
              ? d.toLocaleDateString(undefined, { month: "short", year: "2-digit" })
              : d.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
      });
    }

    if (unit === "day") d.setDate(d.getDate() + 1);
    else if (unit === "week") d.setDate(d.getDate() + 7);
    else if (unit === "month") d.setMonth(d.getMonth() + 1);
    else d.setFullYear(d.getFullYear() + 1);
  }

  return ticks;
}
