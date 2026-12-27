"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { deleteClientReferences, runReferenceCleanup, type CleanupResult } from "@/lib/commissions/reference-cleanup-run";
import { formatBytes } from "@/lib/commissions/reference-cleanup";

const PAGE = "/admin/media/client";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Runs a delete as the admin, then goes back to Admin → Files with what happened. */
async function runAndReport(run: (supabase: Supabase) => Promise<CleanupResult>, empty: string, from = "") {
  const supabase = await createClient();
  const { data: isAdmin } = await supabase.rpc("is_admin");
  if (!isAdmin) redirect(`${PAGE}?error=${encodeURIComponent("Only the studio admin can clean up client files.")}`);

  let result: CleanupResult;
  try {
    result = await run(supabase);
  } catch (err) {
    redirect(`${PAGE}?error=${encodeURIComponent(err instanceof Error ? err.message : "Cleanup failed.")}`);
  }

  revalidatePath(PAGE);
  revalidatePath("/admin/requests", "layout");
  revalidatePath("/account", "layout");

  const { removed, bytes, failed, errors } = result;
  if (removed === 0 && failed === 0) redirect(`${PAGE}?cleaned=${encodeURIComponent(empty)}`);
  const done = `Removed ${removed} file${removed === 1 ? "" : "s"}${from} (${formatBytes(bytes)}).`;
  if (failed === 0 && errors.length === 0) redirect(`${PAGE}?cleaned=${encodeURIComponent(done)}`);
  const problem = failed ? `${failed} couldn't be removed: ` : "An order still lists files that are gone: ";
  redirect(`${PAGE}?error=${encodeURIComponent(`${done} ${problem}${errors[0] ?? "storage didn't delete them. Try again."}`)}`);
}

/** "Clean up now" on Admin → Files: the same run as the daily cron, as the admin. */
export async function cleanUpReferences() {
  await runAndReport(runReferenceCleanup, "Nothing to clean up.");
}

/** "Delete all" next to a client on Admin → Files: every reference they uploaded, open orders included. */
export async function deleteAllClientReferences(clientId: string, clientName: string, seenAt: number) {
  await runAndReport(
    (supabase) => deleteClientReferences(supabase, clientId, seenAt),
    `${clientName} has no reference files left.`,
    ` from ${clientName}`,
  );
}
