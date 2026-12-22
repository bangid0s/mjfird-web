import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { lowercaseRedirectPath } from "@/lib/url-case";

type SupabaseClient = ReturnType<typeof createServerClient>;

async function isAdmin(supabase: SupabaseClient) {
  const { data, error } = await supabase.rpc("is_admin");
  // PGRST202 = the function doesn't exist yet, i.e. 0027 hasn't been applied.
  // Before that migration there is no public sign-up, so every account is the
  // owner's. Any other error fails closed.
  if (error) return error.code === "PGRST202";
  return data === true;
}

export async function proxy(request: NextRequest) {
  // Old mixed-case addresses (/work/AshOakriver) move permanently to their
  // lowercase one. Checked first: it needs no session.
  const lower = lowercaseRedirectPath(request.nextUrl.pathname);
  if (lower) {
    const url = request.nextUrl.clone();
    url.pathname = lower;
    return NextResponse.redirect(url, 308);
  }
  // Public content pages only came here for that check.
  if (/^\/(work|blog|gallery)(\/|$)/.test(request.nextUrl.pathname)) return NextResponse.next();
  if (/^\/services(\/|$)/.test(request.nextUrl.pathname) && !/^\/services\/[^/]+\/request$/.test(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // getClaims verifies the session JWT locally against the project's signing
  // key (ES256, JWKS cached in memory) instead of a round trip to Supabase
  // Auth on every request — this runs before every admin page and prefetch.
  // It still refreshes an expired session, so cookies stay fresh.
  const { data: claimsData } = await supabase.auth.getClaims();
  const user = claimsData?.claims?.sub ? claimsData.claims : null;

  const path = request.nextUrl.pathname;
  const isAdminRoute = path.startsWith("/admin");

  // Client-only pages: send signed-out visitors to the client login. The
  // request form is not one of them: a brief can be written before signing in.
  const isClientRoute = path.startsWith("/account");
  if (isClientRoute && !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }

  const isLoginRoute = request.nextUrl.pathname === "/admin/login";

  if (isAdminRoute && !isLoginRoute && !user) {
    const loginUrl = new URL("/admin/login", request.url);
    loginUrl.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Signed in is no longer enough: client accounts exist alongside the
  // owner's, so the admin needs an entry in the `admins` table
  // (0027_admin_role.sql). RLS enforces the same rule on every write.
  const admin = user && isAdminRoute ? await isAdmin(supabase) : false;

  if (isAdminRoute && !isLoginRoute && user && !admin) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  if (isLoginRoute && user && admin) {
    return NextResponse.redirect(new URL("/admin", request.url));
  }

  return response;
}

export const config = {
  // Also runs on client pages so their session cookie is refreshed.
  // The content sections are matched for the lowercase redirect only.
  matcher: [
    "/admin/:path*",
    "/account/:path*",
    "/services/:path*",
    "/work/:path*",
    "/blog/:path*",
    "/gallery/:path*",
    "/login",
    "/signup",
    "/auth/:path*",
  ],
};
