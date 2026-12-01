import { useEffect } from "react";
import { BRAND } from "./brand";

/** Sets the browser tab title, e.g. "DTR | Admin | OJT Tracker". */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} | ${BRAND.name}` : BRAND.name;
  }, [title]);
}