import type { ReactNode } from "react";

type Props = { title: string; hint?: string; children?: ReactNode };

export default function EmptyState({ title, hint, children }: Props) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {hint && <p>{hint}</p>}
      {children}
    </div>
  );
}