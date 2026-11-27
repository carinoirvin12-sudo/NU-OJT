import type { DtrRecord } from "./storage";

/** A student with no record newer than this many days gets a warning. */
export const STALE_DAYS = 7;

export type Attention = { kind: "none" } | { kind: "stale"; days: number } | { kind: "ok" };

function daysSince(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const then = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today.getTime() - then.getTime()) / 86400000);
}

/** none = no record at all, stale = last record is older than STALE_DAYS, ok = recent. */
export function attentionOf(records: DtrRecord[]): Attention {
  if (records.length === 0) return { kind: "none" };
  const dates = records.map((r) => r.dateRecorded || r.periodEnd).filter(Boolean);
  if (dates.length === 0) return { kind: "ok" }; // no dates to judge by
  const latest = dates.sort().slice(-1)[0];
  const days = daysSince(latest);
  return days > STALE_DAYS ? { kind: "stale", days } : { kind: "ok" };
}

/** Hours that count as a full week. Used to colour the cells in the DTR grid. */
export const WEEK_TARGET = 40;

export type CellLevel = "full" | "part" | "low";

/** full = reached WEEK_TARGET, part = at least half of it, low = less than half. */
export function cellLevel(hours: number): CellLevel {
  if (hours >= WEEK_TARGET) return "full";
  if (hours >= WEEK_TARGET / 2) return "part";
  return "low";
}

export type TotalStatus = { kind: "done" | "progress" | "none"; label: string };

export function totalStatus(total: number, required: number): TotalStatus {
  if (required > 0 && total >= required) return { kind: "done", label: "Completed" };
  if (total <= 0) return { kind: "none", label: "No hours" };
  return { kind: "progress", label: "In progress" };
}