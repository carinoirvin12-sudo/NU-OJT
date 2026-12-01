import { load } from "./storage";

/** Where each student's MOU (Memorandum of Understanding) stands. */
export const MOU_KEY = "ojt_mou";

/** In order, from first step to last. A student with no record yet is on the first one. */
export const MOU_STATUSES = ["For signature", "Signed and printed", "Notarized"] as const;
export type MouStatus = (typeof MOU_STATUSES)[number];
export const DEFAULT_MOU: MouStatus = MOU_STATUSES[0];

export type MouRecord = {
  studentId: string;
  status: MouStatus;
  updatedOn: string; // YYYY-MM-DD
};

const isStatus = (s: unknown): s is MouStatus => MOU_STATUSES.includes(s as MouStatus);

/** Saved records. Anything saved by the older Passed / Not passed version is ignored. */
export const loadMou = () => load<MouRecord[]>(MOU_KEY, []).filter((m) => isStatus(m.status));

export function mouOf(records: MouRecord[], studentId?: string): { status: MouStatus; updatedOn: string } {
  const r = records.find((m) => m.studentId === studentId);
  return r ? { status: r.status, updatedOn: r.updatedOn } : { status: DEFAULT_MOU, updatedOn: "" };
}

/** CSS class for the coloured status label. */
export const mouChip = (s: MouStatus) =>
  s === "Notarized" ? "mou-chip mou-done" : s === "Signed and printed" ? "mou-chip mou-printed" : "mou-chip mou-sign";

/** Today as YYYY-MM-DD in the computer's own time zone. */
export const todayISO = () => new Date().toLocaleDateString("en-CA");