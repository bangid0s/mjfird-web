import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/*
  GET /account/purchases/download/<file id>

  The only way a shop file leaves storage. Every click checks the session and
  ownership again, then hands out a storage link that expires in 60 seconds,
  so a copied link is dead almost at once. The checks happen twice: RLS on
  shop_product_files hides the row from anyone who has not paid, and the
  storage policy refuses to sign the object for them either.
*/

export const dynamic = "force-dynamic";

const LINK_SECONDS = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function back(request: Request, error: string) {
  const url = new URL("/account/purchases", request.url);
  url.searchParams.set("error", error);
  return NextResponse.redirect(url, 303);
}

export async function GET(request: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", "/account/purchases");
    return NextResponse.redirect(login, 303);
  }
  if (!UUID.test(fileId)) return back(request, "missing");

  const { data: file } = await supabase.from("shop_product_files").select("id, storage_path, file_name").eq("id", fileId).maybeSingle();
  if (!file) return back(request, "missing");

  // Logged for the admin's view of downloads. Refused for an admin who has not bought it; that is fine.
  await supabase.from("shop_downloads").insert({ file_id: file.id, client_id: user.id });

  const { data: signed, error } = await supabase.storage
    .from("shop-files")
    .createSignedUrl(String(file.storage_path), LINK_SECONDS, { download: String(file.file_name) });
  if (error || !signed?.signedUrl) return back(request, "unavailable");

  const response = NextResponse.redirect(signed.signedUrl, 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
