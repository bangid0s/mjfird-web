import { NextResponse } from "next/server";
import { turnOffReorderEmails } from "@/lib/client/email-choices";

/*
  The unsubscribe button mail apps show next to the sender (RFC 8058). They
  POST here directly, with no page and no sign-in. POST only: link scanners
  open every address in an email, and must not unsubscribe anyone by doing so.
*/
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ok = await turnOffReorderEmails(id);
  return NextResponse.json({ ok }, { status: ok ? 200 : 503 });
}
