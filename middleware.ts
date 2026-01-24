// middleware.ts - FIXED TO ALLOW PROPER LOGIN REDIRECT
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const CSRF_TOKEN_NAME = "csrf_token";

/**
 * Generate cryptographically secure CSRF token
 */
function generateCSRFToken(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

/**
 * Validate redirect URL to prevent open redirects
 */
function isValidRedirect(url: string): boolean {
  try {
    if (!url.startsWith("/") || url.startsWith("//")) {
      return false;
    }
    const decoded = decodeURIComponent(url);
    if (
      decoded.includes("//") ||
      decoded.includes("\\\\") ||
      decoded.includes("@") ||
      decoded.includes("javascript:") ||
      decoded.includes("data:")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // Create response
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // Initialize Supabase client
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

  // Get user session
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // CSRF Token Management for authenticated users
  if (user) {
    const existingCSRF = request.cookies.get(CSRF_TOKEN_NAME)?.value;
    if (!existingCSRF) {
      const csrfToken = generateCSRFToken();
      response.cookies.set(CSRF_TOKEN_NAME, csrfToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax", // Changed from 'strict' to 'lax' for better compatibility
        path: "/",
        maxAge: 60 * 60 * 24,
      });
    }
  }

  // Define route types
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

  // Allow public paths
  if (isPublicPath) {
    return response;
  }

  // Redirect unauthenticated users from protected routes to login
  if (isProtectedPath && !user) {
    const redirectUrl = new URL("/auth/login", request.url);
    if (pathname !== "/dashboard") {
      redirectUrl.searchParams.set("redirectTo", pathname);
    }
    return NextResponse.redirect(redirectUrl);
  }

  // Redirect authenticated users from auth pages to dashboard
  if (isAuthPath && user) {
    const redirectTo = request.nextUrl.searchParams.get("redirectTo");
    const destination =
      redirectTo && isValidRedirect(redirectTo) ? redirectTo : "/dashboard";
    return NextResponse.redirect(new URL(destination, request.url));
  }

  // Admin route protection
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

  // Add security headers
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  response.headers.set("X-XSS-Protection", "1; mode=block");

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public files (images, etc)
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
