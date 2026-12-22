import { clientFileName, uploadName } from "@/lib/commissions/client-files";
import type { DraftFile, RequestDraft } from "@/lib/request-draft";
import { isSharingId, type ServiceQuestion } from "@/lib/services/storefront";
import type { CommissionRequestRow } from "@/lib/supabase/types";

/*
  "Order again": a new request that starts from an old one. The order choices
  travel in the address, the way the service page sends them, so today's prices
  and options apply. The brief, answers and any files still stored fill the form.
*/

/** Files added under "References", as opposed to under one of the service's own questions. */
export const REFS = "references";

type Choices = Pick<
  CommissionRequestRow,
  "id" | "package_id" | "addons" | "extra_characters" | "license_id" | "background_id"
>;

/** The request form for `slug`, with the old order's choices. The form drops any that are gone. */
export function reorderFormPath(req: Choices, slug: string): string {
  const params = new URLSearchParams({ from: req.id });
  if (req.package_id) params.set("package", req.package_id);
  if (req.addons.length) params.set("addons", req.addons.map((a) => a.id).join(","));
  if (req.extra_characters > 0) params.set("characters", String(req.extra_characters));
  if (req.background_id) params.set("background", req.background_id);
  if (req.license_id && req.license_id !== "personal") params.set("license", req.license_id);
  return `/services/${slug}/request?${params}`;
}

export type Reorder = {
  /** The old request's id. */
  from: string;
  ref: number;
  draft: Omit<RequestDraft, "savedAt" | "owner">;
  /** Name of the old package when the service no longer has it. */
  missingPackage: string | null;
  /** The old references were cleaned up, so they have to be added again. */
  filesGone: boolean;
};

export function reorderFrom(
  req: Pick<
    CommissionRequestRow,
    "id" | "ref" | "contact_name" | "brief" | "sharing" | "answers" | "reference_paths" | "references_purged_at" | "package_id" | "package_name"
  >,
  service: { packages: { id: string }[]; questions: ServiceQuestion[] },
): Reorder {
  const answers: RequestDraft["answers"] = {};
  const files: RequestDraft["files"] = {};
  const fileQuestions = service.questions.filter((q) => q.type === "file");

  for (const q of service.questions) {
    const old = req.answers.find((a) => a.id === q.id)?.value;
    if (old === undefined || q.type === "file") continue;
    // An option that has since been removed would show as unanswered but still be sent.
    if (q.type === "checkbox") {
      const kept = (Array.isArray(old) ? old : [old]).filter((v) => q.options.includes(v));
      if (kept.length) answers[q.id] = kept;
    } else if (typeof old === "string" && (q.type !== "select" || q.options.includes(old))) {
      answers[q.id] = old;
    }
  }

  // Which question a file answered is only stored as its name.
  const questionFor = (name: string) =>
    fileQuestions.find((q) => {
      const names = req.answers.find((a) => a.id === q.id)?.value;
      return Array.isArray(names) && names.some((n) => uploadName(n) === name);
    }) ?? fileQuestions[0];
  for (const path of req.reference_paths) {
    const name = clientFileName(path);
    const file: DraftFile = { id: path, name, path };
    (files[questionFor(name)?.id ?? REFS] ??= []).push(file);
  }

  const samePackage = service.packages.length === 0 || service.packages.some((p) => p.id === req.package_id);
  return {
    from: req.id,
    ref: req.ref,
    draft: {
      name: req.contact_name,
      // True now, whatever brought them here the first time.
      foundVia: "returning",
      brief: req.brief,
      sharing: isSharingId(req.sharing) ? req.sharing : "",
      answers,
      files,
    },
    missingPackage: samePackage ? null : req.package_name,
    filesGone: Boolean(req.references_purged_at),
  };
}
