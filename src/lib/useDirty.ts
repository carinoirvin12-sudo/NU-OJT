import { useEffect } from "react";

/*
 * Forms announce that they hold unsaved typing. While anything is dirty the app
 * skips the automatic refresh, so a half-finished entry is never wiped out by
 * data arriving from the server.
 */

const dirtyKeys = new Set<string>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function isDirty(): boolean {
  return dirtyKeys.size > 0;
}

export function subscribeDirty(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Marks this form dirty for as long as `dirty` is true (or until it unmounts).
 * Every form needs its own key so one form closing does not clear another's flag.
 */
export function useDirty(key: string, dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    if (!dirtyKeys.has(key)) {
      dirtyKeys.add(key);
      emit();
    }
    return () => {
      if (dirtyKeys.delete(key)) emit();
    };
  }, [key, dirty]);
}
