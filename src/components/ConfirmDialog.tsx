import { useEffect, useRef } from "react";
import type { FormEvent, ReactNode } from "react";

type Props = {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button, for deleting things. */
  danger?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Optional extra content, such as an input field. */
  children?: ReactNode;
};

/** A small "Are you sure?" popup. Escape or clicking outside cancels it. */
export default function ConfirmDialog({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
  children,
}: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCancel();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  // With no input field, focus Cancel so a stray Enter key never deletes anything.
  useEffect(() => {
    if (!children) cancelRef.current?.focus();
  }, [children]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!confirmDisabled) onConfirm();
  }

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <form
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <h2>{title}</h2>
        {message && <p className="confirm-message">{message}</p>}
        {children}
        <div className="modal-actions">
          <button
            type="submit"
            className={danger ? "btn-danger solid" : "btn-add"}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </button>
          <button type="button" ref={cancelRef} className="btn-secondary" onClick={onCancel}>
            {cancelLabel}
          </button>
        </div>
      </form>
    </div>
  );
}