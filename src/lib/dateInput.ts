import { parseReportDate } from "./dtrImport";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function iso(y: number, m: number, d: number): string {
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return "";
  return dt.toLocaleDateString("en-CA");
}
const fullYear = (s: string | undefined) =>
  s ? (s.length === 2 ? 2000 + +s : +s) : new Date().getFullYear();
const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/**
 * Reads a date the admin typed by hand and returns YYYY-MM-DD, or "" if it cannot be read.
 * Accepts: Nov 26, 2026 | Nov-26-26 | Nov 26 | 26 Nov 2026 | 11/26/2026 | 11/26 | 26/11/2026 | 2026-11-26.
 * Numbers are read as month/day, unless the first number is above 12 (then day/month).
 * A missing year means the current year.
 */
export function parseTypedDate(input: string): string {
  const s = input.trim().replace(/\s+/g, " ");
  if (!s) return "";
  const known = parseReportDate(s);
  if (known) return known;

  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    const [month, day] = a > 12 && b <= 12 ? [b, a] : [a, b];
    return iso(fullYear(m[3]), month, day);
  }
  m = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2})$/);
  if (m && monthOf(m[1])) return iso(fullYear(undefined), monthOf(m[1]), +m[2]);
  m = s.match(/^(\d{1,2}) ([A-Za-z]{3,9})\.?,?(?: (\d{2}|\d{4}))?$/);
  if (m && monthOf(m[2])) return iso(fullYear(m[3]), monthOf(m[2]), +m[1]);
  return "";
}