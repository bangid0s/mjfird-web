import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import { turnOffReorderEmails } from "@/lib/client/email-choices";

export const metadata: Metadata = { title: "Email choices", robots: { index: false } };

/** Asks first: link scanners open every address in an email, and must not unsubscribe anyone by doing so. */
export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; failed?: string }>;
}) {
  const [{ id }, { done, failed }] = await Promise.all([params, searchParams]);

  async function turnOff() {
    "use server";
    const ok = await turnOffReorderEmails(id);
    redirect(`/unsubscribe/${encodeURIComponent(id)}?${ok ? "done" : "failed"}=1`);
  }

  if (done) {
    return (
      <AuthShell eyebrow="Email" title="Done" intro="I won't send you “order again” emails any more. Updates about orders you place still arrive.">
        {null}
      </AuthShell>
    );
  }
  return (
    <AuthShell eyebrow="Email" title="Stop these emails?" intro="This turns off “order again” emails. Updates about orders you place still arrive.">
      <form action={turnOff} className="flex flex-col gap-4">
        {failed && (
          <p role="alert" className="border border-error/40 px-4 py-3 text-body-sm text-error">
            That didn&apos;t save. Please try again, or reply to the email and I&apos;ll do it for you.
          </p>
        )}
        <button type="submit" className="spec self-start bg-accent px-6 py-4 text-accent-ink transition-[filter] hover:brightness-110">
          Turn them off
        </button>
      </form>
    </AuthShell>
  );
}
