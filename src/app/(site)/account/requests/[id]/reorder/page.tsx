import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { reorderHref } from "@/lib/commissions/order-emails";
import { reorderFormPath } from "@/lib/commissions/reorder";
import type { CommissionRequestRow } from "@/lib/supabase/types";
import { isUuid } from "@/lib/uuid";

/*
  "Order again" from the account and from emails. Finds the service as it is
  now (its address may have changed since) and opens its request form.

  A page rather than a route handler: signing in redirects here from a server
  action, and that only follows on to pages.
*/
export default async function ReorderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) redirect("/account");
  const { supabase, user } = await requireUser(reorderHref(id));
  const { data } = await supabase.from("commission_requests").select("*").eq("id", id).eq("client_id", user.id).maybeSingle();
  if (!data) redirect("/account");
  const req = data as CommissionRequestRow;

  const { data: service } = req.service_id
    ? await supabase.from("services").select("slug").eq("id", req.service_id).eq("status", "published").maybeSingle()
    : { data: null };
  // No longer offered: the list of what is.
  redirect(service ? reorderFormPath(req, service.slug as string) : "/services");
}
