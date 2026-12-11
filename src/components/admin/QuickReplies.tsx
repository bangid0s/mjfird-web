"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";

export type FilledTemplateGroup = { group: string; templates: { id: string; label: string; text: string }[] };

/**
 * Template chips. The first group (the order's current phase) is shown,
 * the rest sit under "More". `onPick` fills a reply box; without it each
 * chip opens a preview with Copy (for Discord / email).
 */
export default function QuickReplies({
  groups,
  onPick,
  mailto,
}: {
  groups: FilledTemplateGroup[];
  onPick?: (text: string) => void;
  /** e.g. "mailto:buyer@x.com?subject=Your order" — adds an "Open in email" link to the preview. */
  mailto?: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [more, setMore] = useState(false);
  const visible = groups.filter((g) => g.templates.length > 0);
  if (visible.length === 0) return null;
  const all = visible.flatMap((g) => g.templates);
  const open = all.find((t) => t.id === openId);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const chip = (t: { id: string; label: string; text: string }) => (
    <button
      key={t.id}
      type="button"
      onClick={() => {
        if (onPick) onPick(t.text);
        else setOpenId(openId === t.id ? null : t.id);
      }}
      className={cn(
        "border px-2.5 py-1 text-[13px] transition-colors",
        openId === t.id ? "border-accent bg-accent-soft text-ink" : "border-line text-ink-muted hover:border-line-strong hover:text-ink",
      )}
    >
      {t.label}
    </button>
  );

  const [first, ...rest] = visible;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mono-meta mr-1">Quick replies · {first.group}</span>
        {first.templates.map(chip)}
        {rest.length > 0 && (
          <button type="button" onClick={() => setMore((v) => !v)} className="px-1.5 text-[13px] text-ink-faint hover:text-ink">
            {more ? "Less" : "More…"}
          </button>
        )}
      </div>
      {more &&
        rest.map((g) => (
          <div key={g.group} className="flex flex-wrap items-center gap-1.5">
            <span className="mono-meta mr-1">{g.group}</span>
            {g.templates.map(chip)}
          </div>
        ))}
      {!onPick && open && (
        <div className="flex flex-col gap-2 border border-line bg-bg p-3">
          <pre className="whitespace-pre-wrap font-sans text-body-sm text-ink">{open.text}</pre>
          <div className="flex flex-wrap gap-4">
            <button type="button" onClick={() => copy(open.text)} className="text-body-sm font-medium text-ink-muted hover:text-ink">
              {copied ? "Copied" : "Copy text"}
            </button>
            {mailto && (
              <a href={`${mailto}${mailto.includes("?") ? "&" : "?"}body=${encodeURIComponent(open.text)}`} className="text-body-sm font-medium text-ink-muted hover:text-ink">
                Open in email →
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
