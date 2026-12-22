import { draftHasContent, parseDraft, type RequestDraft } from "@/lib/request-draft";

/*
  Where a request draft lives: the text in localStorage, files in IndexedDB
  (localStorage can't hold them). Every call can fail in a locked-down or full
  browser, so each one reports that instead of throwing.
*/

const KEY = "mjfird:request-draft:";
const SUBMITTED = "mjfird:request-submitted";
const DB = "mjfird-request-files";
const STORE = "files";

export function readDraft(slug: string, userId: string | null): RequestDraft | null {
  try {
    return parseDraft(localStorage.getItem(KEY + slug), userId, Date.now());
  } catch {
    return null;
  }
}

/** False when the browser refused to keep it. */
export function writeDraft(slug: string, draft: Omit<RequestDraft, "savedAt">): boolean {
  try {
    if (draftHasContent(draft)) localStorage.setItem(KEY + slug, JSON.stringify({ ...draft, savedAt: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("blocked"));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      // Wait for the commit: a full disk only shows up here.
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const fileKey = (slug: string, id: string) => `${slug}/${id}`;

/** False when the browser refused to keep it. */
export async function keepFile(slug: string, id: string, file: File): Promise<boolean> {
  try {
    await run("readwrite", (s) => s.put(file, fileKey(slug, id)));
    return true;
  } catch {
    return false;
  }
}

export async function readFile(slug: string, id: string): Promise<File | null> {
  try {
    const file: unknown = await run("readonly", (s) => s.get(fileKey(slug, id)));
    return file instanceof File ? file : null;
  } catch {
    return null;
  }
}

export async function dropFile(slug: string, id: string): Promise<void> {
  try {
    await run("readwrite", (s) => s.delete(fileKey(slug, id)));
  } catch {
    // Nothing kept, nothing to drop.
  }
}

export function clearDraft(slug: string) {
  try {
    localStorage.removeItem(KEY + slug);
  } catch {
    // Storage is off, so there was no draft.
  }
  run("readwrite", (s) => s.delete(IDBKeyRange.bound(`${slug}/`, `${slug}/\uffff`))).catch(() => {});
}

/** Remember which draft is being sent; it is only cleared once the request exists. */
export function markSubmitted(slug: string) {
  try {
    sessionStorage.setItem(SUBMITTED, slug);
  } catch {
    // The draft then simply expires on its own.
  }
}

export function clearSubmittedDraft() {
  try {
    const slug = sessionStorage.getItem(SUBMITTED);
    if (!slug) return;
    sessionStorage.removeItem(SUBMITTED);
    clearDraft(slug);
  } catch {
    // Same as above.
  }
}
