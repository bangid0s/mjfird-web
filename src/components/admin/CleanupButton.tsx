"use client";

import { useFormStatus } from "react-dom";

/** Submit button for the forms that delete references: asks first, then shows progress. */
export default function CleanupButton({
  confirmText,
  pendingText = "Cleaning up…",
  label,
  children,
}: {
  confirmText: string;
  pendingText?: string;
  /** For screen readers, when several buttons on the page read the same. */
  label?: string;
  children: React.ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-label={pending ? undefined : label}
      onClick={(e) => {
        if (!confirm(confirmText)) e.preventDefault();
      }}
      className="inline-flex items-center gap-2 border border-line-strong px-4 py-2 text-body-sm font-medium text-ink transition-colors hover:border-error hover:text-error disabled:opacity-60"
    >
      {pending ? pendingText : children}
    </button>
  );
}
