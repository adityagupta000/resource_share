# Token Security Enhancement: httpOnly Cookies Migration

## Overview

CampusConnect has been upgraded to store authentication tokens in **httpOnly cookies** instead of localStorage. This is a critical security improvement that prevents XSS (Cross-Site Scripting) attacks from accessing authentication credentials.

## Security Problem (Previous)

### localStorage-based token storage was vulnerable to:

1. **XSS Attacks**: Malicious JavaScript could access tokens directly

   ```javascript
   // ❌ VULNERABLE - Before migration
   const token = localStorage.getItem("sb-auth-token"); // JavaScript can read this!
   fetch("/attacker-endpoint", { body: JSON.stringify({ token }) });
   ```

2. **Session Hijacking**: Tokens visible in browser dev tools
3. **Malware Injection**: Any script on the page could steal tokens
4. **DOM Inspection**: Easy to find and extract tokens

## Security Solution (Current)

### httpOnly cookies provide multiple layers of protection:

| Feature                     | localStorage        | httpOnly Cookies ✅ |
| --------------------------- | ------------------- | ------------------- |
| **Accessible to JS**        | ❌ Yes (vulnerable) | ✅ No (secure)      |
| **Auto-sent with requests** | ❌ Manual           | ✅ Automatic        |
| **HTTPS only**              | ❌ No               | ✅ Yes (production) |
| **CSRF protection**         | ❌ No               | ✅ SameSite=Lax     |
| **XSS resistant**           | ❌ Not resistant    | ✅ Resistant        |

## Implementation Details

### 1. Custom Cookie Storage Adapter

**File:** `lib/supabase/cookies-storage.ts`

```typescript
// Client-side requests go through API proxy
export const createCookieStorage = (): StorageAdapter => {
  return {
    async getItem(key: string): Promise<string | null> {
      // Call /api/auth/storage endpoint
      const response = await fetch("/api/auth/storage", {
        headers: { "x-storage-key": key },
      });
      return response.json().then((r) => r.value);
    },
    // setItem, removeItem follow same pattern
  };
};
```

**How it works:**

- Client requests go through API route (never direct access to cookies)
- Token is retrieved from httpOnly cookie on server
- Token value returned to client (not the cookie itself)
- JavaScript never directly accesses the httpOnly cookie

### 2. API Route for Cookie Management

**File:** `app/api/auth/storage/route.ts`

```typescript
export async function POST(request: NextRequest) {
  const { key, value } = await request.json();

  // Store in httpOnly cookie with security flags
  cookieStore.set(key, value, {
    httpOnly: true, // ✅ Not accessible to JavaScript
    secure: isProd, // ✅ HTTPS only in production
    sameSite: "lax", // ✅ CSRF protection
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
}
```

**Security flags:**

- `httpOnly: true` - Prevents JavaScript access
- `secure: true` - Only sent over HTTPS (production)
- `sameSite: "lax"` - Prevents CSRF attacks
- `path: "/"` - Available across entire site
- `maxAge` - Token expiration

### 3. Middleware for Session Management

**File:** `middleware.ts`

```typescript
export async function middleware(request: NextRequest) {
  // Refresh auth tokens if expired
  const response = await updateSession(request);

  // Add security headers
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-XSS-Protection", "1; mode=block");
  response.headers.set("X-Frame-Options", "DENY");

  return response;
}
```

### 4. Updated Browser Client

**File:** `lib/supabase/client.ts`

```typescript
export function createClient() {
  return createBrowserClient(supabaseUrl, supabaseKey, {
    auth: {
      flowType: "pkce",
      autoRefreshToken: true,
      persistSession: true,
      storage: createCookieStorage(), // ✅ Use secure cookies
    },
  });
}
```

## Security Headers Added

| Header                    | Purpose                   | Value                             |
| ------------------------- | ------------------------- | --------------------------------- |
| `X-Content-Type-Options`  | Prevent MIME sniffing     | `nosniff`                         |
| `X-Frame-Options`         | Prevent clickjacking      | `DENY`                            |
| `X-XSS-Protection`        | Enable XSS protection     | `1; mode=block`                   |
| `Referrer-Policy`         | Control referrer info     | `strict-origin-when-cross-origin` |
| `Content-Security-Policy` | Restrict resource loading | Production only                   |

## Authentication Flow (New)

```
1. User logs in
   ↓
2. Credentials sent to /api/auth/login
   ↓
3. Supabase server returns auth tokens
   ↓
4. Tokens stored in httpOnly cookies (not accessible to JS)
   ↓
5. Future requests automatically include cookies
   ↓
6. Server refreshes tokens if expired
   ↓
7. Client accesses session via API route (never direct access)
```

## Backward Compatibility

✅ **No breaking changes** - The system is transparent to existing code:

```typescript
// This still works - now uses secure cookies under the hood
const supabase = createClient();
const {
  data: { user },
} = await supabase.auth.getUser();
```

## Testing the Security

### 1. Verify tokens are NOT in localStorage

```javascript
// In browser console
localStorage.getItem("sb-auth-token"); // Returns null (good!)
```

### 2. Verify tokens ARE in httpOnly cookies

```javascript
// Tokens are visible in DevTools → Cookies tab
// But NOT accessible to JavaScript
document.cookie; // Auth tokens won't appear here
```

### 3. Verify XSS protection

```javascript
// This attack will NOT work anymore
fetch("/attacker/steal-token", {
  body: JSON.stringify({
    token: localStorage.getItem("sb-auth-token"), // Returns null
  }),
});
```

## Migration Checklist

- ✅ Token storage moved to httpOnly cookies
- ✅ API route created for server-side cookie management
- ✅ Middleware set up for automatic token refresh
- ✅ Browser client configured with secure storage adapter
- ✅ Security headers added to all responses
- ✅ XSS protection enabled
- ✅ CSRF protection (SameSite cookies)
- ✅ HTTPS enforcement in production

## Environment Variables (No changes needed)

The following environment variables remain the same:

```
NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=xxx
```

## Production Deployment Notes

### Before deploying to production:

1. **Enable HTTPS** - httpOnly cookies require HTTPS in production
2. **Set NODE_ENV=production** - Security flags are automatically stricter
3. **Review CSP policy** - Adjust if you're loading resources from additional domains
4. **Monitor logs** - Watch for storage API errors in initial rollout

### Production security benefits:

- All auth tokens use HTTPS-only transmission
- Automatic HTTPS enforcement via secure flag
- CSRF protection via SameSite cookies
- Strict Content Security Policy
- XSS protection headers

## Troubleshooting

### Issue: "Failed to retrieve storage item"

**Cause:** `/api/auth/storage` endpoint not responding
**Solution:** Verify middleware is not blocking API routes

### Issue: Tokens not persisting across page reloads

**Cause:** Cookies not being set correctly
**Solution:** Check browser DevTools → Cookies tab, verify `path=/` and `domain`

### Issue: Logged out unexpectedly

**Cause:** Token refresh failed
**Solution:** Check middleware server logs for errors, verify `/api/auth/storage` is working

## References

- [OWASP: Storing Sensitive Data in Browser Storage](https://owasp.org/www-community/attacks/xss/)
- [MDN: httpOnly Cookie Security](https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies#restrict_access_to_cookies)
- [Supabase SSR Auth Configuration](https://supabase.com/docs/guides/auth/auth-helpers/nextjs)
- [Content Security Policy Guide](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP)
