import { useEffect, useRef, useSyncExternalStore } from "react";
import { getDataVersion, subscribeDataVersion } from "./db";

/**
 * Re-renders the page whenever fresh data is downloaded from the server.
 * Pages that read with load() during render get the new values right away.
 */
export function useDataVersion(): number {
  return useSyncExternalStore(subscribeDataVersion, getDataVersion, getDataVersion);
}

/**
 * Like useDataVersion, but also runs a callback after a refresh so pages that
 * keep data in useState can copy the new values into that state.
 */
export function useDataRefresh(onRefresh: () => void) {
  const version = useDataVersion();
  const seen = useRef(version);
  const callback = useRef(onRefresh);

  useEffect(() => {
    callback.current = onRefresh;
  });

  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    callback.current();
  }, [version]);
}
