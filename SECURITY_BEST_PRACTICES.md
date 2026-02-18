# CampusConnect Security Best Practices Guide

Quick reference for developers implementing secure features in CampusConnect.

---

## 🛡️ Security Checklist for Every Code Change

### Before Committing:

- [ ] **Authentication Check:** Is user verified via `withAuth()`?
- [ ] **Authorization Check:** Is resource ownership verified?
- [ ] **Input Validation:** Are all inputs validated with Zod schemas?
- [ ] **Input Sanitization:** Is user input sanitized per data type?
- [ ] **SQL Injection:** Using parameterized queries (Supabase client)?
- [ ] **Rate Limiting:** Are sensitive endpoints rate-limited?
- [ ] **CSRF Token:** Do state-changing requests include CSRF validation?
- [ ] **File Upload:** Are file types/size validated?
- [ ] **Error Handling:** Are error messages generic? (Not revealing system internals)
- [ ] **Logging:** Are security events logged?

---

## 🔐 Common Patterns

### Pattern 1: Protected API Route

```typescript
// ✅ CORRECT - Secure API route
import { withAuth, withRateLimit } from "@/lib/api-utils";
import { verifyResourceOwnership } from "@/lib/authorization";
import { createResourceSchema } from "@/lib/validation";
import { revalidateTag } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache";

export async function POST(request: NextRequest) {
  // Step 1: Rate limit by IP
  const rateLimitResult = await withRateLimit(request, "create-resource", 10);
  if (!rateLimitResult.success) return rateLimitResult.response!;

  // Step 2: Authenticate and authorize
  return withAuth(async (userId, supabase) => {
    try {
      // Step 3: Parse and validate input
      const body = await request.json();
      const validatedData = createResourceSchema.parse(body);

      // Step 4: Create resource
      const { data, error } = await supabase
        .from("resources")
        .insert([{ ...validatedData, uploaded_by: userId }])
        .select()
        .single();

      if (error) throw error;

      // Step 5: Invalidate cache
      revalidateTag(CACHE_TAGS.RESOURCES);

      // Step 6: Return response
      return NextResponse.json({ success: true, data }, { status: 201 });
    } catch (error) {
      logger.error("Resource creation failed", error, { userId });

      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: "Validation failed", details: error.errors },
          { status: 400 },
        );
      }

      return NextResponse.json(
        { error: "Failed to create resource" },
        { status: 500 },
      );
    }
  });
}
```

### Pattern 2: Protected Server Component

```typescript
// ✅ CORRECT - Secure Server Component
import { createClient } from "@/lib/supabase/server";
import { getCachedResources } from "@/lib/cache";
import { redirect } from "next/navigation";

export default async function ResourcesPage() {
  // Step 1: Get authenticated user
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Step 2: Redirect if not authenticated
  if (!user) {
    redirect("/auth/login");
  }

  try {
    // Step 3: Use cached query (RLS enforced at database level)
    const resources = await getCachedResources(supabase, {
      category: "notes",
      limit: 20,
    });

    return (
      <div>
        {resources.map((resource) => (
          <ResourceCard key={resource.id} resource={resource} />
        ))}
      </div>
    );
  } catch (error) {
    // Step 4: Handle errors gracefully
    logger.error("Failed to load resources", error);
    return <ErrorFallback message="Could not load resources" />;
  }
}
```

### Pattern 3: Authorization Check

```typescript
// ✅ CORRECT - Safe authorization check
export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  return withAuth(async (userId, supabase) => {
    try {
      // Step 1: Validate UUID format
      if (!validateUUID(params.id)) {
        return NextResponse.json(
          { error: "Invalid resource ID" },
          { status: 400 },
        );
      }

      // Step 2: Parse and validate input
      const body = await request.json();
      const validatedData = updateResourceSchema.parse(body);

      // Step 3: Verify ownership (returns same error for unauthorized + not found)
      await verifyResourceOwnership(supabase, userId, params.id);

      // Step 4: Update resource
      const { data, error } = await supabase
        .from("resources")
        .update(validatedData)
        .eq("id", params.id)
        .select()
        .single();

      if (error) throw error;

      // Step 5: Invalidate cache
      revalidateTag(CACHE_TAGS.RESOURCES);

      return NextResponse.json({ success: true, data });
    } catch (error) {
      if (error instanceof AuthorizationError) {
        return NextResponse.json(
          { error: "Resource not found or access denied" },
          { status: 404 },
        );
      }

      logger.error("Resource update failed", error, { userId });
      return NextResponse.json(
        { error: "Failed to update resource" },
        { status: 500 },
      );
    }
  });
}
```

---

## ❌ Common Security Mistakes

### ❌ Mistake 1: Trusting Client-Provided User ID

```typescript
// ❌ INSECURE - User ID from client (can be forged)
export async function DELETE(request: NextRequest) {
  const { id, userId } = await request.json(); // userId from user-provided input

  const { error } = await supabase
    .from("resources")
    .delete()
    .eq("id", id)
    .eq("uploaded_by", userId); // IDOR vulnerability!
}

// ✅ CORRECT - User ID from authentication
export async function DELETE(request: NextRequest) {
  return withAuth(async (userId, supabase) => {
    // userId comes from JWT, cannot be forged
    const { error } = await supabase
      .from("resources")
      .delete()
      .eq("id", id)
      .eq("uploaded_by", userId);
  });
}
```

### ❌ Mistake 2: Revealing Too Much in Error Messages

```typescript
// ❌ INSECURE - Reveals what exists
async function getResource(id: string) {
  const { data, error } = await supabase
    .from("resources")
    .select("*")
    .eq("id", id)
    .single();

  if (error) {
    return { error: "Resource does not exist" }; // Allows enumeration
  }

  if (data.uploaded_by !== userId) {
    return { error: "You do not have permission" }; // Different error = resource exists
  }
}

// ✅ CORRECT - Same error for both cases
async function getResource(id: string) {
  const { data, error } = await supabase
    .from("resources")
    .select("uploaded_by")
    .eq("id", id)
    .single();

  if (error || !data || data.uploaded_by !== userId) {
    return { error: "Resource not found or access denied" }; // Same error always
  }

  const fullData = await supabase
    .from("resources")
    .select("*")
    .eq("id", id)
    .single();

  return fullData;
}
```

### ❌ Mistake 3: Forgetting Cache Invalidation

```typescript
// ❌ INSECURE - Cache not invalidated
export async function POST(request: NextRequest) {
  return withAuth(async (userId, supabase) => {
    const { data } = await supabase
      .from("resources")
      .insert([{ ...validatedData, uploaded_by: userId }])
      .select()
      .single();

    return NextResponse.json({ data }); // Old data in cache!
  });
}

// ✅ CORRECT - Cache invalidated
export async function POST(request: NextRequest) {
  return withAuth(async (userId, supabase) => {
    const { data } = await supabase
      .from("resources")
      .insert([{ ...validatedData, uploaded_by: userId }])
      .select()
      .single();

    revalidateTag(CACHE_TAGS.RESOURCES); // Flush cache
    revalidatePath("/resources");

    return NextResponse.json({ data });
  });
}
```

### ❌ Mistake 4: Not Validating Input

```typescript
// ❌ INSECURE - No validation
export async function POST(request: NextRequest) {
  const body = await request.json();

  const { data } = await supabase
    .from("resources")
    .insert([{ title: body.title, category: body.category }]); // Could be anything!
}

// ✅ CORRECT - Input validated
export async function POST(request: NextRequest) {
  const body = await request.json();
  const validatedData = createResourceSchema.parse(body); // Throws if invalid

  const { data } = await supabase.from("resources").insert([validatedData]); // Type-safe, validated
}
```

### ❌ Mistake 5: SQL Injection in Search

```typescript
// ❌ INSECURE - SQL injection via LIKE
const userQuery = request.query.search as string;
const { data } = await supabase
  .from("resources")
  .select("*")
  .ilike("title", `%${userQuery}%`); // If userQuery contains %, could be injection

// ✅ CORRECT - Escaped LIKE pattern
const userQuery = request.query.search as string;
const escapedQuery = escapeLikePattern(userQuery);
const { data } = await supabase
  .from("resources")
  .select("*")
  .ilike("title", `%${escapedQuery}%`); // Safe
```

### ❌ Mistake 6: Not Checking File Type

```typescript
// ❌ INSECURE - No file type validation
const file = new FormData().get("file") as File;
const { data } = await supabase.storage
  .from("resources")
  .upload(`${Date.now()}_${file.name}`, file); // Could be .exe!

// ✅ CORRECT - File type validated
const file = new FormData().get("file") as File;
if (!isAllowedFileType(file.type, file.name)) {
  return NextResponse.json({ error: "Invalid file type" }, { status: 400 });
}

const { data } = await supabase.storage
  .from("resources")
  .upload(`${Date.now()}_${sanitizeFileName(file.name)}`, file);
```

### ❌ Mistake 7: Missing CSRF Token on Forms

```typescript
// ❌ INSECURE - Form submission without CSRF token
<form action="/api/resources" method="POST">
  <input name="title" required />
  <button type="submit">Create</button>
</form>

// ✅ CORRECT - CSRF token included
"use client";

import { useCSRFToken } from "@/hooks/use-csrf-token";

export function ResourceForm() {
  const csrfToken = useCSRFToken();

  return (
    <form>
      <input name="csrf_token" type="hidden" value={csrfToken} />
      <input name="title" required />
      <button type="submit">Create</button>
    </form>
  );
}
```

### ❌ Mistake 8: Admin Check Only on Client

```typescript
// ❌ INSECURE - Admin check only client-side
"use client";

function AdminPanel() {
  const { user } = useAuth();

  if (user?.role !== "admin") {
    return <div>Not admin</div>;
  }

  return <AdminUI />; // User can fake this in browser dev tools!
}

// ✅ CORRECT - Admin check on server/middleware
export async function GET(request: NextRequest) {
  return withAuth(async (userId, supabase) => {
    await verifyAdminRole(supabase, userId); // Server validates role
    // Proceed with admin operation
  });
}
```

---

## 📝 Security Code Review Checklist

When reviewing a pull request, check:

### Authentication

- [ ] User verified via `withAuth()`?
- [ ] JWT tokens in HTTP-only cookies (not localStorage)?
- [ ] Sensitive endpoints require auth?
- [ ] Admin endpoints check role?

### Authorization

- [ ] Resource ownership verified?
- [ ] Same error for unauthorized + not found?
- [ ] IDOR vulnerabilities not introduced?
- [ ] Admin routes protected at middleware?

### Input Validation

- [ ] All inputs validated with Zod?
- [ ] File types/sizes validated?
- [ ] UUIDs validated with `validateUUID()`?
- [ ] Enums validated against whitelist?

### Data Protection

- [ ] PII not logged to console?
- [ ] Sensitive data not in error messages?
- [ ] Cache invalidated after mutations?
- [ ] Passwords never logged?

### API Security

- [ ] Rate limiting on all endpoints?
- [ ] CSRF tokens validated?
- [ ] SQL injection patterns checked?
- [ ] XSS sanitization applied?

### File Security

- [ ] File uploader validates types?
- [ ] File size limits enforced?
- [ ] Filenames sanitized?
- [ ] Magic bytes verified?

---

## 🔗 Quick Links

| Topic               | File                     | Pattern                                |
| ------------------- | ------------------------ | -------------------------------------- |
| **Authorization**   | `lib/authorization.ts`   | Use `verifyResourceOwnership()`        |
| **Validation**      | `lib/validation.ts`      | Use Zod schemas with `.parse()`        |
| **Sanitization**    | `lib/sanitize.ts`        | Use `escapeLikePattern()` for searches |
| **Rate Limiting**   | `lib/api-utils.ts`       | Use `withRateLimit()` wrapper          |
| **File Validation** | `lib/file-validation.ts` | Use `isAllowedFileType()`              |
| **CSRF Protection** | `lib/csrf.server.ts`     | Middleware auto-generates tokens       |
| **API Wrapper**     | `lib/api-utils.ts`       | Use `withAuth()` on all routes         |
| **Logging**         | `lib/logger.ts`          | Use `logger.securityEvent()`           |

---

## 🚀 Developer Quick Start

**Creating a new protected endpoint:**

```bash
# 1. Create validation schema in lib/validation.ts
export const createFooSchema = z.object({
  name: z.string().min(1).max(100),
  // ... fields
});

# 2. Create API route
# app/api/foo/route.ts
export async function POST(request: NextRequest) {
  return withAuth(async (userId, supabase) => {
    const body = await request.json();
    const data = createFooSchema.parse(body);

    const { data: result, error } = await supabase
      .from("foo")
      .insert([{ ...data, user_id: userId }])
      .select()
      .single();

    if (error) throw error;

    revalidateTag(CACHE_TAGS.FOO);
    return NextResponse.json({ data: result });
  });
}

# 3. Use in client component
# components/foo/create-form.tsx
"use client";

export function CreateFooForm() {
  async function onSubmit(formData: any) {
    const response = await fetch("/api/foo", {
      method: "POST",
      body: JSON.stringify(formData),
    });

    if (!response.ok) {
      throw new Error("Failed to create");
    }
  }
}
```

---

## 📞 Security Incident Response

**If you find a security vulnerability:**

1. **DO NOT commit to public repository**
2. **DO NOT post on public channels**
3. **DO create a private security report** in GitHub (not a public issue)
4. **DO contact the security team** if one is designated
5. **DO include:**
   - Vulnerability description
   - Reproduction steps
   - Impact assessment
   - Suggested fix (if possible)

**Expected response time:** 24-48 hours

---

## 📚 Further Reading

- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [Next.js Security Best Practices](https://nextjs.org/docs/basic-features/security)
- [Supabase Security](https://supabase.com/docs/guides/auth)
- [NodeJS Security Checklist](https://blog.risingstack.com/node-js-security-checklist/)
- [Auth0 Authorization Server](https://auth0.com/blog/add-features-to-your-next-js-app-with-the-next-js-auth0-sdk/)

---

**Last Updated:** February 12, 2026  
**Version:** 1.0  
**Maintainer:** Security Team
