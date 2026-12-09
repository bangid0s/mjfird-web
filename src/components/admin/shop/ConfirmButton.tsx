"use client";

import { useState, useTransition } from "react";
import { cn } from "@/lib/cn";

/** A two-step button for actions that are hard to undo: click, then confirm. */
export default function ConfirmButton({
  label,
  confirmLabel = "Confirm",
  pendingLabel = "Working…",
  action,
  tone = "danger",
}: {
  label: string;
  confirmLabel?: string;
  pendingLabel?: string;
  action: () => Promise<void>;
  tone?: "danger" | "neutral";
}) {
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!armed) {
    return (
      <button
        type="button"
        onClick={() => setArmed(true)}
        className={cn("text-body-sm font-medium text-ink-faint", tone === "danger" ? "hover:text-error" : "hover:text-ink")}
      >
        {label}
      </button>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            try {
              setError(null);
              await action();
              setArmed(false);
            } catch (err) {
              setError(err instanceof Error ? err.message : "That didn't work.");
            }
          })
        }
        className={cn("text-body-sm font-medium", tone === "danger" ? "text-error" : "text-ink", pending && "opacity-50")}
      >
        {pending ? pendingLabel : confirmLabel}
      </button>
      <button type="button" onClick={() => setArmed(false)} className="text-body-sm font-medium text-ink-faint">
        Cancel
      </button>
      {error ? (
        <span role="alert" className="basis-full text-[13px] text-error">
          {error}
        </span>
      ) : null}
    </span>
  );
}
