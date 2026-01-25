// middleware.ts
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const CSRF_TOKEN_NAME = "csrf_token"; // httpOnly - server validation
const CSRF_TOKEN_VALUE_NAME = "csrf_token_value"; // readable - client sends in header

/**
 * Generate cryptographically secure CSRF token
 * Using Web Crypto API for maximum security
 */
function generateCSRFToken(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // Initialize Supabase
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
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
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // ============================================
  // CSRF Token Management (Industry Standard)
  // ============================================
  if (user) {
    const existingCSRF = request.cookies.get(CSRF_TOKEN_NAME)?.value;

    if (!existingCSRF) {
      const csrfToken = generateCSRFToken();

      const isProduction = process.env.NODE_ENV === "production";

      // Cookie 1: HttpOnly for server-side validation (prevents XSS)
      response.cookies.set(CSRF_TOKEN_NAME, csrfToken, {
        httpOnly: true,
        secure: isProduction,
        sameSite: "strict", // Strict in production for max security
        path: "/",
        maxAge: 60 * 60 * 24, // 24 hours
      });

      // Cookie 2: Client-readable for JavaScript (same value)
      response.cookies.set(CSRF_TOKEN_VALUE_NAME, csrfToken, {
        httpOnly: false, // JavaScript can read
        secure: isProduction,
        sameSite: "strict",
        path: "/",
        maxAge: 60 * 60 * 24,
      });
    }
  } else {
    // Clear CSRF tokens for unauthenticated users
    response.cookies.delete(CSRF_TOKEN_NAME);
    response.cookies.delete(CSRF_TOKEN_VALUE_NAME);
  }

  // Route protection logic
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

  const isProtectedPath = protectedPaths.some((path) =>
    pathname.startsWith(path),
  );
  const isAuthPath = authPaths.some((path) => pathname.startsWith(path));
  const isPublicPath = publicPaths.some((path) => pathname === path);

  if (isPublicPath) {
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

  // Admin protection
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

  // Security headers (Industry standard)
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  response.headers.set("X-XSS-Protection", "1; mode=block");

  // CSP header for additional XSS protection
  if (process.env.NODE_ENV === "production") {
    response.headers.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline';",
    );
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
