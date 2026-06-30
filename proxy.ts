// proxy.ts - Modern Next.js request handler (replaces deprecated middleware.ts)
import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

const CSRF_TOKEN_NAME = "csrf_token";
const CSRF_TOKEN_VALUE_NAME = "csrf_token_value";

function generateCSRFToken(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/**
 * Build a strict, environment-aware Content Security Policy.
 *
 * Rules:
 * - Production: only allow your real Supabase project URL + wss for Realtime
 * - Development: also allow localhost:54321 (local Supabase) and its ws counterpart
 *
 * 'unsafe-inline' / 'unsafe-eval' on script-src are kept because Next.js requires
 * them for its runtime. If you move to a strict nonce-based CSP later, remove them.
 */
function buildCSP(supabaseUrl: string, isDev: boolean): string {
  // Always-allowed connect targets
  const connectSrc = [
    "'self'",
    supabaseUrl, // your Supabase REST / Auth / Storage
    "wss://*.supabase.co", // Supabase Realtime (WebSocket)
  ];

  if (isDev) {
    connectSrc.push(
      "http://localhost:54321", // local Supabase REST / Auth
      "ws://localhost:54321", // local Supabase Realtime
      "http://127.0.0.1:54321",
      "ws://127.0.0.1:54321",
    );
  }

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", "'unsafe-eval'"], // Next.js requirement
    "style-src": ["'self'", "'unsafe-inline'"], // Tailwind / CSS-in-JS
    "img-src": ["'self'", "data:", "blob:", supabaseUrl], // avatars / uploads
    "font-src": ["'self'", "data:"],
    "connect-src": connectSrc,
    "frame-src": ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"], // redundant with X-Frame-Options but defence-in-depth
  };

  return Object.entries(directives)
    .map(([key, values]) => `${key} ${values.join(" ")}`)
    .join("; ");
}

export default async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isDev = process.env.NODE_ENV !== "production";

  let response = NextResponse.next({
    request: { headers: request.headers },
  });

  // === Supabase client ========================================================
  // FIX: proxy.ts runs server-side, inside the Docker container, on every
  // request. "localhost" inside the container does NOT reach your host
  // machine's local Supabase instance (it points at the container itself).
  // Must use SUPABASE_INTERNAL_URL (host.docker.internal) here, exactly like
  // lib/supabase/server.ts does — otherwise getUser() fails to connect,
  // silently resolves to "no user", and every protected route bounces back
  // to /auth/login even with a perfectly valid session cookie.
  const supabaseUrl =
    process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL!;
  // Keep the PUBLIC url separately for the CSP header below — that one
  // describes what the BROWSER is allowed to connect to, so it must stay
  // as the browser-reachable localhost URL, not the internal Docker one.
  const publicSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    // FIX: must match the storageKey used in app/auth/callback/route.ts,
    // lib/supabase/client.ts, and lib/supabase/server.ts — otherwise this
    // client reads/writes a DIFFERENT cookie name than the one the login
    // flow actually set, so getUser() below never finds the session and
    // every protected route bounces back to /auth/login.
    auth: {
      storageKey: "sb-campusconnect-auth",
    },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // === CSRF token management ==================================================
  const isProduction = !isDev;

  if (user) {
    if (!request.cookies.get(CSRF_TOKEN_NAME)?.value) {
      const csrfToken = generateCSRFToken();

      response.cookies.set(CSRF_TOKEN_NAME, csrfToken, {
        httpOnly: true,
        secure: isProduction,
        sameSite: "strict",
        path: "/",
        maxAge: 60 * 60 * 24,
      });

      response.cookies.set(CSRF_TOKEN_VALUE_NAME, csrfToken, {
        httpOnly: false,
        secure: isProduction,
        sameSite: "strict",
        path: "/",
        maxAge: 60 * 60 * 24,
      });
    }
  } else {
    response.cookies.delete(CSRF_TOKEN_NAME);
    response.cookies.delete(CSRF_TOKEN_VALUE_NAME);
  }

  // === Route protection ========================================================
  const protectedPaths = [
    "/dashboard",
    "/resources",
    "/assignments",
    "/profile",
    "/admin",
    "/feedback",
    "/lost-and-found",
  ];
  const authPaths = ["/auth/login", "/auth/sign-up"];
  const publicPaths = ["/", "/auth/callback", "/auth/error"];

  const isProtectedPath = protectedPaths.some((p) => pathname.startsWith(p));
  const isAuthPath = authPaths.some((p) => pathname.startsWith(p));
  const isPublicPath = publicPaths.some((p) => pathname === p);

  if (isPublicPath) {
    // Still apply security headers even on public pages
    applySecurityHeaders(response, publicSupabaseUrl, isDev);
    return response;
  }

  if (isProtectedPath && !user) {
    const redirectUrl = new URL("/auth/login", request.url);
    if (pathname !== "/dashboard") {
      redirectUrl.searchParams.set("redirectTo", pathname);
    }
    return NextResponse.redirect(redirectUrl);
  }

  if (isAuthPath && user) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  // === Admin role check ========================================================
  if (pathname.startsWith("/admin") && user) {
    try {
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .single();

      if (
        !profile ||
        (profile.role !== "admin" && profile.role !== "moderator")
      ) {
        return NextResponse.redirect(new URL("/dashboard", request.url));
      }
    } catch (error) {
      console.error("Error checking admin role:", error);
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
  }

  // === Security headers ========================================================
  applySecurityHeaders(response, publicSupabaseUrl, isDev);

  return response;
}

function applySecurityHeaders(
  response: NextResponse,
  supabaseUrl: string,
  isDev: boolean,
): void {
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  response.headers.set("X-XSS-Protection", "1; mode=block");

  // CSP applied in all environments — development gets relaxed connect-src
  response.headers.set("Content-Security-Policy", buildCSP(supabaseUrl, isDev));
}
