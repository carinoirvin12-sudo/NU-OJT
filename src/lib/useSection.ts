import { useState } from "react";
import { load, save } from "./storage";

const KEY = "ojt_ui_section";

/**
 * The section tab (ITE401...) you picked is remembered across pages and refreshes.
 * `valid` = tabs that exist on this page; if the saved one is not among them, `fallback` is used.
 */
export function useSection(valid: string[], fallback?: string): [string, (s: string) => void] {
  const [pick, setPick] = useState(() => load<string>(KEY, ""));
  const current = valid.includes(pick) ? pick : (fallback ?? valid[0]);
  function set(s: string) {
    setPick(s);
    save(KEY, s);
  }
  return [current, set];
}