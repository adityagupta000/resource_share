// lib/supabase/client.ts
// Uses @supabase/ssr's createBrowserClient which handles PKCE verifier + session
// storage natively via cookies — no custom adapter needed.
import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL as string;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      "Missing Supabase environment variables. Please ensure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are set.",
    );
  }

  // createBrowserClient automatically:
  // ✅ Stores PKCE code verifier in cookies (readable server-side)
  // ✅ Stores session tokens in cookies (not localStorage)
  // ✅ Works with createServerClient in lib/supabase/server.ts
  // storageKey MUST match the server client (lib/supabase/server.ts) so the
  // server can read the session cookies the browser writes.
  return createBrowserClient(supabaseUrl, supabaseKey, {
    auth: { storageKey: "sb-campusconnect-auth" },
  });
}
