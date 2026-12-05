/**
 * The keyboard hint for the "find a student" search.
 *
 * Chrome and Safari let web pages keep Ctrl/Cmd + K, but Edge and Firefox use
 * it to focus their own search bar and cannot be blocked. There, Ctrl/Cmd +
 * Alt + K is the safe alternative (the same fallback GitHub uses).
 */
export function findStudentShortcut(): string {
  if (typeof navigator === "undefined") return "Ctrl K";
  const ua = navigator.userAgent;
  const mac = /Mac|iPhone|iPad|iPod/.test(ua);
  const takenByBrowser = /Firefox\//.test(ua) || /Edg\//.test(ua);
  if (takenByBrowser) return mac ? "⌥⌘K" : "Ctrl Alt K";
  return mac ? "⌘K" : "Ctrl K";
}
