import { Resend } from "resend";
import { renderEmailHtml } from "@/lib/email-template";
import { SITE_URL } from "@/lib/site-url";

/*
  Transactional email via Resend. Quietly does nothing when RESEND_API_KEY
  isn't set, so a missing key never breaks a request — it just means no email.
  RESEND_FROM must be an address on a domain verified in Resend.
*/

const FROM = process.env.RESEND_FROM ?? "MJFIRD <notifications@mjfird.com>";

// Studio inboxes. Contact-form inquiries / project emails go to hello@;
// commission requests, revisions, approvals and payments go to info@.
export const INQUIRY_EMAIL = process.env.INQUIRY_NOTIFY_EMAIL || "hello@mjfird.com";
export const COMMISSION_EMAIL = process.env.COMMISSION_NOTIFY_EMAIL || "info@mjfird.com";

/** True when Resend accepted it. Most callers don't need to know. */
export async function sendEmail({
  to,
  subject,
  lines,
  cta,
  replyTo,
  unsubscribe,
}: {
  to: string;
  subject: string;
  lines: string[];
  cta?: { label: string; path: string };
  replyTo?: string;
  /**
   * For anything that isn't about an order in progress. `page` is the link in
   * the footer; `oneClick` answers the unsubscribe button mail apps show.
   */
  unsubscribe?: { page: string; oneClick: string };
}): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to) return false;

  const html = renderEmailHtml({
    subject,
    lines,
    cta: cta ? { label: cta.label, href: `${SITE_URL}${cta.path}` } : undefined,
    siteUrl: SITE_URL,
    unsubscribeUrl: unsubscribe && `${SITE_URL}${unsubscribe.page}`,
  });
  const text = [
    ...lines,
    ...(cta ? [`${cta.label}: ${SITE_URL}${cta.path}`] : []),
    ...(unsubscribe ? [`Don't want emails like this? ${SITE_URL}${unsubscribe.page}`] : []),
  ].join("\n\n");
  const headers = unsubscribe && {
    "List-Unsubscribe": `<${SITE_URL}${unsubscribe.oneClick}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };

  try {
    const resend = new Resend(key);
    const { error } = await resend.emails.send({ from: FROM, to, subject, html, text, replyTo, headers });
    if (error) console.error("[email] send failed", error.message);
    return !error;
  } catch (err) {
    console.error("[email] send failed", err instanceof Error ? err.message : err);
    return false;
  }
}
