export type ToastKind = "success" | "error";
export type ToastAction = { label: string; run: () => void };
export type ToastDetail = { id: number; message: string; kind: ToastKind; action?: ToastAction };

let nextId = 1;

/** Show a short message in the corner. Works from any page. An action adds a button (e.g. Undo). */
export function toast(message: string, kind: ToastKind = "success", action?: ToastAction) {
  window.dispatchEvent(
    new CustomEvent<ToastDetail>("ojt-toast", { detail: { id: nextId++, message, kind, action } })
  );
}