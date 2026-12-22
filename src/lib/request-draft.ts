/*
  A commission request being written, kept in the visitor's own browser. It
  carries the brief across sign-in (including the trip to Google and back, or
  to an inbox for a confirmation link) and survives a closed tab.

  This file is the shape and the rules; src/lib/client/draft-store.ts does the
  actual reading and writing.
*/

export type DraftFile = {
  id: string;
  name: string;
  /** Set once uploaded. Without it, the file itself waits in the browser. */
  path?: string;
};

export type RequestDraft = {
  savedAt: number;
  /** Account that wrote it, or null when nobody was signed in yet. */
  owner: string | null;
  /** Null when never typed, so the account's own name can fill in. */
  name: string | null;
  foundVia: string;
  brief: string;
  sharing: string;
  answers: Record<string, string | string[]>;
  files: Record<string, DraftFile[]>;
};

export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * Read a stored draft for whoever is looking now. A draft written while signed
 * in only opens for that same account, so the next person on a shared computer
 * never sees it. One written before signing in goes to whoever signs in next.
 */
export function parseDraft(raw: string | null, userId: string | null, now: number): RequestDraft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data) || typeof data.savedAt !== "number" || now - data.savedAt > DRAFT_TTL_MS) return null;
  const owner = typeof data.owner === "string" ? data.owner : null;
  if (owner && owner !== userId) return null;

  const answers: RequestDraft["answers"] = {};
  for (const [id, value] of Object.entries(isRecord(data.answers) ? data.answers : {})) {
    if (typeof value === "string") answers[id] = value;
    else if (Array.isArray(value)) answers[id] = value.filter((v): v is string => typeof v === "string");
  }
  const files: RequestDraft["files"] = {};
  for (const [key, list] of Object.entries(isRecord(data.files) ? data.files : {})) {
    if (!Array.isArray(list)) continue;
    files[key] = list
      .filter((f): f is Record<string, unknown> => isRecord(f) && typeof f.id === "string" && typeof f.name === "string")
      .map((f) => ({ id: text(f.id), name: text(f.name), ...(typeof f.path === "string" ? { path: f.path } : {}) }));
  }
  return {
    savedAt: data.savedAt,
    owner,
    name: typeof data.name === "string" ? data.name : null,
    foundVia: text(data.foundVia),
    brief: text(data.brief),
    sharing: text(data.sharing),
    answers,
    files,
  };
}

/** Whether there is anything worth keeping. A name alone is not. */
export function draftHasContent(draft: Pick<RequestDraft, "foundVia" | "brief" | "sharing" | "answers" | "files">): boolean {
  return Boolean(
    draft.foundVia ||
      draft.brief.trim() ||
      draft.sharing ||
      Object.values(draft.answers).some((v) => v.length > 0) ||
      Object.values(draft.files).some((list) => list.length > 0),
  );
}

/** Whether a post-login destination is a request form, i.e. a brief is waiting there. */
export function isRequestPath(path: string): boolean {
  return /^\/services\/[^/?#]+\/request(?:[?#]|$)/.test(path);
}
