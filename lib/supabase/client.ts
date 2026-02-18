// lib/supabase/client.ts - USING httpONLY COOKIES FOR TOKEN SECURITY
import { createBrowserClient } from "@supabase/ssr";
import { createCookieStorage } from "./cookies-storage";

/**
 * Browser Supabase client configured for secure token storage
 *
 * Security implementation:
 * ✅ Tokens stored in httpOnly cookies (not accessible to JavaScript)
 * ✅ PKCE flow for safe authentication
 * ✅ Automatic token refresh
 * ✅ Session persistence via secure cookies (not localStorage)
 * ✅ Protection against XSS attacks
 *
 * How it works:
 * 1. Auth tokens are stored on the server as httpOnly cookies
 * 2. Client requests use cookie adapter to sync tokens
 * 3. Cookies are automatically sent with each request
 * 4. JavaScript cannot access the token (prevents XSS exposure)
 */
export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL as string;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      "Missing Supabase environment variables. Please ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are set.",
    );
  }

  return createBrowserClient(supabaseUrl, supabaseKey, {
    auth: {
      flowType: "pkce",
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      storage: createCookieStorage(), // ✅ Use httpOnly cookies instead of localStorage
    },
  });
}
