import { load } from "./storage";
import type { Student } from "./storage";

/** Where each company's MOU (Memorandum of Understanding) stands. */
export const MOU_KEY = "ojt_mou";

/** In order, from first step to last. A company with no record yet is on the first one. */
export const MOU_STATUSES = ["For signature", "Signed and printed", "Notarized"] as const;
export type MouStatus = (typeof MOU_STATUSES)[number];
export const DEFAULT_MOU: MouStatus = MOU_STATUSES[0];

/** One record per company. Every intern at that company shares it. */
export type MouRecord = {
  companyKey: string;
  status: MouStatus;
  updatedOn: string; // YYYY-MM-DD
  address: string;
  contactPerson: string;
  contactNumber: string;
  email: string;
};

/** Company names are compared ignoring capital letters and extra spaces. */
export const companyKey = (name?: string) =>
  (name ?? "").trim().toLowerCase().replace(/\s+/g, " ");

const isStatus = (s: unknown): s is MouStatus => MOU_STATUSES.includes(s as MouStatus);

/** Saved records. Anything saved by the older per-student version is ignored. */
export const loadMou = () => load<MouRecord[]>(MOU_KEY, []).filter((m) => isStatus(m.status));

/** The record for a company, or an empty one if it has never been saved. */
export function mouRecord(records: MouRecord[], key: string): MouRecord {
  return (
    records.find((m) => m.companyKey === key) ?? {
      companyKey: key,
      status: DEFAULT_MOU,
      updatedOn: "",
      address: "",
      contactPerson: "",
      contactNumber: "",
      email: "",
    }
  );
}

/**
 * The status of the company the student belongs to. The student page is unchanged:
 * it still asks for the student's own MOU, which now comes from their company.
 */
export function mouOf(records: MouRecord[], studentId?: string): { status: MouStatus; updatedOn: string } {
  if (!studentId) return { status: DEFAULT_MOU, updatedOn: "" };
  const student = load<Student[]>("ojt_students", []).find((s) => s.id === studentId);
  const r = mouRecord(records, companyKey(student?.company));
  return { status: r.status, updatedOn: r.updatedOn };
}

/** CSS class for the coloured status label. */
export const mouChip = (s: MouStatus) =>
  s === "Notarized" ? "mou-chip mou-done" : s === "Signed and printed" ? "mou-chip mou-printed" : "mou-chip mou-sign";

/** Today as YYYY-MM-DD in the computer's own time zone. */
export const todayISO = () => new Date().toLocaleDateString("en-CA");
