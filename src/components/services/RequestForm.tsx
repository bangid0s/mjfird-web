"use client";

import { startTransition, useActionState, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { submitRequest } from "@/lib/client/request-actions";
import { shrinkImage } from "@/lib/client/shrink-image";
import { clearDraft, dropFile, keepFile, markSubmitted, readDraft, readFile, writeDraft } from "@/lib/client/draft-store";
import type { DraftFile } from "@/lib/request-draft";
import { uploadName } from "@/lib/commissions/client-files";
import { REFS, type Reorder } from "@/lib/commissions/reorder";
import MobileActionBar from "@/components/services/MobileActionBar";
import type { StorefrontService } from "@/lib/data/services";
import Link from "next/link";
import { SHARING_OPTIONS, SHARING_QUESTION, effectiveAvailability, formatUSD, quote, type ServiceQuestion } from "@/lib/services/storefront";
import { discountOn } from "@/lib/discord/perks";
import type { CommissionAnswer } from "@/lib/supabase/types";
import { authInput } from "@/components/auth/AuthForms";
import { cn } from "@/lib/cn";
import { FOUND_VIA, FOUND_VIA_QUESTION } from "@/lib/found-via";

const MAX_BYTES = 20 * 1024 * 1024;

/** Uploads straight to the private `commissions` bucket under the client's own folder. */
async function uploadReference(userId: string, file: File): Promise<{ path?: string; error?: string }> {
  const path = `${userId}/refs/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${uploadName(file.name)}`;
  try {
    const { error } = await createClient().storage.from("commissions").upload(path, file, {
      contentType: file.type || "application/octet-stream",
    });
    return error ? { error: error.message } : { path };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "upload failed" };
  }
}

/** Which of these uploads are gone: unsent ones are cleaned up after two days. */
async function missingUploads(paths: string[]): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  try {
    const { data } = await createClient().storage.from("commissions").createSignedUrls(paths, 60);
    return new Set((data ?? []).flatMap((f) => (f.error && f.path ? [f.path] : [])));
  } catch {
    // Can't tell, so keep them.
    return new Set();
  }
}

/** Uploads right away when signed in. Before that, files wait in the browser. */
function FileDrop({
  slug,
  userId,
  files,
  onChange,
  max = 10,
}: {
  slug: string;
  userId: string | null;
  files: DraftFile[];
  onChange: (files: DraftFile[]) => void;
  max?: number;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (list: FileList) => {
    setBusy(true);
    setError(null);
    const added: DraftFile[] = [];
    try {
      for (const picked of Array.from(list).slice(0, max - files.length)) {
        // Big photos are resized first, so a 25 MB phone shot still fits under
        // the limit. Anything far beyond it isn't worth decoding in the browser.
        if (picked.size > MAX_BYTES * 3) {
          setError(`${picked.name} is over 20 MB.`);
          continue;
        }
        const file = await shrinkImage(picked);
        if (file.size > MAX_BYTES) {
          setError(`${picked.name} is over 20 MB.`);
          continue;
        }
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        if (!userId) {
          if (await keepFile(slug, id, file)) added.push({ id, name: file.name });
          else setError(`Your browser couldn't hold on to ${picked.name}. Sign in first, then add it.`);
          continue;
        }
        const { path, error: err } = await uploadReference(userId, file);
        if (!path) {
          setError(`Couldn't upload ${picked.name}: ${err}`);
          continue;
        }
        added.push({ id, path, name: file.name });
      }
      onChange([...files, ...added]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <label
        className={cn(
          "flex cursor-pointer flex-col items-center gap-2 border border-dashed border-line px-4 py-6 text-center transition-colors hover:border-ink-faint",
          busy && "opacity-60",
        )}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer.files.length) upload(e.dataTransfer.files);
        }}
      >
        <span className="text-body-sm text-ink">{busy ? userId ? "Preparing & uploading…" : "Preparing…" : "Drop images here, or click to browse"}</span>
        <span className="mono-meta">PNG, JPG, WEBP, PDF · up to 20 MB each · {max} max · large photos are resized</span>
        <input
          type="file"
          multiple
          accept="image/*,application/pdf"
          disabled={busy || files.length >= max}
          className="sr-only"
          onChange={(e) => {
            if (e.target.files?.length) upload(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {error && <p className="text-body-sm text-error">{error}</p>}
      {files.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {files.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 border border-line px-3 py-2 text-body-sm">
              <span className="truncate text-ink">{f.name}</span>
              <button
                type="button"
                onClick={() => {
                  onChange(files.filter((x) => x.id !== f.id));
                  if (!f.path) dropFile(slug, f.id);
                }}
                className="spec text-ink-faint hover:text-error"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Question({
  q,
  value,
  onChange,
  slug,
  userId,
  files,
  onFiles,
}: {
  q: ServiceQuestion;
  value: string | string[] | undefined;
  onChange: (v: string | string[]) => void;
  slug: string;
  userId: string | null;
  files: DraftFile[];
  onFiles: (f: DraftFile[]) => void;
}) {
  const label = (
    <span className="flex flex-col gap-0.5">
      <span className="text-body font-medium text-ink">
        {q.label}
        {q.required && <span className="text-accent"> *</span>}
      </span>
      {q.help && <span className="text-body-sm text-ink-faint">{q.help}</span>}
    </span>
  );

  if (q.type === "file") {
    return (
      <div className="flex flex-col gap-3">
        {label}
        <FileDrop slug={slug} userId={userId} files={files} onChange={onFiles} max={10} />
      </div>
    );
  }
  if (q.type === "checkbox") {
    const selected = Array.isArray(value) ? value : [];
    return (
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3">{label}</legend>
        {q.options.map((opt) => (
          <label key={opt} className="flex items-center gap-2.5 text-body-sm text-ink">
            <input
              type="checkbox"
              checked={selected.includes(opt)}
              onChange={() => onChange(selected.includes(opt) ? selected.filter((x) => x !== opt) : [...selected, opt])}
              className="h-4 w-4 accent-[var(--color-accent)]"
            />
            {opt}
          </label>
        ))}
      </fieldset>
    );
  }
  return (
    <label className="flex flex-col gap-3">
      {label}
      {q.type === "select" ? (
        <select
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          required={q.required}
          className={authInput}
        >
          <option value="">Select one</option>
          {q.options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      ) : q.type === "long" ? (
        <textarea
          rows={4}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          required={q.required}
          className={cn(authInput, "resize-y")}
        />
      ) : (
        <input
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          required={q.required}
          className={authInput}
        />
      )}
    </label>
  );
}

function SubmitButton({ label, pending }: { label: string; pending: boolean }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="spec w-full bg-accent px-6 py-4 text-accent-ink transition-[filter] hover:brightness-110 disabled:opacity-60"
    >
      {label}
    </button>
  );
}

export default function RequestForm({
  service,
  userId,
  defaultName,
  email,
  initialPackage,
  initialAddons,
  initialCharacters = 0,
  initialLicense = "personal",
  initialBackground,
  discountPercent = 0,
  discountLabel = null,
  reorder = null,
}: {
  service: StorefrontService;
  /** Null for a visitor who hasn't signed in: they write the brief now and sign in to send it. */
  userId: string | null;
  defaultName: string;
  email: string;
  initialPackage?: string;
  initialAddons: string[];
  initialCharacters?: number;
  initialLicense?: string;
  initialBackground?: string;
  /** Percent off from the client's best verified Discord role. The database applies it again on submit. */
  discountPercent?: number;
  /** Name of the role that earned it, e.g. "VIP Client". */
  discountLabel?: string | null;
  /** "Order again": the old request this one starts from. */
  reorder?: Reorder | null;
}) {
  const [state, action, sending] = useActionState(submitRequest, undefined);
  const router = useRouter();
  const formId = useId();
  const submitRef = useRef<HTMLDivElement>(null);
  // Ordering again has its own draft, so it can't overwrite a brief already
  // being written for this service.
  const draftKey = reorder ? `${service.slug}~${reorder.from}` : service.slug;
  // The order is chosen on the service page and arrives in the URL; this form
  // only collects the brief, answers and references. quote() re-checks it all
  // (unknown ids dropped, counts clamped) and the database prices it again.
  const packageId = service.packages.some((p) => p.id === initialPackage) ? initialPackage! : (service.packages[0]?.id ?? "");
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [files, setFiles] = useState<Record<string, DraftFile[]>>({});
  const [sharing, setSharing] = useState("");
  // Controlled, so a saved draft can fill them in.
  const [name, setName] = useState<string | null>(null);
  const [foundVia, setFoundVia] = useState("");
  const [brief, setBrief] = useState("");
  const setFilesFor = (key: string, list: DraftFile[]) => setFiles((prev) => ({ ...prev, [key]: list }));

  // The draft: read once after mount, then written on every change.
  const [draftState, setDraftState] = useState<"loading" | "fresh" | "restored" | "reordered">("loading");
  const [lostFiles, setLostFiles] = useState<string[]>([]);
  const [blocked, setBlocked] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const restore = async () => {
      const saved = readDraft(draftKey, userId);
      const draft = saved ?? reorder?.draft;
      if (!draft) return setDraftState("fresh");

      // Text first: uploading the files below can take a moment.
      setName(draft.name);
      setFoundVia(draft.foundVia);
      setBrief(draft.brief);
      setSharing(draft.sharing);
      setAnswers(draft.answers);

      const kept: Record<string, DraftFile[]> = {};
      const lost: string[] = [];
      const gone = await missingUploads(Object.values(draft.files).flat().flatMap((f) => (f.path ? [f.path] : [])));
      for (const [key, list] of Object.entries(draft.files)) {
        for (const item of list) {
          let next: DraftFile | null = item;
          if (item.path) {
            if (gone.has(item.path)) next = null;
          } else {
            const file = await readFile(draftKey, item.id);
            if (!file) next = null;
            else if (userId) {
              // Added before signing in: it can go to the client's folder now.
              const { path } = await uploadReference(userId, file);
              next = path ? { ...item, path } : null;
              if (path) dropFile(draftKey, item.id);
            }
          }
          if (next) (kept[key] ??= []).push(next);
          else lost.push(item.name);
        }
      }
      setFiles(kept);
      setLostFiles(lost);
      setDraftState(saved ? "restored" : "reordered");
    };
    restore();
  }, [draftKey, reorder, userId]);

  const saveDraft = () => writeDraft(draftKey, { owner: userId, name, foundVia, brief, sharing, answers, files });
  useEffect(() => {
    if (draftState === "loading") return;
    writeDraft(draftKey, { owner: userId, name, foundVia, brief, sharing, answers, files });
  }, [draftState, draftKey, userId, name, foundVia, brief, sharing, answers, files]);

  const startOver = () => {
    clearDraft(draftKey);
    setName(null);
    setFoundVia("");
    setBrief("");
    setSharing("");
    setAnswers({});
    setFiles({});
    setLostFiles([]);
    setDraftState("fresh");
  };

  // The order choices live in this page's address, so it is the way back.
  const goSignIn = () => {
    if (!saveDraft()) return setBlocked(true);
    router.push(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  };

  const selected = service.packages.find((p) => p.id === packageId);
  const changeHref = `/services/${service.slug}${reorder ? `?from=${reorder.from}` : ""}`;
  const priced = quote(
    service.packages,
    service.addons,
    packageId,
    initialAddons,
    initialCharacters,
    service.licenses,
    initialLicense,
    service.backgrounds,
    initialBackground ?? "",
    sharing || null,
    service.ndaFee,
  );
  const extra = priced?.extraCharacters ?? 0;
  const discounted = discountOn(priced?.total ?? 0, discountPercent);
  const addons = service.addons.filter((a) => priced?.addonIds.includes(a.id));
  const background = service.backgrounds.find((b) => b.id === priced?.backgroundId);
  const license = service.licenses.find((l) => l.id === priced?.licenseId);
  const waitlist = effectiveAvailability(service.availability, service.slotsTotal, service.slotsTaken) === "waitlist";
  const hasFileQuestion = service.questions.some((q) => q.type === "file");
  // No packages → a custom quote: same request, priced by the artist on accept.
  const isQuote = service.packages.length === 0;

  const answerList: CommissionAnswer[] = service.questions
    .map((q) =>
      q.type === "file"
        ? { id: q.id, label: q.label, value: (files[q.id] ?? []).map((f) => f.name) }
        : { id: q.id, label: q.label, value: answers[q.id] ?? "" },
    )
    .filter((a) => (Array.isArray(a.value) ? a.value.length > 0 : a.value !== ""));
  const allPaths = Object.values(files)
    .flat()
    .flatMap((f) => (f.path ? [f.path] : []));

  const missingFile = service.questions.find((q) => q.type === "file" && q.required && !files[q.id]?.length);
  const restoring = draftState === "loading";
  const busy = sending || restoring;
  const sendLabel = waitlist ? "Join the waitlist" : isQuote ? "Request a quote" : "Send request";
  const submitLabel = sending ? "Sending…" : restoring ? "One moment…" : userId ? sendLabel : "Sign in & send";

  return (
    <form
      id={formId}
      action={action}
      onSubmit={(e) => {
        // Sent by hand: when React runs the action itself it resets the form
        // afterwards, so an error would quietly change the dropdowns back.
        e.preventDefault();
        if (busy) return;
        if (missingFile) return alert(`Please upload: ${missingFile.label}`);
        if (!userId) return goSignIn();
        markSubmitted(draftKey);
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="grid gap-12 lg:grid-cols-[1fr_22rem] lg:gap-16"
    >
      <input type="hidden" name="service_id" value={service.id} />
      <input type="hidden" name="package_id" value={packageId} />
      {(priced?.addonIds ?? []).map((id) => (
        <input key={id} type="hidden" name="addon_ids" value={id} />
      ))}
      <input type="hidden" name="extra_characters" value={extra} />
      <input type="hidden" name="background_id" value={priced?.backgroundId ?? ""} />
      <input type="hidden" name="license_id" value={priced?.licenseId ?? "personal"} />
      <input type="hidden" name="answers" value={JSON.stringify(answerList)} />
      <input type="hidden" name="reference_paths" value={JSON.stringify(allPaths)} />

      <div className="flex min-w-0 flex-col gap-10">
        {state?.error && (
          <p role="alert" className="border border-error/40 px-4 py-3 text-body-sm text-error">
            {state.error}
            {state.signIn && (
              <button type="button" onClick={goSignIn} className="ml-2 text-ink underline underline-offset-4 hover:text-accent">
                Sign in
              </button>
            )}
          </p>
        )}
        {blocked && (
          <p role="alert" className="border border-error/40 px-4 py-3 text-body-sm text-error">
            Your browser won&apos;t let me save the brief while you sign in. Copy your text, sign in, then paste it back.{" "}
            <Link href={`/login?next=${encodeURIComponent(`/services/${service.slug}/request`)}`} className="text-ink underline underline-offset-4">
              Sign in
            </Link>
          </p>
        )}
        {reorder && draftState === "reordered" && !state?.error && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border border-accent/40 px-4 py-3 text-body-sm text-ink">
            <p>Started from your order #{reorder.ref}. Change what&apos;s different, then send it.</p>
            <button type="button" onClick={startOver} className="spec text-ink-muted hover:text-ink">
              Start blank
            </button>
          </div>
        )}
        {reorder?.missingPackage && selected && (
          <p className="border border-line px-4 py-3 text-body-sm text-ink">
            {reorder.missingPackage} isn&apos;t offered any more, so this uses {selected.name}. You can{" "}
            <Link href={changeHref} className="underline underline-offset-4 hover:text-accent">
              change the order
            </Link>
            .
          </p>
        )}
        {reorder?.filesGone && Object.values(files).every((list) => list.length === 0) && (
          <p className="border border-line px-4 py-3 text-body-sm text-ink">
            Your old reference files were deleted after that order closed. Please add them again if I need them for this one.
          </p>
        )}
        {draftState === "restored" && !state?.error && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border border-accent/40 px-4 py-3 text-body-sm text-ink">
            <p>
              {userId
                ? `Your brief is here, but not sent yet. Check it, then press "${sendLabel}".`
                : "Welcome back. Your brief is where you left it."}
            </p>
            <button type="button" onClick={startOver} className="spec text-ink-muted hover:text-ink">
              Start over
            </button>
          </div>
        )}
        {lostFiles.length > 0 && (
          <p role="alert" className="border border-error/40 px-4 py-3 text-body-sm text-error">
            Please add {lostFiles.length === 1 ? "this file" : "these files"} again: {lostFiles.join(", ")}
          </p>
        )}

        <section className="flex flex-col gap-5">
          <h2 className="eyebrow">You</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="flex flex-col gap-2">
              <span className="text-body-sm font-medium text-ink">Name</span>
              <input
                name="contact_name"
                required
                autoComplete="name"
                value={name ?? defaultName}
                onChange={(e) => setName(e.target.value)}
                className={authInput}
              />
            </label>
            {userId ? (
              <label className="flex flex-col gap-2">
                <span className="text-body-sm font-medium text-ink">Email</span>
                <input value={email} disabled className={authInput} />
              </label>
            ) : (
              <p className="self-end text-body-sm text-ink-muted sm:pb-3.5">
                You&apos;ll sign in at the end, when you send this.{" "}
                <button type="button" onClick={goSignIn} className="text-ink underline underline-offset-4 hover:text-accent">
                  Sign in now
                </button>
              </p>
            )}
            <label className="flex flex-col gap-2 sm:col-span-2">
              <span className="text-body-sm font-medium text-ink">
                {FOUND_VIA_QUESTION} <span className="text-accent">*</span>
              </span>
              <select
                name="found_via"
                required
                value={foundVia}
                onChange={(e) => setFoundVia(e.target.value)}
                className={authInput}
              >
                <option value="" disabled>
                  Select one
                </option>
                {FOUND_VIA.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section className="flex flex-col gap-5 border-t border-line pt-8">
          <h2 className="eyebrow">The brief</h2>
          <label className="flex flex-col gap-3">
            <span className="flex flex-col gap-0.5">
              <span className="text-body font-medium text-ink">
                What would you like? <span className="text-accent">*</span>
              </span>
              <span className="text-body-sm text-ink-faint">Characters, pose, mood, where it&apos;ll be used, any deadline.</span>
            </span>
            <textarea
              name="brief"
              rows={6}
              required
              minLength={10}
              maxLength={5000}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              className={cn(authInput, "resize-y")}
            />
          </label>

          {service.questions.map((q) => (
            <Question
              key={q.id}
              q={q}
              value={answers[q.id]}
              onChange={(v) => setAnswers((prev) => ({ ...prev, [q.id]: v }))}
              slug={draftKey}
              userId={userId}
              files={files[q.id] ?? []}
              onFiles={(f) => setFilesFor(q.id, f)}
            />
          ))}

          {!hasFileQuestion && (
            <div className="flex flex-col gap-3">
              <span className="flex flex-col gap-0.5">
                <span className="text-body font-medium text-ink">References</span>
                <span className="text-body-sm text-ink-faint">Character sheets, moodboards, anything that helps. Only you and I can see these.</span>
              </span>
              <FileDrop slug={draftKey} userId={userId} files={files[REFS] ?? []} onChange={(f) => setFilesFor(REFS, f)} />
            </div>
          )}
        </section>

        <section className="flex flex-col gap-5 border-t border-line pt-8">
          <h2 className="eyebrow">Sharing</h2>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-3 text-body font-medium text-ink">
              {SHARING_QUESTION} <span className="text-accent">*</span>
            </legend>
            {SHARING_OPTIONS.map((o) => (
              <label key={o.id} className="flex items-center justify-between gap-3 text-body-sm text-ink">
                <span className="flex items-center gap-2.5">
                  <input
                    type="radio"
                    name="sharing"
                    value={o.id}
                    required
                    checked={sharing === o.id}
                    onChange={() => setSharing(o.id)}
                    className="h-4 w-4 accent-[var(--color-accent)]"
                  />
                  {o.label}
                </span>
                {o.id === "nda" && service.ndaFee > 0 && (
                  <span className="whitespace-nowrap text-ink-muted">
                    <span className="sr-only">: </span>+{formatUSD(service.ndaFee)}
                  </span>
                )}
              </label>
            ))}
          </fieldset>
        </section>
      </div>

      <aside className="lg:sticky lg:top-[calc(var(--nav-h)+2rem)] lg:self-start">
        <div className="flex flex-col gap-6 border border-line bg-bg-raised/60 p-5 sm:p-6">
          <p className="eyebrow">Your order</p>

          {isQuote ? (
            <dl className="flex flex-col gap-3 text-body-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink">Custom quote</dt>
                <dd className="text-ink-muted">To be quoted</dd>
              </div>
              <p className="text-ink-muted">
                Tell me what you need. I&apos;ll read the brief and reply with a price and timeline. Usage rights for
                commercial work are part of the quote.
              </p>
              {sharing === "nda" && service.ndaFee > 0 && (
                <p className="text-ink-muted">The NDA fee ({formatUSD(service.ndaFee)}) is included in the quoted price.</p>
              )}
            </dl>
          ) : priced && selected ? (
            <dl className="flex flex-col gap-3 text-body-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink">{selected.name}</dt>
                <dd className="text-ink">{formatUSD(selected.price)}</dd>
              </div>
              {extra > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">
                    Extra characters: {extra} × {formatUSD(selected.price)}
                  </dt>
                  <dd className="text-ink">+{formatUSD(selected.price * extra)}</dd>
                </div>
              )}
              {background && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Background: {background.name}</dt>
                  <dd className="text-ink">{background.price > 0 ? `+${formatUSD(background.price)}` : "Included"}</dd>
                </div>
              )}
              {addons.map((a) => (
                <div key={a.id} className="flex justify-between gap-3">
                  <dt className="text-ink-muted">{a.name}</dt>
                  <dd className="text-ink">+{formatUSD(a.price)}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">
                  License: {license?.name ?? "Personal use"}
                  {priced.licensePercent > 0 && ` (+${priced.licensePercent}%)`}
                </dt>
                <dd className="text-ink">{priced.licenseFee > 0 ? `+${formatUSD(priced.licenseFee)}` : "Included"}</dd>
              </div>
              {priced.privacyFee > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">NDA / privacy fee</dt>
                  <dd className="text-ink">+{formatUSD(priced.privacyFee)}</dd>
                </div>
              )}
              {discounted.cut > 0 && (
                <div className="flex justify-between gap-3">
                  <dt className="text-accent">
                    {discountLabel ?? "Client"} discount ({discountPercent}%)
                  </dt>
                  <dd className="text-accent">−{formatUSD(discounted.cut)}</dd>
                </div>
              )}
              <div className="flex items-baseline justify-between gap-3 border-t border-line pt-4">
                <dt className="text-ink-muted">
                  Starting estimate
                  <span className="block text-[13px] text-ink-faint">Final price is in your quotation</span>
                </dt>
                <dd className="display-sm">{formatUSD(discounted.total)}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-body-sm text-ink-muted">Pick a package on the service page first.</p>
          )}

          {!isQuote && (
            <Link href={changeHref} className="spec self-start text-ink-muted hover:text-ink">
              ← Change order
            </Link>
          )}

          <div ref={submitRef}>
            <SubmitButton label={submitLabel} pending={busy} />
          </div>
          <p className="text-[13px] leading-snug text-ink-faint">
            No payment now. I&apos;ll review your request and either accept it with a {isQuote ? "quoted" : "final"} price or reply with questions.
            {waitlist && " This service is on a waitlist — you'll be contacted when a slot opens."}
          </p>
        </div>
      </aside>

      <MobileActionBar watch={submitRef}>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[13px] text-ink-muted">{isQuote ? "Price" : "Starting estimate"}</span>
          <span aria-live="polite" className="text-body font-medium text-ink">
            {isQuote ? "Quoted for your brief" : formatUSD(discounted.total)}
          </span>
        </span>
        {/* Outside the form in the page, so it names the form it submits. */}
        <button
          type="submit"
          form={formId}
          disabled={busy}
          className="spec shrink-0 bg-accent px-5 py-3.5 text-accent-ink transition-[filter] active:brightness-90 disabled:opacity-60"
        >
          {submitLabel}
        </button>
      </MobileActionBar>
    </form>
  );
}
