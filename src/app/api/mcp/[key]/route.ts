import { after, NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { publishDeliveryToGallery } from "@/lib/commissions/delivery-gallery-run";
import { sendEmail } from "@/lib/email";
import { serviceClient } from "@/lib/discord/sync";
import { bearerOf, keyMatches } from "@/lib/mcp/auth";
import { handleRpc } from "@/lib/mcp/protocol";
import { buildTools } from "@/lib/mcp/tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Delivering converts the finished image for the gallery after the reply.
export const maxDuration = 60;

/*
  Private admin MCP server for Claude. Address: /api/mcp/<MCP_ADMIN_KEY>.
  Off until MCP_ADMIN_KEY (32+ characters) and SUPABASE_SERVICE_ROLE_KEY are
  set on Vercel. Every wrong key gets a plain 404, so the route doesn't
  advertise itself. See docs/admin-mcp.md.
*/

const EMAIL_WAIT_MS = 8000;

/** Sends the client email and says whether it went out. A slow mail API gives null ("unknown"), and the send carries on. */
function emailAndReport(mail: Parameters<typeof sendEmail>[0]): Promise<boolean | null> {
  const sending = sendEmail(mail);
  after(() => sending);
  return Promise.race([sending, new Promise<null>((resolve) => setTimeout(() => resolve(null), EMAIL_WAIT_MS))]);
}

type Ctx = { params: Promise<{ key: string }> };

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

function notFound() {
  return new NextResponse("Not found", { status: 404, headers: NO_STORE });
}

function authorized(request: NextRequest, key: string) {
  const expected = process.env.MCP_ADMIN_KEY;
  return keyMatches(key, expected) || keyMatches(bearerOf(request.headers.get("authorization")), expected);
}

export async function POST(request: NextRequest, ctx: Ctx) {
  const { key } = await ctx.params;
  if (!authorized(request, key)) return notFound();

  const db = serviceClient();
  if (!db) return NextResponse.json({ error: "Supabase service key missing" }, { status: 503, headers: NO_STORE });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400, headers: NO_STORE },
    );
  }

  const tools = buildTools(db, (paths) => paths.forEach((p) => revalidatePath(p)), {
    revalidate: revalidatePath,
    email: emailAndReport,
    extra: (job) => after(job),
    publishToGallery: publishDeliveryToGallery,
  });
  const reply = await handleRpc(tools, body);
  if (reply === null) return new NextResponse(null, { status: 202, headers: NO_STORE });
  return NextResponse.json(reply, { headers: NO_STORE });
}

/* Stateless server: no server-to-client stream and no sessions to end. */
export async function GET(request: NextRequest, ctx: Ctx) {
  const { key } = await ctx.params;
  if (!authorized(request, key)) return notFound();
  return new NextResponse("Method not allowed", { status: 405, headers: { ...NO_STORE, Allow: "POST" } });
}

export const DELETE = GET;
