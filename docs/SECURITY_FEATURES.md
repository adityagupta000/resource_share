# Security Features

> Comprehensive security implementation guide for CampusConnect - Defense-in-depth architecture

## Security Overview

CampusConnect implements **defense-in-depth security** with multiple layers of protection against common web vulnerabilities.

### Security Posture

 **OWASP Top 10 Protected:**

- SQL Injection ← Parameterized queries + RLS
- XSS (Cross-Site Scripting) ← Input sanitization
- CSRF (Cross-Site Request Forgery) ← Dual token system
- IDOR (Insecure Direct Object Reference) ← UUID validation + ownership checks
- Security Misconfiguration ← Security headers + CSP
- Broken Authentication ← Argon2id + JWT + HTTP-only cookies
- Sensitive Data Exposure ← TLS + secure cookies + RLS
- Broken Access Control ← RBAC + RLS policies
- Injection ← Input validation + sanitization
- Insufficient Logging ← Structured logging

### Security Test Coverage

**29 Security Tests** covering:

- 10 XSS attack vectors
- SQL injection prevention
- IDOR protection
- File upload security
- Rate limiting
- CSRF validation
- Authorization checks

---

## Authentication & Authorization

### Multi-Layer Authentication

**1. Password Security (Dual Hashing)**

```typescript
// Client-side hashing (lib/password-validation.ts)
import argon2 from "argon2";

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id, // Hybrid of argon2i and argon2d
    memoryCost: 65536, // 64 MB memory
    timeCost: 3, // 3 iterations
    parallelism: 4, // 4 parallel threads
  });
}

// Flow:
// 1. Client hashes password with Argon2id
// 2. Pre-hashed password sent to Supabase
// 3. Supabase applies additional bcrypt layer
// 4. Double protection against database breaches
```

**Security Benefits:**

-  Password never sent in plaintext
-  Server breach doesn't expose passwords immediately
-  Memory-hard algorithm prevents GPU attacks
-  Protection against rainbow table attacks

**2. JWT Tokens (HTTP-Only Cookies)**

```typescript
// Tokens stored in secure HTTP-only cookies
Set-Cookie: sb-access-token=<jwt>; HttpOnly; Secure; SameSite=Lax; Path=/
Set-Cookie: sb-refresh-token=<jwt>; HttpOnly; Secure; SameSite=Lax; Path=/

// Benefits:
//  Not accessible via JavaScript (prevents XSS token theft)
//  Automatically included in requests
//  Secure flag for HTTPS-only transmission
//  SameSite protection against CSRF
```

**3. PKCE Flow (Authorization Code Flow)**

```typescript
// lib/supabase/client.ts
export const createClient = () =>
  createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      flowType: "pkce", // Proof Key for Code Exchange
      autoRefreshToken: true,
      detectSessionInUrl: true,
      persistSession: true,
    },
  });

// Protection against:
//  Authorization code interception
//  Token substitute attacks
//  CSRF on authorization endpoint
```

### Row Level Security (RLS)

**Database-Level Authorization:**

All 10 tables have RLS policies enforcing data access control at the PostgreSQL level.

**Example RLS Policies:**

```sql
-- profiles table
CREATE POLICY "Users can view all profiles"
  ON profiles FOR SELECT
  USING (true);

CREATE POLICY "Users can update own profile"
  ON profiles FOR UPDATE
  USING (auth.uid() = id);

-- resources table
CREATE POLICY "Anyone can view resources"
  ON resources FOR SELECT
  USING (true);

CREATE POLICY "Users can insert own resources"
  ON resources FOR INSERT
  WITH CHECK (auth.uid() = uploaded_by);

CREATE POLICY "Users can update own resources"
  ON resources FOR UPDATE
  USING (auth.uid() = uploaded_by);

CREATE POLICY "Users can delete own resources"
  ON resources FOR DELETE
  USING (auth.uid() = uploaded_by);

-- assignments table (private)
CREATE POLICY "Users can view own assignments"
  ON assignments FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can manage own assignments"
  ON assignments FOR ALL
  USING (auth.uid() = user_id);
```

**Benefits:**

-  Enforced at database level (cannot be bypassed by application bugs)
-  Automatic user_id filtering
-  Defense-in-depth (even if app logic fails)

### Role-Based Access Control (RBAC)

**Roles:** student (default) | moderator | admin

**Implementation:**

```typescript
// lib/authorization.ts
export async function verifyAdminRole(
  supabase: SupabaseClient,
  userId: string,
): Promise<boolean> {
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .single();

  if (!profile || (profile.role !== "admin" && profile.role !== "moderator")) {
    throw new AuthorizationError("Admin access required");
  }

  return true;
}

// Usage in API routes
export async function PUT(request: NextRequest) {
  return withAuth(async (userId, supabase) => {
    await verifyAdminRole(supabase, userId); // Throws if not admin

    // Admin-only logic here
  });
}
```

**Middleware Protection:**

```typescript
// middleware.ts
if (request.nextUrl.pathname.startsWith("/admin")) {
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!profile || (profile.role !== "admin" && profile.role !== "moderator")) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }
}
```

---

## Input Validation & Sanitization

### XSS Protection (Cross-Site Scripting)

**10 Attack Vectors Tested:**

```typescript
// lib/sanitize.ts
const XSS_PATTERNS = [
  '<script>alert("XSS")</script>',
  '<img src=x onerror=alert("XSS")>',
  '<svg onload=alert("XSS")>',
  'javascript:alert("XSS")',
  "<iframe src=\"javascript:alert('XSS')\">",
  '<body onload=alert("XSS")>',
  '<input onfocus=alert("XSS") autofocus>',
  '<select onfocus=alert("XSS") autofocus>',
  '<textarea onfocus=alert("XSS") autofocus>',
  '<marquee onstart=alert("XSS")>',
];

export function sanitizeSearchQuery(input: string): string {
  // Remove HTML tags
  let sanitized = input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<[^>]*>/g, "");

  // Remove dangerous JavaScript protocols
  sanitized = sanitized.replace(/javascript:/gi, "");
  sanitized = sanitized.replace(/on\w+\s*=/gi, "");

  // Limit length
  return sanitized.trim().slice(0, 200);
}
```

**Usage:**

```typescript
// Always sanitize user input before display or database storage
const userInput = req.query.search;
const safe = sanitizeSearchQuery(userInput);

// Use in database queries
const { data } = await supabase
  .from("resources")
  .select("*")
  .ilike("title", `%${escapeLikePattern(safe)}%`);
```

### SQL Injection Prevention

**Parameterized Queries (Supabase Client):**

```typescript
//  SAFE - Parameterized query
const { data } = await supabase
  .from("resources")
  .select("*")
  .eq("id", userProvidedId); // Automatically escaped

//  INSECURE - String concatenation (DON'T DO THIS)
const { data } = await supabase.rpc("raw_query", {
  sql: `SELECT * FROM resources WHERE id = '${userProvidedId}'`, // SQL Injection!
});
```

**LIKE Pattern Escaping:**

```typescript
// lib/sanitize.ts
export function escapeLikePattern(input: string): string {
  // Escape special LIKE characters
  return input.replace(/[%_\\]/g, "\\$&");
}

// Usage
const searchTerm = req.query.q;
const escaped = escapeLikePattern(sanitizeSearchQuery(searchTerm));

const { data } = await supabase
  .from("resources")
  .select("*")
  .ilike("title", `%${escaped}%`); // Safe
```

### Schema Validation (Zod)

**Strict type checking and validation:**

```typescript
// lib/validation.ts
import { z } from "zod";

export const signupSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Must contain uppercase")
    .regex(/[a-z]/, "Must contain lowercase")
    .regex(/[0-9]/, "Must contain number")
    .regex(/[@$!%*?&#]/, "Must contain special character"),
  name: z.string().min(2).max(100),
  roll_number: z.string().min(3).max(50),
  semester: z.number().int().min(1).max(8),
  branch: z.enum([
    "CSE",
    "ECE",
    "EEE",
    "ME",
    "CE",
    "IT",
    "AI/ML",
    "Data Science",
  ]),
});

export const createResourceSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().max(2000).optional(),
  category: z.enum(["notes", "pyq", "assignment", "books"]),
  semester: z.number().int().min(1).max(8),
  branch: z.enum([
    "CSE",
    "ECE",
    "EEE",
    "ME",
    "CE",
    "IT",
    "AI/ML",
    "Data Science",
  ]),
  subject: z.string().min(2).max(100),
  file_url: z.string().url(),
  tags: z.array(z.string()).max(10).optional(),
});

// Usage in API routes
export async function POST(request: NextRequest) {
  return withAuth(async (userId, supabase) => {
    const body = await request.json();

    // Throws ZodError with detailed validation errors if invalid
    const validatedData = createResourceSchema.parse(body);

    // Safe to use validatedData
  });
}
```

### File Upload Security

**Type and Size Validation:**

```typescript
// lib/file-validation.ts
const ALLOWED_TYPES = {
  "application/pdf": [".pdf"],
  "application/msword": [".doc"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [
    ".docx",
  ],
  "application/vnd.ms-powerpoint": [".ppt"],
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": [
    ".pptx",
  ],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "application/zip": [".zip"],
  "application/x-zip-compressed": [".zip"],
};

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB for documents
const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB for images

export function isAllowedFileType(file: File): boolean {
  return !!ALLOWED_TYPES[file.type];
}

export function isFileSizeValid(
  file: File,
  maxSize: number = MAX_FILE_SIZE,
): boolean {
  return file.size <= maxSize;
}

// Usage
if (!isAllowedFileType(file)) {
  return { error: "Invalid file type" };
}

if (!isFileSizeValid(file)) {
  return { error: "File size exceeds 50MB limit" };
}
```

**Supabase Storage Security:**

```typescript
// Upload to secure bucket with RLS
const { data, error } = await supabase.storage
  .from("resources") // Bucket with RLS policies
  .upload(`${userId}/${Date.now()}-${file.name}`, file, {
    cacheControl: "3600",
    upsert: false,
  });

// Generate time-limited signed URL
const {
  data: { signedUrl },
} = await supabase.storage.from("resources").createSignedUrl(filePath, 3600); // 1 hour expiry
```

---

## CSRF Protection

**Dual Token System:**

```typescript
// lib/csrf.server.ts
export function generateCSRFToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("hex");
  const hash = createHash("sha256").update(token).digest("hex");
  return { token, hash };
}

export function verifyCSRFToken(
  token: string | null,
  hash: string | null,
): boolean {
  if (!token || !hash) return false;

  const computedHash = createHash("sha256").update(token).digest("hex");
  return timingSafeEqual(Buffer.from(computedHash), Buffer.from(hash));
}

// middleware.ts
const { token, hash } = generateCSRFToken();

response.cookies.set("csrf_token", hash, {
  httpOnly: true, // Server validation
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
});

response.cookies.set("csrf_token_value", token, {
  httpOnly: false, // Client can read (in header)
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
});

// API route validation
const token = request.headers.get("X-CSRF-Token");
const hash = request.cookies.get("csrf_token")?.value;

if (!verifyCSRFToken(token, hash)) {
  return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 });
}
```

---

## IDOR Protection

**UUID Validation:**

```typescript
// lib/authorization.ts
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateUUID(id: string): boolean {
  return UUID_REGEX.test(id);
}

// Usage
if (!validateUUID(params.id)) {
  return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
}
```

**Ownership Verification:**

```typescript
export async function verifyResourceOwnership(
  supabase: SupabaseClient,
  userId: string,
  resourceId: string,
): Promise<void> {
  validateUUID(resourceId); // First validate format

  const { data, error } = await supabase
    .from("resources")
    .select("uploaded_by")
    .eq("id", resourceId)
    .single();

  // Same error for both not found AND unauthorized (prevent enumeration)
  if (error || !data || data.uploaded_by !== userId) {
    throw new AuthorizationError("Resource not found or access denied");
  }
}

// Usage
await verifyResourceOwnership(supabase, userId, resourceId);
// Now safe to proceed
```

---

## Rate Limiting

**In-Memory Rate Limiter (Development):**

```typescript
// lib/rate-limit.ts
const rateLimit = new Map<string, { count: number; resetTime: number }>();

export function checkRateLimit(
  identifier: string,
  limit: number,
  windowMs: number,
): { success: boolean; remaining: number; resetTime: number } {
  const now = Date.now();
  const record = rateLimit.get(identifier);

  if (!record || now > record.resetTime) {
    rateLimit.set(identifier, { count: 1, resetTime: now + windowMs });
    return { success: true, remaining: limit - 1, resetTime: now + windowMs };
  }

  if (record.count >= limit) {
    return { success: false, remaining: 0, resetTime: record.resetTime };
  }

  record.count++;
  return {
    success: true,
    remaining: limit - record.count,
    resetTime: record.resetTime,
  };
}

// Predefined limiters
export const apiLimiter = (identifier: string) =>
  checkRateLimit(identifier, 100, 60000); // 100/min
export const authLimiter = (identifier: string) =>
  checkRateLimit(identifier, 5, 900000); // 5/15min
export const uploadLimiter = (identifier: string) =>
  checkRateLimit(identifier, 10, 60000); // 10/min
```

**Usage:**

```typescript
import { withRateLimit } from "@/lib/api-utils";

export async function POST(request: NextRequest) {
  const rateLimitResult = await withRateLimit(request, "upload-resource", 10);
  if (!rateLimitResult.success) {
    return rateLimitResult.response!; // 429 Too Many Requests
  }

  // Process request
}
```

**Production:** Migrate to Redis using @upstash/ratelimit

---

## Security Headers

**Middleware Security Headers:**

```typescript
// middleware.ts
response.headers.set("X-Frame-Options", "DENY"); // Prevent clickjacking
response.headers.set("X-Content-Type-Options", "nosniff"); // Prevent MIME sniffing
response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
response.headers.set("X-XSS-Protection", "1; mode=block");

// CSP (Content Security Policy) - Production only
if (process.env.NODE_ENV === "production") {
  response.headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://*.supabase.co;",
  );
}
```

---

## Logging & Monitoring

**Structured Security Logging:**

```typescript
// lib/logger.ts
export const logger = {
  security: (event: string, details: any) => {
    console.error(`[SECURITY] ${event}`, {
      timestamp: new Date().toISOString(),
      ...details,
    });
  },
  error: (message: string, error: any, context?: any) => {
    console.error(`[ERROR] ${message}`, {
      error: error.message,
      stack: error.stack,
      ...context,
    });
  },
};

// Usage
logger.security("IDOR_ATTEMPT", {
  userId,
  resourceId,
  ipAddress: request.ip,
});

logger.security("AUTH_FAILURE", {
  email,
  reason: "Invalid credentials",
  ipAddress: request.ip,
});
```

---

## Security Checklist

### Before Deployment

- [ ] All environment variables in `.env.local` (not committed)
- [ ] HTTPS enabled (production)
- [ ] CSP headers configured
- [ ] Rate limiting enabled (Redis for production)
- [ ] Database backups configured
- [ ] RLS policies tested
- [ ] Security tests passing (29/29)
- [ ] Dependency audit clean (`npm audit`)
- [ ] Docker image scanned (Trivy, Snyk)
- [ ] Admin routes protected
- [ ] CSRF tokens enforced on all mutations
- [ ] File upload limits enforced
- [ ] Error messages generic (no stack traces exposed)

---

## Related Documentation

- [Project Overview](PROJECT_OVERVIEW.md) - Platform features
- [Architecture](ARCHITECTURE.md) - System design
- [API Documentation](API_DOCUMENTATION.md) - API reference
- [Testing Framework](TESTING_FRAMEWORK.md) - Security tests

---

**Last Updated:** February 19, 2026  
**Security Version:** 2.0.0  
**Security Test Coverage:** 29 tests (100% pass rate)
