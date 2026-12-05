import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

/** Router state the global search adds when it opens a page for one student. */
export type StudentFocusState = { focusStudent?: string };

/**
 * Runs `onFocus` once for every navigation that asks this page to jump to a
 * student. Pages use it to switch to the right section and filter down to them.
 * The same navigation never applies twice, so the admin can change filters
 * afterwards without being snapped back.
 */
export function useStudentFocus(onFocus: (studentId: string) => void) {
  const { state, key } = useLocation();
  const id = (state as StudentFocusState | null)?.focusStudent ?? null;
  const seen = useRef<string | null>(null);
  const callback = useRef(onFocus);

  // Keep the latest callback without making the navigation effect depend on it.
  useEffect(() => {
    callback.current = onFocus;
  });

  useEffect(() => {
    if (!id) return;
    const token = `${key}:${id}`;
    if (seen.current === token) return;
    seen.current = token;
    callback.current(id);
  }, [id, key]);
}
