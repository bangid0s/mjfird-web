import { serviceClient } from "@/lib/discord/sync";
import { isUuid } from "@/lib/uuid";

/*
  Turning off "order again" emails, without signing in. The link carries the id
  of the order it was about: random, and only ever sent to that client.
*/

/** False when it couldn't be saved. An unknown order counts as done: there is nothing to turn off. */
export async function turnOffReorderEmails(requestId: string): Promise<boolean> {
  if (!isUuid(requestId)) return true;
  const db = serviceClient();
  if (!db) return false;
  const { data, error } = await db.from("commission_requests").select("client_id").eq("id", requestId).maybeSingle();
  if (error) return false;
  if (!data) return true;
  const { error: saveError } = await db
    .from("client_profiles")
    .update({ reorder_emails_off_at: new Date().toISOString() })
    .eq("id", data.client_id);
  return !saveError;
}
