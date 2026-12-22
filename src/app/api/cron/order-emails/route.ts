import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { MigrationMissingError, runOrderEmails } from "@/lib/commissions/order-emails-run";
import { getStorefrontServices } from "@/lib/data/services";
import { serviceClient } from "@/lib/discord/sync";
import { sendEmail } from "@/lib/email";
import { notifyStudio } from "@/lib/notifications/studio";
import { paypalButtonAvailable, readPaypalSandboxConfig } from "@/lib/payments/config";
import { effectiveAvailability } from "@/lib/services/storefront";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/*
  Daily order emails (vercel.json → crons, 14:00 UTC / 21:00 WIB): payment
  reminders, releasing unpaid slots, and the "order again" email. Vercel calls
  it with "Authorization: Bearer <CRON_SECRET>". The rules are in
  src/lib/commissions/order-emails.ts.
*/

function authorized(header: string | null, secret: string) {
  const expected = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header ?? "");
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !authorized(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = serviceClient();
  // Without email nobody would be warned, so nothing may be released either.
  if (!db || !process.env.RESEND_API_KEY) return NextResponse.json({ ok: false, reason: "not_configured" });

  const paypal = readPaypalSandboxConfig();
  try {
    const result = await runOrderEmails({
      db,
      send: sendEmail,
      notify: notifyStudio,
      checkoutAvailable: (r) => paypalButtonAvailable(paypal, { status: r.status, currency: r.currency, finalPrice: r.final_price }),
      openServiceIds: async () =>
        (await getStorefrontServices())
          .filter((s) => effectiveAvailability(s.availability, s.slotsTotal, s.slotsTaken) !== "closed")
          .map((s) => s.id),
    });
    if (result.errors.length) console.error("order-emails", result.errors);
    return NextResponse.json({ ok: result.errors.length === 0, ...result });
  } catch (err) {
    if (err instanceof MigrationMissingError) return NextResponse.json({ ok: false, reason: "migration_missing" });
    console.error("order-emails", err);
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "failed" }, { status: 500 });
  }
}
