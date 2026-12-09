"use client";

import { useState, useTransition } from "react";
import { cn } from "@/lib/cn";

type Result = { ok: true } | { error: string };

/**
 * A form for a server action that returns { ok } or { error }: shows the
 * error under the fields, or a short "Saved" once it goes through.
 */
export default function ActionForm({
  action,
  children,
  submitLabel = "Save",
  pendingLabel = "Saving…",
  savedLabel = "Saved",
  resetOnSuccess = false,
  className,
}: {
  action: (formData: FormData) => Promise<Result>;
  children: React.ReactNode;
  submitLabel?: string;
  pendingLabel?: string;
  savedLabel?: string;
  resetOnSuccess?: boolean;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  return (
    <form
      className={cn("flex flex-col gap-4", className)}
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        setSaved(false);
        setError(null);
        startTransition(async () => {
          const result = await action(data);
          if ("error" in result) {
            setError(result.error);
            return;
          }
          setSaved(true);
          if (resetOnSuccess) form.reset();
        });
      }}
      onChange={() => setSaved(false)}
    >
      {children}
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center bg-ink px-4 py-2.5 text-body-sm font-medium text-bg hover:opacity-90 disabled:opacity-50"
        >
          {pending ? pendingLabel : submitLabel}
        </button>
        {saved ? (
          <span role="status" className="text-body-sm text-success">
            {savedLabel}
          </span>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-body-sm text-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}
